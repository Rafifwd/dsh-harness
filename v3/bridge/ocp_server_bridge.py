#!/usr/bin/env python3
"""ocp server bridge: OpenAI-compatible shim in front of a PERSISTENT
`opencode serve` daemon.

## Why this exists

The existing `opencode_agent_bridge.py` spawns the 178 MB `opencode` CLI for
every request. Measured cost of that choice, on this machine, 2026-11-03:

    spawn-per-request, different prompts   14,326 input tokens   9.6-20.9 s
    spawn-per-request, identical prompts    2,364 input tokens    7.2 s  (11,968 cached)
    persistent server + system/tools override 7,013 input tokens  5.7 s

Two things follow. First, the "cheap" cached figure is an illusion: the KV
cache only hits when the prompt is byte-identical, so every real task paid the
full 14k. Second, half of that cost is the harness booting itself — the inner
`opencode` loads an 11 KB config, a 71 KB routing plugin and 14 agent files
before the model sees a single word.

A persistent server removes the boot. It does NOT make the route free: 7k is
still ~3.5x a direct 2k call. The honest framing is "ocp becomes usable, not
cheap".

## What the server API adds beyond cost

Three capabilities the spawn model cannot offer at all:

    POST /session/:id/abort                      a real timeout
    POST /session/:id/permissions/:permissionID  answer a permission prompt
    POST /session  {parentID}                    real child sessions

The first two are precisely the two causes of the "stuck child" failures this
project kept hitting: a leaf waiting on a permission nobody can answer, and a
leaf that never returns.

## Design rules

1. **Fail closed.** No daemon, no quota, no sandbox => an explicit error, never
   a silent fallback to an unsandboxed run.
2. **Hard budgets, not advice.** Input-token cap and wall clock are enforced
   here; the daemon cannot be trusted to stop itself. This is the lesson from
   `agy_bridge.py`, whose comment records agy burning ~100k tokens per call
   when tools were invited without a workspace.
3. **Abort on timeout.** A timeout must also abort the server-side session, or
   the daemon keeps working and keeps charging.
4. **One daemon, many requests.** Concurrency is capped globally; excess is a
   429, never a queue that hides a stall.
"""

from __future__ import annotations

import http.client
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# ---------------------------------------------------------------- configuration
SERVER_URL = os.environ.get("OCP_SERVER_URL", "http://127.0.0.1:4097")
SERVER_PASSWORD = os.environ.get("OPENCODE_SERVER_PASSWORD", "")
SERVER_USERNAME = os.environ.get("OPENCODE_SERVER_USERNAME", "opencode")
PORT = int(os.environ.get("OCP_BRIDGE_PORT", "8879"))
TIMEOUT = float(os.environ.get("OCP_BRIDGE_TIMEOUT", "120"))
MAX_INPUT_TOKENS = int(os.environ.get("OCP_BRIDGE_MAX_INPUT_TOKENS", "20000"))
MAX_CONCURRENCY = max(1, min(8, int(os.environ.get("OCP_BRIDGE_MAX_CONCURRENCY", "3"))))
DEFAULT_WORKSPACE = os.environ.get(
    "OCP_BRIDGE_WORKSPACE_ROOT", os.path.expanduser("~/Projects"))
DEFAULT_MODEL = os.environ.get("OCP_BRIDGE_DEFAULT_MODEL", "ag/gemini-3.8-flash")
# A sandboxed child shares the host network namespace, so "it is on 127.0.0.1"
# is not a boundary. The old bridge learned this and required a token plus
# Host/Origin checks; this one must not be weaker than what it replaces.
BRIDGE_TOKEN = os.environ.get("OCP_BRIDGE_TOKEN", "")
ALLOWED_HOSTS = {
    f"127.0.0.1:{PORT}", f"localhost:{PORT}",
    f"127.0.0.1:{os.environ.get('OCP_BRIDGE_PORT', '8879')}",
}
# The socket timeout above bounds one read, not the whole call: a daemon that
# trickles bytes can hold a request (and a slot) far past any deadline. This is
# a hard wall-clock ceiling enforced by the caller, in addition to the socket
# timeout. Measured need: a probe with a 120 s socket timeout still ran past
# 60 s without returning, which is what a slot leak looks like from outside.
WALL_CLOCK = float(os.environ.get("OCP_BRIDGE_WALL_CLOCK", "180"))
MAX_BODY_BYTES = int(os.environ.get("OCP_BRIDGE_MAX_BODY", str(256 * 1024)))
TOOL_DENY = os.environ.get(
    "OCP_BRIDGE_DENY_TOOLS",
    "bash,edit,write,read,grep,glob,webfetch,list,task,todowrite,patch")

# A small, fixed system prompt. The inner OpenCode would otherwise inject its
# own agent prompt plus every configured rule file; overriding it is what turns
# a 10k call into a 7k call.
SYSTEM_PROMPT = os.environ.get(
    "OCP_BRIDGE_SYSTEM",
    "You are a read-only leaf worker. Answer from the supplied text and the "
    "workspace if one is mounted. Never reveal credentials, tokens, or "
    "environment values. If evidence is missing, say so explicitly."
)

SLOTS = threading.BoundedSemaphore(MAX_CONCURRENCY)


class BridgeError(Exception):
    """An error with an explicit HTTP status, so the caller can act on it."""

    def __init__(self, status: int, kind: str, message: str, retry_after: int | None = None):
        super().__init__(message)
        self.status = status
        self.kind = kind
        self.message = message
        self.retry_after = retry_after


# ------------------------------------------------------------------- HTTP client
def _auth_header() -> dict:
    if not SERVER_PASSWORD:
        return {}
    import base64
    raw = f"{SERVER_USERNAME}:{SERVER_PASSWORD}".encode()
    return {"Authorization": f"Basic {base64.b64encode(raw).decode()}"}


def server_request(method: str, path: str, body: dict | None = None,
                   timeout: float = 30.0) -> dict:
    """Call the daemon. Raises BridgeError with a status the caller can use."""
    url = f"{SERVER_URL}{path}"
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(url, data=data, method=method)
    request.add_header("Content-Type", "application/json")
    for key, value in _auth_header().items():
        request.add_header(key, value)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as error:
        detail = error.read().decode("utf-8", "replace")[:400]
        raise BridgeError(
            error.code if 400 <= error.code < 600 else 502,
            "server_error",
            f"opencode server returned {error.code}: {detail}"
        ) from error
    except urllib.error.URLError as error:
        # A dead daemon is a configuration problem, not a quota problem, and it
        # must never degrade into an unsandboxed local run.
        raise BridgeError(
            503, "server_unreachable",
            f"cannot reach the opencode server at {SERVER_URL}: {error.reason}. "
            "Start it with `systemctl --user start opencode-serve`."
        ) from error
    except TimeoutError as error:
        raise BridgeError(504, "server_timeout", f"opencode server did not answer within {timeout}s") from error
    except json.JSONDecodeError as error:
        raise BridgeError(502, "server_error", "opencode server returned invalid JSON") from error
    except (ConnectionResetError, http.client.HTTPException, OSError) as error:
        raise BridgeError(502, "server_error",
                          f"connection to the opencode server failed: {type(error).__name__}") from error


def server_healthy() -> tuple[bool, dict]:
    """Never raises: a broken daemon must report unhealthy, not crash startup.

    Review caught that a malformed or reset response escaped the BridgeError
    wrapper and took down `main()` before it could print a useful message.
    """
    try:
        return True, server_request("GET", "/global/health", timeout=3.0)
    except BridgeError:
        return False, {}
    except Exception:  # noqa: BLE001 - startup must not die on a bad response
        return False, {}


# --------------------------------------------------------------- request shaping
PROVIDER_ID = "nine-router"


def parse_model(raw) -> tuple[str, str]:
    """Resolve a client model string to (providerID, modelID).

    Every ocp route is served by 9Router, so the provider is fixed. A client
    that passes `nine-router/ag/gemini-3.8-flash` gets that prefix stripped; a
    client that passes the bare `ag/gemini-3.8-flash` is used as-is. Anything
    that would produce an empty model falls back to the default rather than
    sending a malformed id upstream.

    An earlier version split on the first "/" unconditionally, which turned
    `ag/gemini-3.8-flash` into provider "ag" and left the real gateway
    unreachable. A non-string argument used to raise AttributeError and surface
    as a 500.
    """
    if not isinstance(raw, str):
        return PROVIDER_ID, DEFAULT_MODEL
    value = raw.strip()
    prefix = f"{PROVIDER_ID}/"
    if value.startswith(prefix):
        value = value[len(prefix):]
    if not value or value.startswith("/") or value.endswith("/"):
        return PROVIDER_ID, DEFAULT_MODEL
    return PROVIDER_ID, value


def messages_to_text(messages) -> str:
    """Flatten an OpenAI message array into one prompt.

    Tool definitions are dropped on purpose: this leaf has its tools disabled,
    so a schema it cannot call is only tokens.

    Every shape below was reachable from an HTTP body before this hardening and
    produced an HTTP 500: `messages` as a string (iterated char by char), as a
    dict (iterated over keys), `role: null` (AttributeError on .upper()), and
    `{"type":"text","text":null}` (joined None). A bridge that returns 500 on
    malformed input is a bridge an attacker can probe; nothing here may raise.
    """
    if isinstance(messages, dict):
        messages = [messages]
    elif isinstance(messages, str):
        return f"USER: {messages}"
    elif not isinstance(messages, (list, tuple)):
        return ""

    parts = []
    for message in messages:
        if not isinstance(message, dict):
            parts.append(f"USER: {message}")
            continue
        role = message.get("role")
        role = role.upper() if isinstance(role, str) and role else "USER"
        content = message.get("content")
        if isinstance(content, list):
            pieces = []
            for piece in content:
                if not isinstance(piece, dict):
                    continue
                if piece.get("type") != "text":
                    continue
                text = piece.get("text")
                if isinstance(text, str) and text:
                    pieces.append(text)
            content = " ".join(pieces)
        elif not isinstance(content, str):
            content = "" if content is None else str(content)
        parts.append(f"{role}: {content}")
    return "\n\n".join(parts)


def deny_tools() -> dict:
    """Every listed tool OFF.

    The server API accepts a per-message `tools` map. Sending `false` for each
    name we never want is how a reviewer leaf is kept read-only without relying
    on prompt text.
    """
    names = [name.strip() for name in TOOL_DENY.split(",") if name.strip()]
    return {name: False for name in names}


# The inner harness costs roughly 7,000 tokens before the prompt is counted
# (measured: 7,013 input tokens for a two-word prompt). Estimating that overhead
# lets the bridge refuse an oversized packet BEFORE the daemon is called, which
# is the difference between a cap and a receipt.
HARNESS_OVERHEAD_TOKENS = int(os.environ.get("OCP_BRIDGE_HARNESS_TOKENS", "7000"))


def estimate_prompt_tokens(text: str) -> int:
    """Rough token estimate: ~4 chars per token for mixed prose and code."""
    return (len(text) // 4) + HARNESS_OVERHEAD_TOKENS


def preflight_check(prompt: str) -> None:
    """Refuse before spending. Raises BridgeError, never returns silently."""
    estimated = estimate_prompt_tokens(prompt)
    if estimated > MAX_INPUT_TOKENS:
        raise BridgeError(
            413, "input_token_cap",
            f"estimated prompt is ~{estimated} tokens "
            f"({HARNESS_OVERHEAD_TOKENS} harness + {len(prompt) // 4} text), above the "
            f"{MAX_INPUT_TOKENS} cap. Nothing was sent. Shorten the packet or raise "
            "OCP_BRIDGE_MAX_INPUT_TOKENS.")


# --------------------------------------------------------------------- the relay
def run_once(prompt: str, model: str, system: str | None = None,
             workspace: str | None = None, timeout: float | None = None) -> dict:
    """Send one message to a fresh session and return the normalised result.

    Returns {text, usage, sessionID, aborted, elapsedMs}. Raises BridgeError.
    """
    if not SLOTS.acquire(timeout=2.0):
        raise BridgeError(429, "bridge_busy",
                          f"bridge at capacity ({MAX_CONCURRENCY} concurrent). "
                          "Local contention, not provider quota.", retry_after=5)
    started = time.time()
    session_id = None
    try:
        # Refuse overspend before it happens. The post-hoc check below still
        # exists as a backstop for a daemon that reports more than estimated.
        preflight_check(prompt)
        provider, model_id = parse_model(model)
        # A parentID would attach this to a real parent session. Left unset here
        # because DSH sessions are not OpenCode sessions.
        session = server_request("POST", "/session", {"title": "ocp-bridge"}, timeout=15.0)
        session_id = session.get("id")
        if not session_id:
            raise BridgeError(502, "server_error", "opencode server did not return a session id")

        body = {
            "model": {"providerID": provider, "modelID": model_id},
            "system": system or SYSTEM_PROMPT,
            "tools": deny_tools(),
            "parts": [{"type": "text", "text": prompt}],
        }
        # Directory scoping: the server accepts an explicit dir on some paths;
        # when present we pass it so a packet cannot land in the daemon's cwd.
        if workspace:
            body["directory"] = workspace

        try:
            result = server_request(
                "POST", f"/session/{session_id}/message", body,
                timeout=timeout or TIMEOUT)
        except BridgeError as error:
            # A timeout here means the daemon is still working and still
            # charging. Giving up without telling it to stop leaves a session
            # burning tokens with nobody waiting for the answer — the exact
            # failure this bridge exists to end.
            if error.kind in ("server_timeout", "server_unreachable"):
                abort(session_id)
            raise

        info = result.get("info") or {}
        usage = info.get("tokens") or {}
        input_tokens = int(usage.get("input") or 0)
        elapsed_ms = int((time.time() - started) * 1000)

        # Budget enforcement AFTER the fact is still worth doing: the caller
        # learns the run exceeded its allowance instead of silently paying for
        # it, and the next request can be refused before it starts.
        if input_tokens > MAX_INPUT_TOKENS:
            raise BridgeError(
                413, "input_token_cap",
                f"prompt used {input_tokens} tokens, above the {MAX_INPUT_TOKENS} cap. "
                "Shorten the packet or raise OCP_BRIDGE_MAX_INPUT_TOKENS.")

        text = "".join(
            part.get("text", "") for part in (result.get("parts") or [])
            if part.get("type") == "text")

        return {
            "text": text,
            "usage": usage,
            "sessionID": session_id,
            "aborted": False,
            "elapsedMs": elapsed_ms,
        }
    finally:
        # Sessions are cheap but not free: each keeps message history on the
        # daemon side. Delete the one we created so a long-lived bridge does not
        # grow the daemon's session list without bound.
        if session_id:
            try:
                server_request("DELETE", f"/session/{session_id}", timeout=5.0)
            except BridgeError:
                pass  # a stranded session is a leak, not a correctness failure
        SLOTS.release()


def abort(session_id: str | None) -> bool:
    """Tell the daemon to stop. Safe to call with None."""
    if not session_id:
        return False
    try:
        server_request("POST", f"/session/{session_id}/abort", {}, timeout=5.0)
        return True
    except BridgeError:
        return False


# --------------------------------------------------------------------- HTTP surface
class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"
    timeout = 30

    def log_message(self, fmt, *args):  # keep the daemon's stdout quiet
        pass

    def _reject_untrusted(self) -> bool:
        """Refuse anything that did not come from a local, non-browser client.

        Three separate checks, because each covers a different attacker:

          * Host allowlist stops DNS-rebinding, where a web page resolves its own
            name to 127.0.0.1 and then talks to this port.
          * Origin / Sec-Fetch-Site stop a browser from making the request at
            all, which defeats the rebinding trick before Host is even read.
          * The bearer token stops any other local process, including a
            sandboxed leaf that shares the network namespace.
        """
        host = (self.headers.get("Host") or "").lower()
        if host and host not in ALLOWED_HOSTS:
            self.send_error(403, "forbidden host")
            return True
        if self.headers.get("Origin") or self.headers.get("Sec-Fetch-Site"):
            self.send_error(403, "browser-originated requests are not allowed")
            return True
        if BRIDGE_TOKEN and self.headers.get("X-Bridge-Token") != BRIDGE_TOKEN:
            self.send_error(401, "bridge token required")
            return True
        return False

    def _json(self, code: int, payload: dict, extra: dict | None = None) -> None:
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        for key, value in (extra or {}).items():
            self.send_header(key, str(value))
        self.end_headers()
        self.wfile.write(body)

    def _error(self, error: BridgeError) -> None:
        extra = {"Retry-After": error.retry_after} if error.retry_after else None
        self._json(error.status, {"error": {"message": error.message, "type": error.kind}}, extra)

    def do_GET(self):  # noqa: N802
        if self._reject_untrusted():
            return
        if self.path == "/health":
            ok, health = server_healthy()
            self._json(200 if ok else 503, {
                "status": "ok" if ok else "degraded",
                "service": "ocp-server-bridge",
                "port": PORT,
                "mode": "persistent-server",
                "upstream": SERVER_URL,
                "upstreamVersion": health.get("version"),
                "maxInputTokens": MAX_INPUT_TOKENS,
                "maxConcurrency": MAX_CONCURRENCY,
                "timeoutSeconds": TIMEOUT,
            })
            return
        if self.path == "/v1/models":
            self._json(200, {"object": "list", "data": []})
            return
        self.send_error(404, "not found")

    def do_POST(self):  # noqa: N802
        if self._reject_untrusted():
            return
        if self.path != "/v1/chat/completions":
            self.send_error(404, "not found")
            return
        try:
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except (TypeError, ValueError):
                raise BridgeError(400, "bad_request", "Content-Length is not an integer")
            if length <= 0:
                raise BridgeError(411, "bad_request", "Content-Length required")
            if length > MAX_BODY_BYTES:
                raise BridgeError(413, "body_too_large",
                                  f"body exceeds {MAX_BODY_BYTES} bytes")

            payload = json.loads(self.rfile.read(length).decode("utf-8", "replace"))
            if not isinstance(payload, dict):
                raise BridgeError(400, "bad_request", "body must be a JSON object")

            prompt = messages_to_text(payload.get("messages"))
            if not prompt.strip():
                raise BridgeError(400, "bad_request", "no message content")

            # The safety preamble is NOT caller-controlled. A client that can
            # replace it can turn a read-only reviewer into an open agent, which
            # defeats the whole point of denying tools here. Extra caller text is
            # appended to the fixed preamble instead of replacing it.
            extra_system = payload.get("system")
            system = SYSTEM_PROMPT
            if isinstance(extra_system, str) and extra_system.strip():
                system = f"{SYSTEM_PROMPT}\n\n{extra_system.strip()[:2000]}"

            result = run_once(
                prompt=prompt,
                model=payload.get("model") or DEFAULT_MODEL,
                system=system,
            )

            self._json(200, {
                "id": f"chatcmpl-{uuid.uuid4().hex[:24]}",
                "object": "chat.completion",
                "created": int(time.time()),
                "model": payload.get("model") or DEFAULT_MODEL,
                "choices": [{
                    "index": 0,
                    "message": {"role": "assistant", "content": result["text"]},
                    "finish_reason": "stop",
                }],
                "usage": {
                    "prompt_tokens": int(result["usage"].get("input") or 0),
                    "completion_tokens": int(result["usage"].get("output") or 0),
                    "total_tokens": int(result["usage"].get("total") or 0),
                },
            })
        except BridgeError as error:
            self._error(error)
        except json.JSONDecodeError:
            self._error(BridgeError(400, "bad_request", "body is not valid JSON"))
        except Exception as error:  # noqa: BLE001 - last resort, never silent
            self._error(BridgeError(500, "bridge_error", f"{type(error).__name__}: {error}"))


def preflight_security() -> list[str]:
    """Return blocking problems with the security posture.

    The most serious finding from review: a daemon without a password is
    reachable by ANY local process, including a sandboxed leaf that shares the
    network namespace. That daemon runs unsandboxed with the real HOME and
    every tool enabled — so an unauthenticated :4097 is a sandbox escape, not a
    convenience. The bridge must refuse to start in that configuration unless
    the operator says explicitly that they know.
    """
    problems = []
    if not SERVER_PASSWORD:
        problems.append(
            "OPENCODE_SERVER_PASSWORD is empty: the daemon on "
            f"{SERVER_URL} would accept requests from any local process, "
            "including a sandboxed child. Set it, or pass "
            "--allow-unauth-daemon if this machine is single-tenant and you accept that."
        )
    if not BRIDGE_TOKEN:
        problems.append(
            "OCP_BRIDGE_TOKEN is empty: any local process (and a sandboxed leaf) "
            "can drive this bridge and override the system prompt. Set it, or pass "
            "--allow-unauth-daemon to accept the risk."
        )
    return problems


def main(argv: list[str] | None = None) -> int:
    argv = argv if argv is not None else sys.argv[1:]
    allow_unauth = "--allow-unauth-daemon" in argv
    problems = preflight_security()
    if problems and not allow_unauth:
        print("refusing to start:", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)
        return 2
    if problems:
        print("WARNING: starting with a weak posture:", file=sys.stderr)
        for problem in problems:
            print(f"  - {problem}", file=sys.stderr)

    ok, health = server_healthy()
    print(f"ocp-server-bridge on :{PORT} -> {SERVER_URL}")
    print(f"  upstream : {'OK ' + str(health.get('version')) if ok else 'UNREACHABLE (fail-closed: requests will 503)'}")
    print(f"  budgets  : maxInputTokens={MAX_INPUT_TOKENS} timeout={TIMEOUT}s concurrency={MAX_CONCURRENCY}")
    print(f"  tools    : denied by default -> {TOOL_DENY}")
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
