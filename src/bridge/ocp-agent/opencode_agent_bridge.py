#!/usr/bin/env python3
"""opencode-agent-bridge: OpenAI-compatible shim that keeps OpenCode's TOOLS.

Why this exists
---------------
`opencode_bridge.py` (port 8879) injects "You are a text completion model. Do
not execute any tools" and renders incoming tool_calls as literal text. That
makes `ocp/*` a text-only leaf, which in an agentic harness is an economic trap:
the orchestrator must gather every file into its OWN context (measured: ~588k
prompt tokens per call, 47.9% cache hit), hand it over, wait, then pay again to
apply the answer.

Proof this matters (2026-10-27, same packet both ways):
  * text-only leaf, files pasted in        -> diagnosed correctly
  * text-only leaf, must find files itself -> "I can't read the repo" (no work)
  * this shim, `opencode run --auto`       -> located, read, fixed, re-ran,
                                              reported. 208 input tokens. 18s.

What it deliberately gives up
-----------------------------
OpenCode runs tools on ITS side and returns final text. Therefore:
  * DSH's `tools` array is ignored (no client-side tool_calls come back)
  * DSH's `permissions: readonly|workspace-write` CANNOT be enforced
  * `--auto` auto-approves tools, so the model gets real bash

That trade is only acceptable because of the sandbox below. Without it, do not
run this service.

Sandbox posture (fail-closed, hardened by the lessons in opencode_bridge.py):
  * bubblewrap: read-only /, private tmpfs HOME, PID unshare, die-with-parent
  * the ONLY writable paths are the per-run workspace and the CLI cache dir
  * config is read-only so a run cannot rewrite the host CLI and persist
  * child env is scrubbed of every credential-shaped variable
  * XDG_CONFIG_HOME points at the bound real dir, or the CLI silently falls
    back to its default agent
  * missing bwrap => 503, never a silent unsandboxed run
"""

from __future__ import annotations

import contextlib
import fcntl
import hashlib
import json
import os
import re
import select
import shutil
import signal
import subprocess
import socket
import sys
import tempfile
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HOME = os.path.expanduser("~")
OPENCODE_BIN = os.environ.get("OPENCODE_BIN", os.path.join(HOME, ".opencode", "bin", "opencode"))
PORT = int(os.environ.get("OPENCODE_AGENT_PORT", "8879"))
# Caps are SAFETY RAILS, not quotas. The free tier's real limit is upstream and
# IP-based (handled by the operator), so the bridge must not be the bottleneck.
# Each value is generous; they exist only so one runaway request cannot take the
# host down.
MAX_BODY = int(os.environ.get("OPENCODE_AGENT_MAX_BODY", str(64 * 1024 * 1024)))
# The prompt is passed as a single argv element, and Linux caps one argument at
# MAX_ARG_STRLEN (128 KiB). A larger packet crashed execve with E2BIG and surfaced
# as an opaque 500, so the limit is enforced up front with a clear message.
MAX_PROMPT_BYTES = int(os.environ.get("OPENCODE_AGENT_MAX_PROMPT", str(120 * 1024)))
# Extra read-only paths to bind into every sandbox, colon-separated. This exists
# for multi-file project tools that the fail-closed default refuses to guess at.
EXTRA_BINDS = [p for p in os.environ.get("OPENCODE_AGENT_EXTRA_BINDS", "").split(os.pathsep) if p]
# Host control sockets to neutralise. Read-only mounts do not stop connect() on a
# unix socket, so these are replaced with /dev/null. Docker/DBus grant host
# control; the CLI needs neither.
HOST_SOCKETS = [
    "/run/docker.sock",
    "/run/podman/podman.sock",
    "/run/dbus/system_bus_socket",
    "/var/run/docker.sock",
]
MAX_CONCURRENCY = max(1, min(32, int(os.environ.get("OPENCODE_AGENT_MAX_CONCURRENCY", "8"))))
TIMEOUT = int(os.environ.get("OPENCODE_AGENT_TIMEOUT", "1800"))
MAX_OUTPUT_BYTES = int(os.environ.get("OPENCODE_AGENT_MAX_STREAM_BYTES", str(8 * 1024 * 1024)))
TOKEN = os.environ.get("OPENCODE_AGENT_TOKEN", "")
ALLOW_UNSANDBOXED = os.environ.get("OPENCODE_AGENT_ALLOW_UNSANDBOXED") == "1"

# Where a packet's files live. Requests may name a subdirectory; they may never
# escape this root, and the path is resolved + checked, not trusted.
# Packets may name a subdirectory of this root and may never escape it.
WORKSPACE_ROOT = os.path.abspath(os.environ.get("OPENCODE_AGENT_ROOT", os.path.join(HOME, "Projects")))
# A caller that forgets to scope used to inherit WORKSPACE_ROOT, i.e. all of
# ~/Projects with read/write/bash. Observed twice: the leaf wrote into the wrong
# project and answered about the wrong directory. Unscoped now means a small
# scratch area, so forgetting the directive is harmless instead of dangerous.
DEFAULT_WORKSPACE = os.environ.get(
    "OPENCODE_AGENT_DEFAULT_WS",
    os.path.join(HOME, ".local", "share", "opencode-agent", "scratch"),
)
CACHE_DIR = os.path.join(HOME, ".cache", "opencode")
# Per-service scratch for CLI runtime state (never inside a packet workspace).
RUNTIME_DIR = os.path.join(HOME, ".local", "share", "opencode-agent", "run")
CONFIG_DIR = os.path.join(HOME, ".config", "opencode")
BWRAP = shutil.which("bwrap")
ALLOWED_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
SLOTS = threading.BoundedSemaphore(MAX_CONCURRENCY)
# How long a caller may wait for a busy packet before getting 503 packet_busy.
# MUST stay well below the client's own request timeout. At 120s this was longer
# than the caller's socket timeout, so a busy packet looked like a HUNG run: the
# client gave up and retried before the 503 ever arrived, and a subagent sat
# "running" for 14 minutes with zero tools and no output. A short wait turns
# contention into a fast, actionable error instead of an apparent hang.
PACKET_LOCK_TIMEOUT = float(os.environ.get("OPENCODE_AGENT_PACKET_LOCK_TIMEOUT", "8"))

# Per-packet serialisation. SLOTS is a global cap, so two leaves pointed at the
# same workspace could write the same files at once. Each packet gets its own
# exclusive flock; different packets still run in parallel.
_packet_locks: dict = {}
_packet_locks_guard = threading.Lock()
_packet_overlaps = 0
_packet_holders: dict = {}


def _packet_lock_path(workspace: str) -> str | None:
    """Lock file for a packet, or None when no writable location exists.

    The lock is a concurrency guard, not a security boundary: if no writable
    state dir exists, running unserialised beats refusing every request.
    """
    digest = hashlib.sha256(os.path.realpath(workspace).encode()).hexdigest()[:16]
    for base in (RUNTIME_DIR, os.path.join(tempfile.gettempdir(), "opencode-agent-locks")):
        try:
            os.makedirs(base, exist_ok=True)
            path = os.path.join(base, f"{digest}.lock")
            with open(path, "a+"):
                return path
        except OSError:
            continue
    return None


@contextlib.contextmanager
def packet_lock(workspace: str, timeout: float | None = None):
    """Exclusive access to one packet directory for the duration of a run.

    Three mechanisms, each earned by a measured failure:
      * a threading.Lock serialises threads INSIDE this process, because flock
        is per open-file-description — separate opens in one process never block
        each other (measured: 3 concurrent holders with flock alone);
      * fcntl.flock on a lock file serialises SEPARATE processes;
      * `timeout` bounds the wait, so a caller gets 503 packet-busy instead of
        pinning a slot for the full run timeout.
    """
    global _packet_overlaps
    key = os.path.realpath(workspace)

    with _packet_locks_guard:
        entry = _packet_locks.get(key)
        if entry is None:
            entry = _packet_locks[key] = [threading.Lock(), 0]
        thread_lock = entry[0]

    acquired = thread_lock.acquire(timeout=timeout) if timeout else thread_lock.acquire()
    if not acquired:
        raise TimeoutError(f"packet busy: {key}")

    with _packet_locks_guard:
        entry[1] += 1
        # Two runs genuinely holding the same packet at once is the bug this
        # lock exists to prevent; the counter is only readable while both hold.
        if entry[1] > 1:
            _packet_overlaps += 1

    handle = None
    try:
        path = _packet_lock_path(workspace)
        if path is not None:
            try:
                handle = open(path, "a+")
                fcntl.flock(handle.fileno(), fcntl.LOCK_EX)
            except OSError:
                if handle is not None:
                    handle.close()
                handle = None
        yield
    finally:
        if handle is not None:
            try:
                fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
            except OSError:
                pass
            finally:
                handle.close()
        with _packet_locks_guard:
            entry[1] -= 1
        thread_lock.release()


def lock_overlaps_for_tests() -> int:
    """How many times two runs wanted the same packet lock at once."""
    return _packet_overlaps

# Exactly the models verified by a live call. Never advertise what the CLI has
# not just answered with — `opencode models` lists deprecated and empty routes.
MODEL_MAP = {
    "deepseek-v4.1-flash": "opencode/deepseek-v4.1-flash-free",
    "glm-5.3-flash": "opencode/glm-5.3-flash-free",
    "mimo-v2.6-flash": "opencode/mimo-v2.6-flash-free",
    "nemotron-3.5-super-vl": "opencode/nemotron-3.5-super-vl-free",
    "nemotron-3.5-lightning": "opencode/nemotron-3.5-lightning-free",
    "big-pickle": "opencode/big-pickle",
}

RATE_LIMIT_RE = re.compile(r"rate limit|too many requests|quota|429|usage limit", re.I)
RESET_RE = re.compile(r"(?:resets? in|retry after)\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?", re.I)


def sandbox_available() -> bool:
    return BWRAP is not None or ALLOW_UNSANDBOXED


def resolve_variant(effort: str) -> str:
    """Map a requested effort onto an opencode --variant.

    Without this the agent backend silently ignored reasoning_effort while the
    text-only backend honoured it — an inconsistency that made the two
    backends behave differently for the same request.
    """
    eff = (effort or "").lower().strip()
    return eff if eff in ("minimal", "low", "medium", "high", "xhigh", "max") else "high"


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


def resolve_workspace(requested: str | None) -> str:
    """Resolve the packet directory and refuse anything outside the allowed roots.

    Path traversal is not theoretical: the caller chooses the string, and
    `--auto` means the model can then write inside whatever we hand it. Resolve
    first, then compare, then hand over the real path.

    Two roots are allowed: WORKSPACE_ROOT for named packets, and the scratch
    directory that unscoped calls land in. An absolute path is only honoured if
    it equals the scratch dir; everything else is treated as relative to the
    project root.
    """
    root = os.path.realpath(WORKSPACE_ROOT)
    scratch = os.path.realpath(DEFAULT_WORKSPACE) if DEFAULT_WORKSPACE else None

    name = (requested or "").strip()
    if not name:
        if not scratch:
            raise ValueError("no workspace given and no scratch directory configured")
        os.makedirs(scratch, exist_ok=True)
        return scratch

    if os.path.isabs(name):
        candidate = os.path.realpath(name)
        allowed = [root] + ([scratch] if scratch else [])
        if not any(candidate == a or candidate.startswith(a + os.sep) for a in allowed):
            raise ValueError(f"absolute workspace not allowed: {requested!r}")
        # The scratch area is ours to create; a caller-supplied project path is not.
        if scratch and (candidate == scratch or candidate.startswith(scratch + os.sep)):
            os.makedirs(candidate, exist_ok=True)
    else:
        candidate = os.path.realpath(os.path.join(root, name))
        # The root itself is NOT a packet. `@workspace:.` used to resolve to
        # ~/Projects and hand a --auto leaf read/write/bash over every project.
        if not candidate.startswith(root + os.sep):
            raise ValueError(f"workspace escapes root: {requested!r}")

    if not os.path.isdir(candidate):
        raise ValueError(f"workspace does not exist: {candidate}")
    return candidate


def _packet_cache_dir(workspace: str) -> str | None:
    """Private writable cache for one packet, seeded with the model catalog."""
    digest = hashlib.sha256(os.path.realpath(workspace).encode()).hexdigest()[:16]
    base = os.path.join(RUNTIME_DIR, "packet-cache", digest)
    try:
        os.makedirs(base, exist_ok=True)
        catalog = os.path.join(CACHE_DIR, "models.json")
        target = os.path.join(base, "models.json")
        if os.path.exists(catalog) and not os.path.exists(target):
            shutil.copy2(catalog, target)
        return base
    except OSError:
        return None


def _readonly_extra_roots() -> list[str]:
    """Host paths a sandboxed leaf needs in order to run installed CLIs.

    The tmpfs over HOME hides everything beneath it, so a tool that is installed
    and on PATH still cannot be executed. That is how `rea`, `graphify` and
    `vidk` silently became "not found" from inside the sandbox.
    """
    roots: list[str] = []
    seen: set[str] = set()

    def add(path: str) -> None:
        if path and path not in seen and os.path.exists(path):
            seen.add(path)
            roots.append(path)

    add(os.path.join(HOME, ".local", "bin"))
    add(os.path.join(HOME, ".local", "lib", "npm", "bin"))
    add(os.path.join(HOME, ".local", "lib", "npm", "lib"))
    add(os.path.join(HOME, ".agents", "skills"))
    add(os.path.join(HOME, ".local", "lib",
                     f"python{sys.version_info.major}.{sys.version_info.minor}", "site-packages"))

    # ~/.local/bin entries are often symlinks into a project venv (vidk is), and
    # venvs may be editable installs whose .pth points back into the source tree.
    # Binding only the link leaves a dangling target, so resolve both.
    bin_dir = os.path.join(HOME, ".local", "bin")
    if os.path.isdir(bin_dir):
        for entry in sorted(os.listdir(bin_dir)):
            link = os.path.join(bin_dir, entry)
            if not os.path.islink(link):
                continue
            target = os.path.realpath(link)
            if not (target.startswith(HOME) and os.path.exists(target)):
                continue
            venv_root = target.split(os.sep + "bin" + os.sep)[0]
            lib_root = os.path.join(venv_root, "lib")
            has_venv_lib = any(
                os.path.isdir(os.path.join(lib_root, d, "site-packages"))
                for d in (os.listdir(lib_root) if os.path.isdir(lib_root) else [])
            )
            if has_venv_lib:
                add(venv_root)
            else:
                # A symlink into a project's bin/ that is NOT a venv entrypoint is
                # a multi-file tool (agy-status imports ../lib and ../dashboard).
                # Following its whole dependency graph would mount unrelated
                # project trees into every sandbox — a real read leak — so the
                # policy is fail-closed: bind only the entrypoint's own directory,
                # and if the tool needs more it simply will not run here. Set
                # OPENCODE_AGENT_EXTRA_BINDS to opt specific paths in explicitly.
                add(os.path.dirname(target))
                continue
            if not os.path.isdir(lib_root):
                continue
            for version_dir in sorted(os.listdir(lib_root)):
                site = os.path.join(lib_root, version_dir, "site-packages")
                if not os.path.isdir(site):
                    continue
                add(site)
                for pth in sorted(os.listdir(site)):
                    if not pth.endswith(".pth"):
                        continue
                    try:
                        text = open(os.path.join(site, pth), encoding="utf-8", errors="replace").read()
                    except OSError:
                        continue
                    for line in text.splitlines():
                        token = line.strip()
                        if token.startswith("/") and token.startswith(HOME) and os.path.isdir(token):
                            add(token)   # editable-install source tree
                        elif token.startswith("/") and token.startswith(HOME) and os.path.isfile(token):
                            continue      # .pth may reference a file; nothing to bind
    return roots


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
        # The session bus is a host-control channel, not a dependency: an empty
        # tmpfs here removes D-Bus, at-spi, ssh/gpg-agent sockets and the user
        # systemd manager from the child's view. Verified that `opencode --version`
        # still runs with it masked, so this costs nothing.
        "--tmpfs", "/run/user",
        "--unshare-pid",
        "--die-with-parent",
    ]
    # Neutralise host control sockets without masking /run: /etc/resolv.conf
    # symlinks into /run/systemd/resolve, so an empty tmpfs there killed DNS
    # ("Cannot connect to API"). Binding /dev/null over the individual sockets
    # removes the capability while leaving resolution intact.
    for socket_path in HOST_SOCKETS:
        if os.path.exists(socket_path):
            out += ["--ro-bind", os.devnull, socket_path]
    # Read-only: config, binary, CLI state. A compromised run must not be able to
    # rewrite the host CLI and persist into the next invocation.
    for path in (CONFIG_DIR, os.path.join(HOME, ".opencode"), OPENCODE_BIN):
        if os.path.exists(path):
            out += ["--ro-bind", path, path]
    for path in _readonly_extra_roots():
        out += ["--ro-bind", path, path]
    # Explicit opt-in for multi-file project tools the fail-closed policy refuses
    # to guess at (e.g. agy-status needs bin/ + lib/ + dashboard/).
    for path in EXTRA_BINDS:
        if os.path.exists(path):
            out += ["--ro-bind", path, path]
    # The version-guarded sitecustomize lives under the state dir, which is inside
    # the tmpfs'd HOME. Without this bind PYTHONPATH points at a path that does
    # not exist inside the sandbox and no user packages are ever found.
    bootstrap = _ensure_bootstrap()
    if bootstrap and os.path.isdir(bootstrap):
        out += ["--ro-bind", bootstrap, bootstrap]
    # Writable, but PRIVATE per packet: the CLI writes models.json into its cache
    # on every run. Sharing one writable dir let one packet poison the catalog
    # another packet would then use. The catalog is copied in, so a cold cache
    # still resolves models.
    packet_cache = _packet_cache_dir(workspace)
    if packet_cache:
        out += ["--bind", packet_cache, CACHE_DIR]
    elif os.path.isdir(CACHE_DIR):
        out += ["--bind", CACHE_DIR, CACHE_DIR]
    # Writable: the packet workspace, and nothing else.
    out += ["--bind", workspace, workspace, "--chdir", workspace]
    return out + argv


def child_env(workspace: str) -> dict:
    """Minimal env: no inherited credentials, config pinned to bound dirs."""
    passthrough = (
        "PATH", "LANG", "LC_ALL", "TZ", "SSL_CERT_FILE", "SSL_CERT_DIR",
        # Test harness only: lets the fake CLI select a mode and record what it saw.
        "FAKE_AGENT_MODE", "FAKE_AGENT_LOG",
    )
    env = {k: os.environ[k] for k in passthrough if k in os.environ}
    env.setdefault("PATH", "/usr/local/bin:/usr/bin:/bin")
    env.update(HOME=workspace, TMPDIR=workspace)
    # Must be explicit: HOME is a throwaway tmpfs, so any config lookup derived
    # from it resolves to nothing and the CLI silently falls back to its default
    # agent — which has tools enabled even in the text-only bridge.
    env.update(
        XDG_CONFIG_HOME=os.path.dirname(CONFIG_DIR),
        # Runtime state goes to a private dir OUTSIDE the packet workspace. It
        # used to be written inside it, which meant every packet that pointed at
        # a real repo left .xdg-data/.xdg-state behind — and `git add -A` tracked
        # 5000+ files of opencode internals.
        XDG_DATA_HOME=os.path.join(RUNTIME_DIR, "data"),
        XDG_CACHE_HOME=os.path.dirname(CACHE_DIR),
        XDG_STATE_HOME=os.path.join(RUNTIME_DIR, "state"),
    )
    # Python resolves user-site from HOME, which is the tmpfs here, so a CLI
    # installed under ~/.local/lib/pythonX/site-packages cannot import even when
    # its entrypoint is bound. Point PYTHONPATH at the real, bound directories.
    paths: list[str] = []
    user_site = os.path.join(
        HOME, ".local", "lib",
        f"python{sys.version_info.major}.{sys.version_info.minor}", "site-packages")
    if os.path.isdir(user_site):
        paths.append(user_site)
    # Only add venv paths whose interpreter version MATCHES this one. A venv tool
    # with its own shebang (vidk -> .venv312/bin/python) resolves its own deps;
    # injecting 3.14 packages into it breaks compiled modules like pydantic_core
    # ("cannot import name ArgsKwargs ... unknown location").
    tag = f"python{sys.version_info.major}.{sys.version_info.minor}"
    for root in _readonly_extra_roots():
        if not (root.endswith("site-packages") or "/src" in root):
            continue
        if "python3" in root and tag not in root and "/src" not in root:
            continue
        if root not in paths:
            paths.append(root)
    if paths:
        env["PYTHONPATH"] = os.pathsep.join(paths)
        # A venv tool must resolve its OWN environment. Its shebang names the venv
        # interpreter, and forcing a foreign PYTHONPATH over that breaks compiled
        # deps (pydantic_core) even when the version directory matches. Strip it
        # for entrypoints that live inside a .venv.
        env["__BRIDGE_PYTHONPATH"] = env["PYTHONPATH"]
    return env


BOOTSTRAP_DIR = os.path.join(STATE_DIR, "pybootstrap") if False else os.path.join(
    os.environ.get("OPENCODE_AGENT_STATE", os.path.join(HOME, ".local", "share", "opencode-bridge")),
    "pybootstrap")

_SITECUSTOMIZE = """import sys, os
# Version-aware path injection.
#
# The sandbox hides HOME, so ~/.local/lib/pythonX/site-packages is invisible to a
# python that derives user-site from HOME. Putting those paths on PYTHONPATH
# globally breaks tools that run under a DIFFERENT interpreter (a 3.12 venv
# importing 3.14 pydantic_core fails with "cannot import name ArgsKwargs").
# So the paths are injected only when the running interpreter matches.
_prefix = {prefix!r}
_entries = __entries__
if sys.prefix == _prefix or sys.version_info[:2] == ({major}, {minor}):
    for _p in _entries:
        if os.path.isdir(_p) and _p not in sys.path:
            sys.path.append(_p)
"""


def _ensure_bootstrap() -> str | None:
    """Write a version-guarded sitecustomize and return its directory."""
    try:
        os.makedirs(BOOTSTRAP_DIR, exist_ok=True)
        entries = [p for p in _readonly_extra_roots()
                   if p.endswith("site-packages") or p.endswith(os.sep + "src")]
        body = _SITECUSTOMIZE.format(
            prefix=sys.prefix,
            major=sys.version_info.major,
            minor=sys.version_info.minor,
        ).replace("__entries__", repr(entries))
        path = os.path.join(BOOTSTRAP_DIR, "sitecustomize.py")
        current = None
        try:
            current = open(path, encoding="utf-8").read()
        except OSError:
            pass
        if current != body:
            open(path, "w", encoding="utf-8").write(body)
        return BOOTSTRAP_DIR
    except OSError:
        return None


def command_env(workspace: str, argv: list[str]) -> dict:
    """Environment for one command, with version-safe module discovery."""
    env = child_env(workspace)
    env.pop("PYTHONPATH", None)
    bootstrap = _ensure_bootstrap()
    if bootstrap:
        env["PYTHONPATH"] = bootstrap
    return env


# Matches at line start OR right after the "USER: " prefix build_prompt adds.
# Line-anchored so an inline "@workspace:x" in prose cannot hijack the packet.
# Anchored at the START of the message, not any line: a pasted log containing
# "@workspace:other-repo" on its own line must not be able to redirect the run.
# Anchored to the FIRST NON-EMPTY LINE of the last user message, not to `\A`.
# `\A` was too strict: DSH prefixes its own status line and appends footers, so
# a real scoped packet never matched and silently fell back to scratch — the
# leaf then reported the project as missing. A per-line `^` with re.M is too
# loose in the other direction (any pasted log could hijack the packet), so the
# directive must still be the first line that carries content.
WORKSPACE_DIRECTIVE = re.compile(r"\A\s*@workspace:\s*(\S+)\s*(?:\n|$)", re.I)
# Tolerate a leading banner before the directive, but ONLY a banner: short,
# plain lines with no code fences, no colons-with-payload, and no "log/"
# "diff"/"output" style introducers. `here is the log:\n@workspace:evil` must
# NOT be accepted — that is the hijack this whole check exists to stop.
# Only an introducer that ENDS the banner line counts ("here is the log:"),
# not any word containing "file" — "⏵ Listing files" is an ordinary status line
# and must not be mistaken for a paste.
_BANNER_INTRODUCER = re.compile(
    r"(?::|\b(?:here|below|follows?|following|paste[ds]?)\b|```|~~~)\s*$", re.I)
WORKSPACE_DIRECTIVE_LEADING = re.compile(
    r"\A((?:[^\n]*\n){0,3}?)\s*@workspace:\s*(\S+)\s*(?:\n|$)", re.I)


def _locate_directive(text: str) -> tuple[int, str] | None:
    """Return (end_index, workspace) when this text carries a usable directive.

    One predicate, used both to CHOOSE which message to read and to EXTRACT the
    value. Splitting those two apart made the selection accept a message whose
    directive was later refused, which silently dropped a valid packet.
    """
    match = WORKSPACE_DIRECTIVE.search(text)
    if match:
        return match.end(), match.group(1)
    lead = WORKSPACE_DIRECTIVE_LEADING.search(text)
    if lead and not _BANNER_INTRODUCER.search(lead.group(1) or ""):
        return lead.end(), lead.group(2)
    return None


def extract_workspace_directive(messages) -> tuple[str, str | None]:
    """Pull `@workspace:path` from the LAST user message only.

    Gateways (9Router included) drop unknown body fields and custom headers, so
    message text is the only scoping channel that survives. It must be read
    BEFORE the conversation is flattened: scanning the flattened prompt let any
    pasted file, log, or earlier turn hijack the packet by containing its own
    line-start directive, moving an unscoped run out of the scratch dir into a
    real repo with --auto bash.
    """
    if not isinstance(messages, list) or not messages:
        return "", None

    def text_of(msg):
        content = msg.get("content") or ""
        if isinstance(content, list):
            content = " ".join(p.get("text", "") for p in content if isinstance(p, dict))
        return str(content)

    # DSH appends its OWN user-role messages after the real prompt: a
    # <system-reminder>, a runtime-context block, and a skill catalogue. Taking
    # "the last user message" therefore missed the directive entirely and the
    # packet silently fell back to scratch. Measured on a real subagent session:
    # [0] the prompt with @workspace:, [1] reminder, [2] runtime, [3] skills.
    # Scan backwards for the last user message that ACTUALLY carries a directive,
    # and only fall back to the last user message when none does.
    ordered = [m for m in messages if isinstance(m, dict) and m.get("role", "user") == "user"]
    if not ordered:
        return "", None
    chosen = None
    for msg in reversed(ordered):
        if _locate_directive(text_of(msg)) is not None:
            chosen = text_of(msg)
            break
    content = chosen if chosen is not None else text_of(ordered[-1])
    if isinstance(content, list):
        content = " ".join(p.get("text", "") for p in content if isinstance(p, dict))
    text = str(content)
    # Allow a short banner before the directive (DSH prepends one), but never a
    # directive buried deep in prose or a pasted artifact.
    found = _locate_directive(text)
    if found is None:
        return text, None
    end, name = found
    return text[end:].strip(), name


def build_prompt(messages) -> str:
    """Flatten the conversation. Tool definitions are intentionally dropped."""
    parts = []
    for msg in messages or []:
        if not isinstance(msg, dict):
            parts.append(f"USER: {msg}")
            continue
        role = msg.get("role", "user")
        content = msg.get("content") or ""
        if isinstance(content, list):
            content = " ".join(p.get("text", "") for p in content if isinstance(p, dict))
        parts.append(f"{role.upper()}: {content}")
    return "\n\n".join(parts)


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    timeout = int(os.environ.get("OPENCODE_AGENT_READ_TIMEOUT", "60"))

    def _reject_untrusted(self) -> bool:
        host = (self.headers.get("Host") or "").lower()
        if host not in ALLOWED_HOSTS:
            self.send_error(403, "forbidden host")
            return True
        if self.headers.get("Origin") or self.headers.get("Sec-Fetch-Site"):
            self.send_error(403, "browser-originated requests are not allowed")
            return True
        # The sandbox shares the host network namespace, so a sandboxed leaf can
        # reach this port and ask for a run in another packet. When a token is
        # configured it must be presented; unset keeps the single-user default.
        if TOKEN and self.headers.get("X-Bridge-Token") != TOKEN:
            self.send_error(401, "bridge token required")
            return True
        return False

    def _json(self, code: int, payload: dict, extra: dict | None = None) -> None:
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        if self._reject_untrusted():
            return
        if self.path in ("/health", "/"):
            healthy = sandbox_available()
            self._json(
                200 if healthy else 503,
                {
                    "status": "ok" if healthy else "degraded",
                    "service": "opencode-agent-bridge",
                    "port": PORT,
                    "sandbox": "bwrap" if BWRAP else ("unsandboxed" if ALLOW_UNSANDBOXED else "missing"),
                    "tools": "opencode-side (DSH tools ignored, permissions unenforced)",
                    "workspaceRoot": WORKSPACE_ROOT,
                },
            )
            return
        if self.path == "/v1/models":
            self._json(200, {
                "object": "list",
                "data": [{"id": m, "object": "model", "owned_by": "opencode"} for m in sorted(MODEL_MAP)],
            })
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

        try:
            self._handle(body)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        except Exception as err:  # noqa: BLE001
            try:
                self._json(500, {"error": {"message": f"agent bridge error: {err}"}})
            except Exception:
                self.close_connection = True

    def _handle(self, body: dict) -> None:
        if self.path != "/v1/chat/completions":
            self.send_error(404)
            return

        requested_model = body.get("model", "deepseek-v4.1-flash")
        target = MODEL_MAP.get(str(requested_model).split("/")[-1].lower())
        if not target:
            self._json(400, {"error": {"message": f"unsupported model: {requested_model}"}})
            return

        messages = body.get("messages")
        user_text, directive_ws = extract_workspace_directive(messages)
        prompt = build_prompt(messages)
        if not prompt.strip():
            self._json(400, {"error": {"message": "empty prompt"}})
            return
        prompt_size = len(prompt.encode("utf-8"))
        if prompt_size > MAX_PROMPT_BYTES:
            self._json(400, {
                "error": {
                    "message": (f"prompt is {prompt_size} bytes, over the {MAX_PROMPT_BYTES}-byte limit. "
                                "The prompt travels as a single argv element (Linux MAX_ARG_STRLEN is 128 KiB), "
                                "so send a scoped instruction and let the leaf read the files itself."),
                    "type": "prompt_too_large",
                }
            })
            return

        requested = (
            body.get("workspace")
            or self.headers.get("X-Workspace")
            or directive_ws
            or DEFAULT_WORKSPACE
            or None
        )
        try:
            workspace = resolve_workspace(requested)
        except ValueError as err:
            self._json(400, {"error": {"message": str(err)}})
            return

        # DSH subagents ALWAYS send stream:true. Ignoring it answered with a
        # single-line JSON body that 9Router's SSE parser read as ZERO chunks, so
        # the caller saw an empty response and re-sent the identical request
        # forever (one delegated task became four CLI runs).
        stream = bool(body.get("stream", False))
        variant = resolve_variant(str(body.get("reasoning_effort") or body.get("effort") or ""))
        # Order matters: take the PACKET lock first, then a global slot.
        # Acquiring the slot first let MAX_CONCURRENCY waiters for one busy
        # workspace hold every slot while blocked, starving all other packets.
        # packet_lock is a context manager, so the timeout raises on __enter__,
        # not at call time — it must be caught around the `with`.
        # Contention is NOT a quota wall, and conflating them cost real debugging
        # time: a caller that sees 429 concludes "switch to a paid route" when the
        # correct action is "wait 10 seconds". Only a genuine provider limit may
        # use 429; contention returns 503 with type=packet_busy and a short
        # Retry-After. 9Router rewrites our status code, so the TYPE and MESSAGE
        # are what actually survive to the caller — they must be unmistakable.
        try:
            with packet_lock(workspace, timeout=PACKET_LOCK_TIMEOUT):
                if not SLOTS.acquire(timeout=5):
                    self._json(503, {"error": {
                        "message": (f"bridge at capacity ({MAX_CONCURRENCY} concurrent runs). "
                                    "This is local contention, not a provider quota. Retry shortly."),
                        "type": "bridge_busy"}}, {"Retry-After": "5"})
                    return
                try:
                    self._spawn_and_reply(workspace, target, variant, prompt, requested_model, stream)
                finally:
                    SLOTS.release()
        except TimeoutError:
            self._json(503, {"error": {
                "message": (f"packet busy: another run holds workspace {os.path.basename(workspace)!r} "
                            f"after {PACKET_LOCK_TIMEOUT:.0f}s. This is local contention, not a quota "
                            "limit. Retry, or use a different @workspace: to run in parallel."),
                "type": "packet_busy"}}, {"Retry-After": "10"})
            return

    def _spawn_and_reply(self, workspace: str, target: str, variant: str,
                         prompt: str, requested_model: str, stream: bool = False) -> None:
        argv = sandbox_argv(
            [OPENCODE_BIN, "run", "--auto", "-m", target,
             "--variant", variant,
             "--format", "json",
             "--print-logs", "--log-level", "ERROR", prompt],
            workspace,
        )
        started = time.time()
        proc = subprocess.Popen(
            argv,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            cwd=workspace,
            env=command_env(workspace, argv),
            start_new_session=True,
        )
        killer = threading.Timer(TIMEOUT, lambda: _kill_group(proc))
        killer.daemon = True
        killer.start()

        # A client that hangs up must not leave a full sandboxed CLI run behind.
        # Without this watch, communicate() waits out the whole timeout on an
        # abandoned request: observed 24 orphans, 27 minutes old, each holding a
        # slot — the bridge then reports "bridge busy" to everyone.
        abandoned = threading.Event()
        stop_watcher = threading.Event()

        def watch_client() -> None:
            while proc.poll() is None:
                if stop_watcher.wait(1.0):
                    return
                try:
                    # Peek without consuming: a readable socket at EOF means gone.
                    readable, _, _ = select.select([self.connection], [], [], 0)
                    if readable:
                        if not self.connection.recv(1, socket.MSG_PEEK):
                            abandoned.set()
                            _kill_group(proc)
                            return
                except (OSError, ValueError):
                    abandoned.set()
                    _kill_group(proc)
                    return

        watcher = threading.Thread(target=watch_client, daemon=True)
        watcher.start()
        timed_out = False
        overflowed = False

        # Read incrementally so a runaway CLI is killed once it passes the cap.
        # communicate() would buffer the whole stream first, which made the
        # output cap decorative: a huge run still filled RAM before being
        # rejected. stdout is drained on a thread so stderr cannot deadlock it.
        budget = MAX_OUTPUT_BYTES
        chunks: list[str] = []
        overflow = threading.Event()

        def drain_stdout() -> None:
            nonlocal budget
            try:
                for line in proc.stdout:
                    if overflow.is_set():
                        return
                    budget -= len(line)
                    if budget < 0:
                        overflow.set()
                        _kill_group(proc)
                        return
                    chunks.append(line)
            except (ValueError, OSError):
                return

        drainer = threading.Thread(target=drain_stdout, daemon=True)
        drainer.start()
        try:
            stderr_chunks: list[str] = []

            def drain_stderr() -> None:
                try:
                    stderr_chunks.append(proc.stderr.read() if proc.stderr else "")
                except (ValueError, OSError):
                    pass

            err_thread = threading.Thread(target=drain_stderr, daemon=True)
            err_thread.start()
            proc.wait(timeout=TIMEOUT + 30)
        except subprocess.TimeoutExpired:
            timed_out = True
            _kill_group(proc)
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                pass
        finally:
            drainer.join(timeout=10)
            err_thread.join(timeout=10)
            overflowed = overflow.is_set()
            stdout = "".join(chunks) if chunks else ""
            stderr = (stderr_chunks[0] if stderr_chunks else "") or ""
            stop_watcher.set()
            killer.cancel()
            if proc.poll() is None:
                _kill_group(proc)
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                pass
            for pipe in (proc.stdout, proc.stderr):
                try:
                    pipe and pipe.close()
                except Exception:
                    pass
            if abandoned.is_set():
                self.close_connection = True

        text, tools_used, usage, stream_error = parse_events(stdout or "")
        upstream = stderr or ""

        # A run that did not exit cleanly is a FAILURE even when the CLI already
        # emitted narration. `opencode run --auto` narrates ("I will inspect the
        # files") before the step that dies, so guarding on `not text` reported
        # partial output as finish_reason=stop and the parent trusted it.
        # Reproduced before this fix: exit 1 + 429 on stderr -> HTTP 200.
        # A clean exit can still carry a stream-level error event (deprecated
        # model, rejected request): opencode reports those in-band and exits 0.
        # `returncode is None` means we could not reap the child: not success.
        failed = (
            proc.returncode != 0
            or timed_out
            or abandoned.is_set()
            or overflowed
            or bool(stream_error)
        )
        # Invariant: never classify a failure from stdout. An agent that reads a
        # file mentioning "429"/"quota" and then dies must not become a 429.
        # Only stderr and explicit error events may signal a rate limit.
        diagnostic = upstream + stream_error

        if failed and _is_rate_limited(diagnostic):
            retry = _retry_after(diagnostic)
            self._json(
                429,
                {"error": {"message": (f"provider quota exhausted (real rate limit from opencode, "
                                       f"not local contention). Switch to a Hive route or wait {retry}s."),
                           "type": "rate_limit_error",
                           "partial_text": text[-500:] or None}},
                {"Retry-After": str(retry)},
            )
            return
        if failed:
            # The timeout killer sends SIGKILL, so communicate() returns normally
            # and `timed_out` stays False; the negative returncode is the tell.
            # watch_client() SIGKILLs on disconnect, so a negative returncode is
            # ambiguous: check the disconnect flag BEFORE inferring a timeout.
            killed = proc.returncode is not None and proc.returncode < 0
            if overflowed:
                reason = f"exceeded the {MAX_OUTPUT_BYTES}-byte output cap and was killed"
            elif stream_error:
                reason = "reported an error event"
            elif abandoned.is_set():
                reason = "client disconnected"
            elif timed_out:
                reason = f"timed out after {TIMEOUT}s"
            elif killed:
                reason = "was killed externally"
            else:
                reason = f"exited {proc.returncode}"
            detail = (stream_error or upstream or text or "opencode failed")[-400:]
            self._json(
                502,
                {"error": {"message": f"opencode {reason}: {detail}",
                           "type": "upstream_error",
                           "partial_text": text[-500:] or None}},
            )
            return
        if not text:
            self._json(502, {"error": {"message": "opencode produced no output", "type": "upstream_error"}})
            return

        # P1-4: the cap was defined and never enforced; communicate() buffered
        # unbounded output in RAM.
        size = len(text.encode("utf-8"))
        if size > MAX_OUTPUT_BYTES:
            self._json(502, {"error": {"message": f"output exceeded cap {MAX_OUTPUT_BYTES} bytes ({size})",
                                       "type": "output_cap"}})
            return

        elapsed = round(time.time() - started, 1)
        out_id = f"chatcmpl-{uuid.uuid4().hex[:12]}"
        created = int(time.time())
        # Not an OpenAI field: tells the caller the leaf really executed.
        x_agent = {"tools": tools_used, "elapsed_s": elapsed, "workspace": workspace}
        content = text or "(no text output)"

        if stream:
            # Only the SUCCESS path switches to SSE. Every failure above has
            # already returned a real status code with no headers written, so a
            # caller still sees 429/503/502 instead of a 200 frame carrying an
            # error it cannot classify.
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "close")
            self.end_headers()
            frames = [
                {
                    "id": out_id, "object": "chat.completion.chunk",
                    "created": created, "model": requested_model,
                    "choices": [{"index": 0,
                                 "delta": {"role": "assistant", "content": content},
                                 "finish_reason": None}],
                },
                {
                    "id": out_id, "object": "chat.completion.chunk",
                    "created": created, "model": requested_model,
                    "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
                    "x_agent": x_agent,
                },
            ]
            if usage:
                frames[1]["usage"] = usage
            for frame in frames:
                self.wfile.write(f"data: {json.dumps(frame)}\n\n".encode())
            self.wfile.write(b"data: [DONE]\n\n")
            self.wfile.flush()
            return

        payload = {
            "id": out_id,
            "object": "chat.completion",
            "created": created,
            "model": requested_model,
            "choices": [{
                "index": 0,
                "message": {
                    "role": "assistant",
                    "content": content,
                },
                "finish_reason": "stop",
            }],
            "x_agent": x_agent,
        }
        if usage:
            payload["usage"] = usage
        self._json(200, payload)


def parse_events(stream: str) -> tuple[str, list[str], dict | None, str]:
    """Extract text, tools, usage, and any error the CLI reported.

    opencode can exit 0 while its stream carries a top-level
    {"type":"error","error":{"data":{"message":...}}} event — a deprecated model
    or a rejected request arrives that way. Ignoring it made a failed run look
    successful whenever the CLI exited cleanly, so the error text is returned and
    the caller treats it as a failure.
    """
    texts: list[str] = []
    tools: list[str] = []
    usage = None
    errors: list[str] = []
    for line in stream.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            event = json.loads(line)
        except ValueError:
            continue
        kind = event.get("type")
        part = event.get("part") or {}
        if kind == "error":
            detail = event.get("error") or {}
            message = (
                (detail.get("data") or {}).get("message")
                or detail.get("message")
                or json.dumps(detail)[:200]
            )
            errors.append(str(message))
        elif kind == "text" and part.get("text"):
            texts.append(part["text"])
        elif kind == "tool_use" or part.get("type") == "tool":
            name = part.get("tool")
            if name and name not in tools:
                tools.append(name)
        elif kind == "step_finish":
            tokens = part.get("tokens") or {}
            if tokens:
                cache = tokens.get("cache") or {}
                usage = {
                    "prompt_tokens": tokens.get("input", 0),
                    "completion_tokens": tokens.get("output", 0),
                    "total_tokens": tokens.get("total", 0),
                    "prompt_tokens_details": {"cached_tokens": cache.get("read", 0)},
                }
    return "".join(texts).strip(), tools, usage, " | ".join(errors)


def self_check() -> int:
    ok = True
    print(f"opencode binary : {OPENCODE_BIN} {'OK' if os.access(OPENCODE_BIN, os.X_OK) else 'MISSING'}")
    ok &= os.access(OPENCODE_BIN, os.X_OK)
    print(f"bubblewrap      : {BWRAP or 'MISSING (503 unless ALLOW_UNSANDBOXED)'}")
    ok &= BWRAP is not None or ALLOW_UNSANDBOXED
    print(f"workspace root  : {WORKSPACE_ROOT} {'OK' if os.path.isdir(WORKSPACE_ROOT) else 'MISSING'}")
    ok &= os.path.isdir(WORKSPACE_ROOT)
    print(f"port            : {PORT}")
    print(f"models          : {len(MODEL_MAP)} mapped")
    print("tools           : executed by opencode, NOT by DSH (permissions unenforceable)")
    print("self-check: " + ("OK" if ok else "DEGRADED"))
    return 0 if ok else 1


def main() -> int:
    if "--self-check" in sys.argv:
        return self_check()
    if not sandbox_available():
        print("[agent-bridge] bubblewrap missing; refusing to start unsandboxed", file=sys.stderr)
        return 1
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    print(f"opencode-agent-bridge running on 127.0.0.1:{PORT} (tools: opencode-side)", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
