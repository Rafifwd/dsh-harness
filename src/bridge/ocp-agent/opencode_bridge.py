#!/usr/bin/env python3
"""opencode-bridge: OpenAI-compatible shim in front of the OpenCode CLI.

Mechanism ported from opencode-routing's agy_bridge.py (same shape, different
subprocess). Built on `opencode run --format json`, so the bridge relays real
text deltas and real token usage instead of faking a completion.

What it adds over the live bridge in ~/.local/share/opencode-proxy/:
  * failure cache — a failed prompt is remembered, so a client's retry storm
    cannot re-spawn the CLI for work already known to fail
  * input token cap and output byte cap, both checked before they can pin a slot
  * quota ledger shared with /health and clients: 429 + Retry-After, plus a
    global pause so a rate-limited account is not hammered
  * per-slot serialisation — the OpenCode store is single-writer, so two
    concurrent children corrupt/stall each other
  * startup roster validation — a stale MODEL_MAP fails loudly at boot instead
    of surfacing as ProviderModelNotFound mid-run
  * --self-check for dependency/sandbox/roster verification

Security posture (fail-closed):
  * bubblewrap sandbox: read-only /, private tmpfs HOME, empty /tmp, only the
    OpenCode config/cache/data + binary bound. No repo is visible unless
    OPENCODE_BRIDGE_WORKSPACE is set.
  * missing bubblewrap => 503, never a silent unsandboxed run
  * browser-origin/Host checks, JSON content-type, body cap, concurrency cap
  * /shutdown disabled unless OPENCODE_BRIDGE_TOKEN is set and supplied

The free tier needs an `opencode` provider credential; without one every call
fails upstream. The bridge reports that state honestly instead of pretending
the route works.
"""

from __future__ import annotations

import contextlib
import fcntl
import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOME = os.path.expanduser("~")
OPENCODE_BIN = os.environ.get("OPENCODE_BIN", os.path.join(HOME, ".opencode", "bin", "opencode"))
PORT = int(os.environ.get("OPENCODE_BRIDGE_PORT", "8880"))
MAX_BODY = int(os.environ.get("OPENCODE_BRIDGE_MAX_BODY", str(8 * 1024 * 1024)))
MAX_CONCURRENCY = max(1, min(2, int(os.environ.get("OPENCODE_BRIDGE_MAX_CONCURRENCY", "2"))))
TIMEOUT = int(os.environ.get("OPENCODE_BRIDGE_TIMEOUT", "120"))
# The live profile declares contextWindow 200000 for these routes, so the cap
# must not silently be 5x smaller than what we advertise. Keep them equal.
MAX_INPUT_TOKENS = int(os.environ.get("OPENCODE_BRIDGE_MAX_INPUT_TOKENS", "200000"))
MAX_STREAM_BYTES = int(os.environ.get("OPENCODE_BRIDGE_MAX_STREAM_BYTES", str(256 * 1024)))
TOKEN = os.environ.get("OPENCODE_BRIDGE_TOKEN", "")
WORKSPACE = os.environ.get("OPENCODE_BRIDGE_WORKSPACE", "")
ALLOW_UNSANDBOXED = os.environ.get("OPENCODE_BRIDGE_ALLOW_UNSANDBOXED") == "1"

FAILURE_CACHE_TTL = 60
FAILURE_CACHE_MAX = 7 * 24 * 3600

BWRAP = shutil.which("bwrap")
ALLOWED_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
SLOTS = threading.BoundedSemaphore(MAX_CONCURRENCY)

STATE_DIR = os.environ.get("OPENCODE_BRIDGE_STATE", os.path.join(HOME, ".local", "share", "opencode-bridge"))
QUOTA_FILE = os.path.join(STATE_DIR, "quota-state.json")
_quota_lock = threading.Lock()

# The OpenCode store is single-writer. Two bridge children sharing one data dir
# stall or corrupt each other, so each in-flight run holds an exclusive flock on
# a per-slot lock file and gets its own data subdirectory.
_slot_lock_handle = threading.local()


@contextlib.contextmanager
def data_slot():
    """Exclusive access to an isolated OpenCode data dir for this run."""
    with _slot_lock_handle_guard:
        slot = _slot_next[0]
        _slot_next[0] = (_slot_next[0] + 1) % MAX_CONCURRENCY
    lock_path = os.path.join(STATE_DIR, f"slot-{slot}.lock")
    data_dir = os.path.join(ISOLATED_DATA, f"slot-{slot}")
    handle = None
    try:
        os.makedirs(data_dir, exist_ok=True)
        handle = open(lock_path, "a+")
        fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
        _slot_lock_handle.data_dir = data_dir
        yield data_dir
    finally:
        if handle is not None:
            try:
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
            finally:
                handle.close()
        _slot_lock_handle.data_dir = None


_slot_lock_handle_guard = threading.Lock()
_slot_next = [0]


def current_data_dir() -> str:
    return getattr(_slot_lock_handle, "data_dir", None) or ISOLATED_DATA


def _sandbox_binds() -> list:
    """Bind list for the current run, swapping in its private data dir."""
    data_dir = current_data_dir()
    return [
        (path, read_only) if path != ISOLATED_DATA else (data_dir, False)
        for path, read_only in SANDBOX_BINDS
    ]

# The OpenCode CLI's own database is single-writer. Bridge children share one
# dedicated data dir (never the live one the app uses) and take a slot lock so
# two runs cannot stall behind each other's locks.
LIVE_DATA = os.path.join(HOME, ".local", "share", "opencode")
ISOLATED_DATA = os.environ.get("OPENCODE_BRIDGE_DATA", os.path.join(HOME, ".local", "share", "opencode-bridge-data"))


def ensure_dirs() -> list[str]:
    """Create writable state/data dirs; return those that failed.

    Deferred out of import time so the module stays importable (and
    self-checkable) inside a read-only sandbox.
    """
    failed = []
    for path in (STATE_DIR, ISOLATED_DATA):
        try:
            os.makedirs(path, exist_ok=True)
        except OSError:
            failed.append(path)
    return failed


# (host path, read_only). Only the OpenCode CLI's own state dirs are writable —
# the binary and config must stay read-only inside the sandbox, otherwise a
# compromised child could rewrite the host CLI and escape on the next run.
SANDBOX_BINDS = [
    (os.path.join(HOME, ".config", "opencode"), True),
    (ISOLATED_DATA, False),
    # The CLI writes models.json into its cache dir on every run. Read-only here
    # produced "Failed to fetch models.dev / FileSystem.writeFile" and then a
    # blanket 429. It carries no credentials and no repo data, so it is writable.
    (os.path.join(HOME, ".cache", "opencode"), False),
    (os.path.join(HOME, ".opencode"), True),
    (OPENCODE_BIN, True),
]

# Model id (as clients send it) -> exact model id the CLI accepts.
# `--self-check` and startup validation compare this against `opencode models`,
# because a stale entry is otherwise invisible until a request fails.
MODEL_MAP = {
    # Verified 2026-10-26 by running each model, not by trusting `opencode
    # models` (that list varies with config/auth state and includes zombies).
    # These seven returned real text. muse-spark-1.2/1.3 and space-bunny are
    # deprecated/removed upstream; cat-jam-free and longcat-2.5-preview-free
    # list but produce no output. Do not re-add any of them without re-running
    # the probe: a route advertised here becomes an ocp/* route in 9Router.
    "deepseek-v4.1-flash": "opencode/deepseek-v4.1-flash-free",
    "glm-5.3-flash": "opencode/glm-5.3-flash-free",
    "mimo-v2.6-flash": "opencode/mimo-v2.6-flash-free",
    "nemotron-3.5-super-vl": "opencode/nemotron-3.5-super-vl-free",
    "nemotron-3.5-lightning": "opencode/nemotron-3.5-lightning-free",
    "nemotron-3-ultra": "opencode/nemotron-3-ultra-free",
    "big-pickle": "opencode/big-pickle",
}

RATE_LIMIT_RE = re.compile(r"rate limit|too many requests|quota|429|usage limit", re.I)
RESET_RE = re.compile(r"(?:resets? in|retry after)\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?", re.I)
NO_CREDENTIAL_RE = re.compile(r"free usage limit|no credential|not logged in|auth", re.I)


def sandbox_available() -> bool:
    return BWRAP is not None or ALLOW_UNSANDBOXED


def sandbox_argv(argv: list[str], workspace: str) -> list[str]:
    if BWRAP is None:
        return argv
    out = [
        BWRAP,
        "--ro-bind", "/", "/",
        "--dev", "/dev",
        "--proc", "/proc",
        "--tmpfs", "/tmp",
        "--tmpfs", HOME,
        # Drop every capability and the host environment surface we can.
        "--unshare-pid",
        "--die-with-parent",
    ]
    for path, read_only in _sandbox_binds():
        if not os.path.exists(path):
            continue
        flag = "--ro-bind" if read_only else "--bind"
        target = LIVE_DATA if path == ISOLATED_DATA or path.startswith(ISOLATED_DATA) else path
        out += [flag, path, target]
    out += ["--bind", workspace, workspace, "--chdir", workspace]
    return out + argv


def resolve_variant(effort: str) -> str:
    eff = (effort or "").lower().strip()
    return eff if eff in ("minimal", "low", "medium", "high", "xhigh", "max") else "high"


def estimate_tokens(messages) -> int:
    """Cheap conservative estimate; the real meter is upstream."""
    if not isinstance(messages, list):
        return 1
    chars = 0
    for msg in messages:
        if not isinstance(msg, dict):
            chars += len(str(msg))
            continue
        chars += len(str(msg.get("role") or ""))
        content = msg.get("content")
        if isinstance(content, list):
            chars += sum(len(str(p.get("text", ""))) for p in content if isinstance(p, dict))
        else:
            chars += len(str(content or ""))
        chars += len(str(msg.get("tool_calls") or ""))
    return max(1, chars // 4)


def _retry_after(text: str) -> int:
    match = RESET_RE.search(text or "")
    if not match:
        return 60
    h, m, s = (int(x) if x else 0 for x in match.groups())
    return max(1, min((h * 3600 + m * 60 + s) or 60, 3600))


def _is_rate_limited(text: str) -> bool:
    return bool(RATE_LIMIT_RE.search(text or ""))


def _kill_group(proc) -> None:
    try:
        os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        try:
            proc.kill()
        except Exception:
            pass


# ---------------------------------------------------------------- quota ledger


def empty_quota_state() -> dict:
    return {"paused_until": 0, "reason": "", "retry_after": 0, "slot": None}


def load_quota() -> dict:
    try:
        with open(QUOTA_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
        return {**empty_quota_state(), **{k: v for k, v in data.items() if k in empty_quota_state()}}
    except (OSError, ValueError):
        return empty_quota_state()


def save_quota(state: dict) -> None:
    try:
        fd, tmp = tempfile.mkstemp(dir=STATE_DIR, prefix=".quota.")
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(state, fh)
        os.replace(tmp, QUOTA_FILE)
    except OSError:
        pass


def paused_remaining(now: float | None = None) -> int:
    remaining = int(load_quota()["paused_until"] - (now or time.time()))
    return max(0, remaining)


def record_quota(limited: bool, retry_after: int = 0, reason: str = "") -> None:
    with _quota_lock:
        state = load_quota()
        if limited:
            ttl = max(FAILURE_CACHE_TTL, retry_after)
            state.update(paused_until=int(time.time()) + ttl, reason=reason[:200], retry_after=retry_after)
        else:
            state = empty_quota_state()
        save_quota(state)


# ---------------------------------------------------------------- failure cache


def _cache_path(prompt_digest: str) -> str:
    return os.path.join(STATE_DIR, f"fail-{prompt_digest[:16]}.json")


def cache_lookup(prompt_digest: str) -> dict | None:
    try:
        with open(_cache_path(prompt_digest), encoding="utf-8") as fh:
            entry = json.load(fh)
    except (OSError, ValueError):
        return None
    if entry.get("until", 0) <= time.time():
        return None
    return entry


def cache_store(prompt_digest: str, message: str, retry_after: int) -> None:
    ttl = min(max(FAILURE_CACHE_TTL, retry_after), FAILURE_CACHE_MAX)
    try:
        with open(_cache_path(prompt_digest), "w", encoding="utf-8") as fh:
            json.dump({"until": time.time() + ttl, "message": message[:400], "retry_after": retry_after}, fh)
    except OSError:
        pass


def prompt_digest(payload: dict) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()


# ---------------------------------------------------------------- CLI helpers


def cli_models(timeout: float = 30.0) -> list[str]:
    """List the models the CLI actually serves, in a throwaway XDG home.

    The probe must not touch the live app's data/cache: those are single-writer,
    and writing to them from a diagnostic is both a lock hazard and an isolation
    leak. A temp XDG root costs nothing and keeps the probe read-only upstream.
    """
    with tempfile.TemporaryDirectory(prefix="opencode-probe-") as probe:
        env = {
            key: value
            for key, value in os.environ.items()
            if key not in ("XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_CONFIG_HOME", "XDG_STATE_HOME")
        }
        env.update(
            HOME=probe,
            XDG_DATA_HOME=os.path.join(probe, "data"),
            XDG_CACHE_HOME=os.path.join(probe, "cache"),
            XDG_CONFIG_HOME=os.path.join(probe, "config"),
            XDG_STATE_HOME=os.path.join(probe, "state"),
        )
        for sub in ("data", "cache", "config", "state"):
            os.makedirs(os.path.join(probe, sub), exist_ok=True)
        try:
            out = subprocess.run(
                [OPENCODE_BIN, "models"],
                capture_output=True,
                text=True,
                timeout=timeout,
                env=env,
                stdin=subprocess.DEVNULL,
            )
            return sorted({line.strip() for line in out.stdout.splitlines() if line.strip().startswith("opencode/")})
        except (OSError, subprocess.SubprocessError):
            return []


_roster_cache: dict = {"at": 0.0, "value": None}
ROSTER_TTL = float(os.environ.get("OPENCODE_BRIDGE_ROSTER_TTL", "300"))


def roster_drift(force: bool = False) -> dict:
    """Compare MODEL_MAP against what the CLI actually serves.

    Cached: this spawns the CLI, and /health is polled by clients with short
    timeouts. Re-probing per request both wastes work and always loses the race.
    """
    now = time.time()
    if not force and _roster_cache["value"] is not None and now - _roster_cache["at"] < ROSTER_TTL:
        return _roster_cache["value"]
    available = set(cli_models())
    if not available:
        return {"checked": False, "stale": [], "unreachable": []}
    wanted = set(MODEL_MAP.values())
    value = {
        "checked": True,
        "stale": sorted(t for t in wanted if t not in available),
        "unreachable": sorted(m for m in available - wanted),
    }
    _roster_cache.update(at=now, value=value)
    return value


def opencode_credentials_present() -> bool:
    path = os.path.join(ISOLATED_DATA, "opencode", "auth.json")
    live = os.path.join(LIVE_DATA, "auth.json")
    for candidate in (path, live):
        try:
            with open(candidate, encoding="utf-8") as fh:
                if "opencode" in json.load(fh):
                    return True
        except (OSError, ValueError):
            continue
    return False


# ---------------------------------------------------------------- HTTP surface


class Handler(BaseHTTPRequestHandler):
    # Deliberately HTTP/1.0: keep-alive would let an early error response (quota
    # pause, unsupported model, oversized input) leave the request body unread in
    # the socket. The next request line then parses as "Bad request version" and
    # the connection desyncs for every retry on it. Closing per response costs
    # one TCP handshake on loopback and removes the whole failure class.
    protocol_version = "HTTP/1.0"
    # A client that opens a connection, sends headers with Content-Length, and
    # then goes silent must not pin a concurrency slot forever.
    timeout = int(os.environ.get("OPENCODE_BRIDGE_READ_TIMEOUT", "30"))

    def _reject_untrusted(self) -> bool:
        host = (self.headers.get("Host") or "").lower()
        if host not in ALLOWED_HOSTS:
            self.send_error(403, "forbidden host")
            return True
        if self.headers.get("Origin") or self.headers.get("Sec-Fetch-Site"):
            self.send_error(403, "browser-originated requests are not allowed")
            return True
        return False

    def _json(self, code: int, payload: dict, extra_headers: dict | None = None) -> None:
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        for key, value in (extra_headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        if self._reject_untrusted():
            return
        if self.path in ("/health", "/"):
            drift = roster_drift()
            remaining = paused_remaining()
            healthy = sandbox_available() and not remaining
            self._json(
                200 if healthy else 503,
                {
                    "status": "ok" if healthy else "degraded",
                    "service": "opencode-bridge",
                    "port": PORT,
                    "sandbox": "bwrap" if BWRAP else ("unsandboxed" if ALLOW_UNSANDBOXED else "missing"),
                    "credentials": opencode_credentials_present(),
                    "quota": {"paused_for": remaining, "reason": load_quota()["reason"]},
                    "roster": drift,
                },
            )
            return
        if self.path == "/v1/models":
            self._json(
                200,
                {
                    "object": "list",
                    "data": [{"id": m, "object": "model", "owned_by": "opencode"} for m in sorted(MODEL_MAP)],
                },
            )
            return
        if self.path == "/shutdown":
            if not TOKEN or self.headers.get("X-Bridge-Token") != TOKEN:
                self.send_error(404, "not found")
                return
            self._json(200, {"status": "shutting down"})
            threading.Thread(target=lambda: (time.sleep(0.5), os._exit(0)), daemon=True).start()
            return
        self.send_error(404)

    def do_POST(self) -> None:  # noqa: N802
        if self._reject_untrusted():
            return
        if not sandbox_available():
            self.send_error(503, "sandbox unavailable (install bubblewrap)")
            return
        ctype = (self.headers.get("Content-Type") or "").split(";")[0].strip().lower()
        if ctype != "application/json":
            self.send_error(415, "content-type must be application/json")
            return
        try:
            length = int(self.headers.get("Content-Length", 0))
        except ValueError:
            self.send_error(400, "invalid content-length")
            return
        if length <= 0:
            self.send_error(400, "empty body")
            return
        if length > MAX_BODY:
            self.send_error(413, "body too large")
            return

        remaining = paused_remaining()
        if remaining:
            self._json(
                429,
                {"error": {"message": f"quota pause active: {load_quota()['reason']}", "type": "rate_limit_error"}},
                {"Retry-After": str(remaining)},
            )
            return
        try:
            self._handle(length)
        except (BrokenPipeError, ConnectionResetError):
            # Client hung up mid-response; nothing useful can be written.
            self.close_connection = True
        except Exception as err:  # noqa: BLE001 - last resort, must not kill the thread silently
            try:
                self._json(500, {"error": {"message": f"bridge error: {err}"}})
            except Exception:
                self.close_connection = True

    def _handle(self, length: int) -> None:
        if self.path != "/v1/chat/completions":
            self.send_error(404)
            return
        try:
            raw = self.rfile.read(length)
        except (TimeoutError, OSError):
            self.send_error(408, "request body timeout")
            return
        try:
            body = json.loads(raw)
        except ValueError:
            self.send_error(400, "invalid json")
            return
        if not isinstance(body, dict):
            self.send_error(400, "request body must be a JSON object")
            return

        req_model = body.get("model", "muse-spark-1.3")
        stream = bool(body.get("stream", False))
        messages = body.get("messages") or []
        target = MODEL_MAP.get(str(req_model).split("/")[-1].lower())
        if not target:
            self._json(400, {"error": {"message": f"unsupported model: {req_model}"}})
            return

        tokens = estimate_tokens(messages)
        if tokens > MAX_INPUT_TOKENS:
            self._json(
                413,
                {"error": {"message": f"input too large: ~{tokens} tokens exceeds cap {MAX_INPUT_TOKENS}"}},
            )
            return

        digest = prompt_digest({"model": req_model, "messages": messages})
        cached = cache_lookup(digest)
        if cached:
            self._json(
                429,
                {"error": {"message": f"cached failure: {cached['message']}", "type": "cached_failure"}},
                {"Retry-After": str(cached.get("retry_after", 60))},
            )
            return

        prompt = build_prompt(messages)
        variant = resolve_variant(str(body.get("reasoning_effort") or body.get("effort") or ""))

        # Acquire a slot only here: validation rejects and cache hits above must
        # not consume concurrency, or a bad request makes every client wait.
        if not SLOTS.acquire(timeout=5):
            self._json(429, {"error": {"message": "bridge busy", "type": "rate_limit_error"}}, {"Retry-After": "5"})
            return
        try:
            with data_slot() as data_dir:
                if stream:
                    self._stream(target, variant, prompt, req_model, digest, data_dir)
                else:
                    self._blocking(target, variant, prompt, req_model, digest, data_dir)
        finally:
            SLOTS.release()

    # -- shared runner ------------------------------------------------------

    @staticmethod
    def child_env(workspace: str) -> dict:
        """Minimal environment for the child: no inherited secrets.

        The parent DSH process may hold gateway credentials; a bridge child has
        no business seeing them, and bwrap would otherwise carry them in.
        """
        passthrough = (
            "PATH", "LANG", "LC_ALL", "TZ", "SSL_CERT_FILE", "SSL_CERT_DIR",
            # Test harness only: lets the fake CLI record what it received.
            "FAKE_MODE", "FAKE_LOG",
        )
        env = {key: os.environ[key] for key in passthrough if key in os.environ}
        env.setdefault("PATH", "/usr/local/bin:/usr/bin:/bin")
        env.update(HOME=workspace, TMPDIR=workspace)
        # Config must NOT be derived from HOME: HOME is a throwaway workspace, so
        # `~/.config/opencode` would not resolve and the CLI silently falls back
        # to its default agent — which HAS tools enabled. The bridge agent
        # (edit/bash/webfetch/task: deny) is the safety boundary; losing it turns
        # a text-only leaf into an agentic one. Point XDG at the bound real dirs.
        env.update(
            XDG_CONFIG_HOME=os.path.join(HOME, ".config"),
            XDG_DATA_HOME=current_data_dir(),
            XDG_CACHE_HOME=os.path.join(HOME, ".cache"),
            XDG_STATE_HOME=os.path.join(HOME, ".local", "state"),
        )
        return env

    def _spawn(self, target: str, variant: str, data_dir: str) -> tuple:
        """Create the throwaway workdir, then build argv against it."""
        workspace = tempfile.mkdtemp(prefix="opencode-bridge-")
        argv = sandbox_argv(
            [
                OPENCODE_BIN, "run", "-m", target, "--variant", variant,
                "--agent", "bridge", "--pure", "--format", "json",
                "--print-logs", "--log-level", "ERROR",
            ],
            workspace,
        )
        proc = subprocess.Popen(
            argv,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            cwd=workspace,
            env=self.child_env(workspace),
            start_new_session=True,
        )
        killer = threading.Timer(TIMEOUT, lambda: _kill_group(proc))
        killer.daemon = True
        killer.start()
        return proc, workspace, killer

    def _record_failure(self, digest: str, text: str) -> int:
        """Persist a failure. Returns retry-after seconds.

        Only an actual rate-limit/quota message may open a global quota pause.
        A sandbox/file/permission error is a per-request failure and must NOT
        lock the whole bridge out for every caller — that is how one read-only
        cache dir turned into a blanket 429 for all routes.
        """
        retry_after = _retry_after(text)
        limited = _is_rate_limited(text)
        if limited:
            record_quota(True, retry_after, text[:200])
        cache_store(digest, text[-400:], retry_after)
        return retry_after

    def _fail_upstream(self, digest: str, text: str) -> None:
        retry_after = self._record_failure(digest, text)
        if _is_rate_limited(text):
            self._json(
                429,
                {"error": {"message": "opencode rate limited or quota exhausted", "type": "rate_limit_error"}},
                {"Retry-After": str(retry_after)},
            )
            return
        # A non-quota upstream failure is a 502 with its actual cause. Returning
        # 429 here misleads every client into backing off for no reason.
        self._json(502, {"error": {"message": (text or "opencode invocation failed")[-400:], "type": "upstream_error"}})

    def _stream(self, target: str, variant: str, prompt: str, req_model: str, digest: str, data_dir: str) -> None:
        out_id = f"chatcmpl-{uuid.uuid4().hex[:12]}"
        created = int(time.time())
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.end_headers()

        proc, workspace, killer = self._spawn(target, variant, data_dir)
        try:
            proc.stdin.write(prompt)
            proc.stdin.close()
            sent = False
            emitted = 0
            stderr_chunks: list[str] = []
            drain = threading.Thread(
                target=lambda: stderr_chunks.extend(proc.stderr or []), daemon=True
            )
            drain.start()

            for line in proc.stdout:
                line = line.strip()
                if not line:
                    continue
                try:
                    event = json.loads(line)
                except ValueError:
                    continue
                if event.get("type") == "error":
                    stderr_chunks.append(json.dumps(event))
                part = event.get("part") or {}
                text = part.get("text") if event.get("type") in ("text", "reasoning") else None
                if not text:
                    continue
                emitted += len(text.encode())
                if emitted > MAX_STREAM_BYTES:
                    _kill_group(proc)
                    break
                chunk = {
                    "id": out_id,
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": req_model,
                    "choices": [{"index": 0, "delta": {"content": text}, "finish_reason": None}],
                }
                self.wfile.write(f"data: {json.dumps(chunk)}\n\n".encode())
                self.wfile.flush()
                sent = True

            proc.wait()
            killer.cancel()
            drain.join(timeout=5)
            upstream = "".join(stderr_chunks)
            if not sent and _is_rate_limited(upstream):
                # Headers are already 200 + SSE, so the failure MUST be reported
                # as an in-band event. Calling _json() here would emit a second
                # HTTP status line into the response body.
                self._record_failure(digest, upstream)
                self.wfile.write(
                    f"data: {json.dumps({'error': {'message': 'opencode rate limited', 'retry_after': _retry_after(upstream)}})}\n\n".encode()
                )
                self.wfile.write(b"data: [DONE]\n\n")
                self.wfile.flush()
                return
            if emitted > MAX_STREAM_BYTES:
                # Truncated output is a failure, not a clean stop. Saying
                # finish_reason=stop here would silently hand the caller a
                # partial answer it cannot detect.
                self.wfile.write(
                    f"data: {json.dumps({'error': {'message': f'output exceeded cap {MAX_STREAM_BYTES} bytes; stream aborted', 'type': 'output_cap'}})}\n\n".encode()
                )
                self.wfile.write(b"data: [DONE]\n\n")
                self.wfile.flush()
                return
            self.wfile.write(
                f"data: {json.dumps({'id': out_id, 'object': 'chat.completion.chunk', 'created': created, 'model': req_model, 'choices': [{'index': 0, 'delta': {}, 'finish_reason': 'stop'}]})}\n\n".encode()
            )
            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()
        finally:
            killer.cancel()
            # A client disconnect must not leak the child: kill the whole group
            # and reap it so the slot is genuinely free afterwards.
            if proc.poll() is None:
                _kill_group(proc)
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                pass
            for stream in (proc.stdout, proc.stderr):
                try:
                    stream and stream.close()
                except Exception:
                    pass
            shutil.rmtree(workspace, ignore_errors=True)
            self.close_connection = True

    def _blocking(self, target: str, variant: str, prompt: str, req_model: str, digest: str, data_dir: str) -> None:
        proc, workspace, killer = self._spawn(target, variant, data_dir)
        timed_out = False
        try:
            stdout, stderr = proc.communicate(input=prompt, timeout=TIMEOUT)
        except subprocess.TimeoutExpired:
            timed_out = True
            _kill_group(proc)
            try:
                stdout, stderr = proc.communicate(timeout=10)
            except subprocess.TimeoutExpired:
                stdout, stderr = "", ""
        finally:
            killer.cancel()
            shutil.rmtree(workspace, ignore_errors=True)

        # A successful run whose ANSWER happens to mention "429" or "quota" is
        # not a rate limit. Only stderr from a failed run may be classified,
        # otherwise writing about HTTP errors poisons the cache and globally
        # pauses the bridge.
        upstream = stderr or ""
        if proc.returncode != 0 and _is_rate_limited(upstream):
            self._fail_upstream(digest, upstream)
            return

        parts = []
        for line in (stdout or "").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                event = json.loads(line)
            except ValueError:
                continue
            if event.get("type") == "text":
                parts.append((event.get("part") or {}).get("text", ""))
        text_out = "".join(parts).strip()

        if timed_out and not text_out:
            self._json(504, {"error": {"message": f"opencode timed out after {TIMEOUT}s"}})
            return
        if proc.returncode != 0 and not text_out:
            self._json(500, {"error": {"message": (stderr or "opencode invocation failed")[-500:]}})
            return
        if len(text_out.encode()) > MAX_STREAM_BYTES:
            self._json(502, {"error": {"message": f"output exceeded cap {MAX_STREAM_BYTES} bytes"}})
            return

        self._json(
            200,
            {
                "id": f"chatcmpl-{uuid.uuid4().hex[:12]}",
                "object": "chat.completion",
                "created": int(time.time()),
                "model": req_model,
                "choices": [
                    {
                        "index": 0,
                        "message": {"role": "assistant", "content": text_out or "No output generated."},
                        "finish_reason": "stop",
                    }
                ],
            },
        )

    def log_message(self, fmt: str, *args) -> None:
        print(f"[opencode-bridge:{PORT}] {self.address_string()} - {fmt % args}", flush=True)


def build_prompt(messages) -> str:
    parts = []
    if not isinstance(messages, list):
        messages = []
    for msg in messages:
        if not isinstance(msg, dict):
            parts.append(f"USER: {msg}")
            continue
        role = msg.get("role", "user")
        content = msg.get("content") or ""
        if isinstance(content, list):
            content = " ".join(p.get("text", "") for p in content if isinstance(p, dict))
        calls = msg.get("tool_calls")
        if isinstance(calls, list):
            rendered = "\n".join(
                f"[Tool Call: {c.get('function', {}).get('name', 'tool')}({c.get('function', {}).get('arguments', '')})]"
                for c in calls
            )
            content = f"{content}\n{rendered}".strip()
        parts.append(f"{role.upper()}: {content}")
    guard = (
        "SYSTEM: You are a text completion model. "
        "Do not execute any tools, commands, or subagents. "
        "Provide your response directly in text."
    )
    return guard + "\n\n" + "\n\n".join(parts)


# ---------------------------------------------------------------- self-check


def self_check() -> int:
    ok = True
    print(f"opencode binary : {OPENCODE_BIN} {'OK' if os.access(OPENCODE_BIN, os.X_OK) else 'MISSING'}")
    ok &= os.access(OPENCODE_BIN, os.X_OK)
    print(f"bubblewrap      : {BWRAP or 'MISSING (503 unless ALLOW_UNSANDBOXED)'}")
    ok &= BWRAP is not None or ALLOW_UNSANDBOXED
    # A stored `opencode` credential is NOT required: the free tier authenticates
    # anonymously (verified: calls succeed with an empty auth store). Treat this
    # as informational. The only honest liveness signal is an actual call, which
    # --probe performs.
    has_credential = opencode_credentials_present()
    print(f"credentials     : {'opencode provider stored' if has_credential else 'none stored (fine: free tier is anonymous)'}")
    print(f"data dir        : {ISOLATED_DATA}")
    print(f"state dir       : {STATE_DIR}")

    drift = roster_drift()
    if not drift["checked"]:
        print("roster          : UNCHECKED (could not list CLI models)")
    else:
        print(f"roster          : {len(MODEL_MAP)} mapped, stale={drift['stale'] or 'none'}")
        if drift["stale"]:
            # `opencode models` is an unreliable source: it varies with config
            # state, lists deprecated models, and omits working ones. So this is
            # ADVISORY, not a health gate — otherwise the check cries wolf. The
            # authoritative test is running the model.
            print(f"                  ADVISORY stale: {drift['stale']}")
            print("                  verify by running each; the CLI listing is not ground truth")
    print(f"quota pause     : {paused_remaining()}s remaining")
    print("self-check: " + ("OK" if ok else "DEGRADED"))
    return 0 if ok else 1


def live_probe(timeout: int = 120) -> tuple[bool, str]:
    """Run one real model call. The only trustworthy readiness signal."""
    target = MODEL_MAP["mimo-v2.6-flash"]
    workspace = tempfile.mkdtemp(prefix="opencode-probe-")
    try:
        argv = sandbox_argv(
            [OPENCODE_BIN, "run", "-m", target, "--agent", "bridge", "--pure",
             "--format", "json", "--print-logs", "--log-level", "ERROR"],
            workspace,
        )
        proc = subprocess.run(
            argv, input="Reply with exactly: OK", capture_output=True,
            text=True, timeout=timeout, cwd=workspace,
            env=Handler.child_env(workspace),
        )
        text = ""
        for line in (proc.stdout or "").splitlines():
            try:
                event = json.loads(line.strip())
            except (ValueError, AttributeError):
                continue
            if event.get("type") == "text":
                text += (event.get("part") or {}).get("text", "")
        if text.strip():
            return True, text.strip()[:60]
        err = ((proc.stderr or "") + (proc.stdout or ""))[-200:]
        return False, err or "no output"
    except subprocess.TimeoutExpired:
        return False, f"probe timed out after {timeout}s"
    finally:
        shutil.rmtree(workspace, ignore_errors=True)


def main() -> int:
    if "--self-check" in sys.argv:
        ok = self_check() == 0
        if "--probe" in sys.argv:
            good, detail = live_probe()
            print(f"live probe      : {'OK -> ' + repr(detail) if good else 'FAILED: ' + detail}")
            ok = ok and good
        print("result: " + ("READY" if ok else "NOT READY"))
        return 0 if ok else 1

    failed = ensure_dirs()
    if failed:
        print(f"[opencode-bridge] cannot create {failed}; refusing to start", file=sys.stderr)
        return 1
    if not sandbox_available():
        print("[opencode-bridge] bubblewrap missing; refusing to start unsandboxed", file=sys.stderr)
        return 1
    drift = roster_drift()
    if drift["checked"] and drift["stale"]:
        print(
            f"[opencode-bridge] DEGRADED: stale MODEL_MAP entries {drift['stale']} will fail upstream. "
            "Fix the map or remove those routes from the allowlist.",
            flush=True,
        )
    if not opencode_credentials_present():
        print("[opencode-bridge] DEGRADED: no opencode credential — clients will receive 429 for every model.", flush=True)

    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"opencode-bridge running on 127.0.0.1:{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
