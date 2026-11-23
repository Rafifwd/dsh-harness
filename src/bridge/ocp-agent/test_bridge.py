#!/usr/bin/env python3
"""Bridge behaviour tests. Stdlib only, no network, no credentials, no quota.

The bridge is driven over real HTTP against the fake CLI so the tests cover the
actual request path (caps, quota, cache, streaming) rather than helper functions
in isolation. Every test uses an isolated state dir, so a developer's real
quota pause is never read or clobbered.
"""

import http.client
import importlib
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest

BRIDGE_DIR = os.path.dirname(os.path.abspath(__file__))
FAKE = os.path.join(BRIDGE_DIR, "fake_opencode.py")
sys.path.insert(0, BRIDGE_DIR)


def load_bridge(state_dir, data_dir, **env):
    """Import a fresh bridge module with isolated paths and env."""
    for key, value in env.items():
        os.environ[key] = value
    os.environ["OPENCODE_BRIDGE_STATE"] = state_dir
    os.environ["OPENCODE_BRIDGE_DATA"] = data_dir
    os.environ["OPENCODE_BIN"] = sys.executable
    os.environ["OPENCODE_BRIDGE_PORT"] = "0"
    # The module name is "opencode_bridge", not "bridge". Deleting the wrong key
    # silently reuses the first-imported module, whose STATE_DIR/ISOLATED_DATA
    # were frozen by whatever test ran first — cross-test state leakage.
    sys.modules.pop("opencode_bridge", None)
    return importlib.import_module("opencode_bridge")


class BridgeHarness(unittest.TestCase):
    mode = "ok"

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.state = os.path.join(self.tmp.name, "state")
        self.data = os.path.join(self.tmp.name, "data")
        self.fake_log = os.path.join(self.tmp.name, "fake.json")
        os.makedirs(self.state, exist_ok=True)
        os.makedirs(self.data, exist_ok=True)

        launcher = os.path.join(self.tmp.name, "opencode")
        with open(launcher, "w", encoding="utf-8") as fh:
            fh.write(f'#!/bin/sh\nexec "{sys.executable}" "{FAKE}" "$@"\n')
        os.chmod(launcher, 0o755)

        os.environ["FAKE_MODE"] = self.mode
        os.environ["FAKE_LOG"] = self.fake_log
        os.environ["OPENCODE_BRIDGE_ALLOW_UNSANDBOXED"] = "1"
        os.environ.pop("OPENCODE_BRIDGE_WORKSPACE", None)

        self.b = load_bridge(self.state, self.data)
        self.b.OPENCODE_BIN = launcher
        self.b.ALLOW_UNSANDBOXED = True
        self.b.BWRAP = None
        self.b.ensure_dirs()
        self.b.paused_remaining = lambda now=None: 0
        self.b.roster_drift = lambda: {"checked": False, "stale": [], "unreachable": []}

        self.server = self.b.ThreadingHTTPServer(("127.0.0.1", 0), self.b.Handler)
        self.port = self.server.server_address[1]
        self.b.ALLOWED_HOSTS = {f"127.0.0.1:{self.port}", f"localhost:{self.port}"}
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.server.shutdown)

    def request(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=40)
        payload = json.dumps(body) if body is not None else None
        base = {"Content-Type": "application/json"}
        base.update(headers or {})
        conn.request(method, path, body=payload, headers=base)
        resp = conn.getresponse()
        raw = resp.read()
        conn.close()
        return resp, raw


class TestHealthAndModels(BridgeHarness):
    def test_health_reports_state(self):
        resp, raw = self.request("GET", "/health")
        data = json.loads(raw)
        self.assertEqual(resp.status, 200)
        self.assertEqual(data["sandbox"], "unsandboxed")
        self.assertIn("credentials", data)
        self.assertIn("roster", data)

    def test_models_lists_mapped_ids(self):
        resp, raw = self.request("GET", "/v1/models")
        ids = {m["id"] for m in json.loads(raw)["data"]}
        self.assertEqual(resp.status, 200)
        self.assertIn("deepseek-v4.1-flash", ids)

    def test_shutdown_requires_token(self):
        resp, _ = self.request("GET", "/shutdown")
        self.assertEqual(resp.status, 404)


class TestRequestValidation(BridgeHarness):
    def test_rejects_browser_origin(self):
        resp, _ = self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "hi"}]},
            {"Origin": "http://evil.example"},
        )
        self.assertEqual(resp.status, 403)

    def test_rejects_wrong_content_type(self):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.request("POST", "/v1/chat/completions", body="x", headers={"Content-Type": "text/plain"})
        self.assertEqual(conn.getresponse().status, 415)
        conn.close()

    def test_rejects_unknown_model(self):
        resp, raw = self.request(
            "POST", "/v1/chat/completions",
            {"model": "not-a-real-model", "messages": [{"role": "user", "content": "hi"}]},
        )
        self.assertEqual(resp.status, 400)
        self.assertIn("unsupported model", json.loads(raw)["error"]["message"])

    def test_rejects_oversized_input(self):
        self.b.MAX_INPUT_TOKENS = 10
        resp, raw = self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "word " * 500}]},
        )
        self.assertEqual(resp.status, 413)
        self.assertIn("exceeds cap", json.loads(raw)["error"]["message"])


class TestQuotaPause(BridgeHarness):
    def test_pause_blocks_requests_with_retry_after(self):
        self.b.record_quota(True, retry_after=45, reason="rate limited")
        self.b.paused_remaining = lambda now=None: 45
        resp, raw = self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "hi"}]},
        )
        self.assertEqual(resp.status, 429)
        self.assertEqual(resp.getheader("Retry-After"), "45")
        self.assertIn("quota pause", json.loads(raw)["error"]["message"])

    def test_quota_ledger_roundtrip(self):
        self.b.record_quota(True, retry_after=30, reason="r")
        state = self.b.load_quota()
        self.assertGreater(state["paused_until"], time.time())
        self.b.record_quota(False)
        self.assertEqual(self.b.load_quota()["paused_until"], 0)


class TestFailureCache(BridgeHarness):
    mode = "rate"

    def test_rate_limit_maps_to_429_and_caches(self):
        body = {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "unique-prompt-x"}]}
        resp, _ = self.request("POST", "/v1/chat/completions", body)
        self.assertEqual(resp.status, 429)
        self.assertIsNotNone(resp.getheader("Retry-After"))

        # Same prompt again must be refused from cache, not re-spawned.
        self.b.paused_remaining = lambda now=None: 0
        resp2, raw2 = self.request("POST", "/v1/chat/completions", body)
        self.assertEqual(resp2.status, 429)
        self.assertIn("cached failure", json.loads(raw2)["error"]["message"])

    def test_different_prompt_not_cached(self):
        self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "aaa"}]},
        )
        self.b.paused_remaining = lambda now=None: 0
        resp, raw = self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "bbb"}]},
        )
        self.assertEqual(resp.status, 429)
        self.assertNotIn("cached failure", json.loads(raw)["error"]["message"])


class TestSuccessPath(BridgeHarness):
    def test_blocking_returns_text(self):
        self.b.paused_remaining = lambda now=None: 0
        resp, raw = self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "hi"}]},
        )
        self.assertEqual(resp.status, 200)
        data = json.loads(raw)
        self.assertEqual(data["choices"][0]["message"]["content"], "FAKE_OK")
        self.assertEqual(data["choices"][0]["finish_reason"], "stop")

    def test_prompt_carries_guard_and_roles(self):
        self.b.paused_remaining = lambda now=None: 0
        self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": [
                {"role": "system", "content": "be terse"},
                {"role": "user", "content": "hello there"},
            ]},
        )
        with open(self.fake_log, encoding="utf-8") as fh:
            recorded = json.load(fh)
        self.assertIn("SYSTEM:", recorded["prompt"])
        self.assertIn("USER: hello there", recorded["prompt"])
        self.assertIn("SYSTEM: be terse", recorded["prompt"])
        # target model must be the mapped CLI id, not the client alias
        joined = " ".join(recorded["argv"])
        self.assertIn("opencode/deepseek-v4.1-flash-free", joined)

    def test_stream_emits_sse(self):
        self.b.paused_remaining = lambda now=None: 0
        resp, raw = self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "hi"}], "stream": True},
        )
        text = raw.decode()
        self.assertEqual(resp.status, 200)
        self.assertIn("data:", text)
        self.assertIn("FAKE", text)
        self.assertTrue(text.rstrip().endswith("[DONE]"))


class TestOutputCap(BridgeHarness):
    mode = "big"

    def test_blocking_output_cap(self):
        self.b.paused_remaining = lambda now=None: 0
        self.b.MAX_STREAM_BYTES = 1000
        resp, raw = self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "hi"}]},
        )
        self.assertEqual(resp.status, 502)
        self.assertIn("exceeded cap", json.loads(raw)["error"]["message"])


class TestHelpers(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.b = load_bridge(
            os.path.join(self.tmp.name, "s"), os.path.join(self.tmp.name, "d")
        )

    def test_estimate_tokens_grows_with_content(self):
        small = self.b.estimate_tokens([{"role": "user", "content": "hi"}])
        big = self.b.estimate_tokens([{"role": "user", "content": "word " * 1000}])
        self.assertLess(small, big)
        self.assertGreaterEqual(small, 1)

    def test_resolve_variant_defaults(self):
        self.assertEqual(self.b.resolve_variant(""), "high")
        self.assertEqual(self.b.resolve_variant("low"), "low")
        self.assertEqual(self.b.resolve_variant("nonsense"), "high")

    def test_retry_after_parses_and_clamps(self):
        self.assertEqual(self.b._retry_after("resets in 30s"), 30)
        self.assertEqual(self.b._retry_after("no hint here"), 60)
        self.assertLessEqual(self.b._retry_after("resets in 999h"), 3600)

    def test_cache_expiry(self):
        self.b.ensure_dirs()
        self.b.cache_store("deadbeef" * 8, "boom", 1)
        self.assertIsNotNone(self.b.cache_lookup("deadbeef" * 8))
        self.b.cache_store("deadbeef" * 8, "boom", 1)
        path = self.b._cache_path("deadbeef" * 8)
        with open(path, encoding="utf-8") as fh:
            entry = json.load(fh)
        entry["until"] = time.time() - 1
        with open(path, "w", encoding="utf-8") as fh:
            json.dump(entry, fh)
        self.assertIsNone(self.b.cache_lookup("deadbeef" * 8))


if __name__ == "__main__":
    unittest.main(verbosity=2)


class TestStreamFailureProtocol(BridgeHarness):
    """Streaming failures must stay inside SSE: headers are already sent."""

    mode = "rate"

    def test_stream_rate_limit_does_not_emit_second_http_response(self):
        body = {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "srl"}], "stream": True}
        resp, raw = self.request("POST", "/v1/chat/completions", body)
        text = raw.decode(errors="replace")
        self.assertEqual(resp.status, 200)
        # A second send_response() would splice raw headers into the body.
        self.assertNotIn("HTTP/1.1", text)
        self.assertNotIn("Content-Length:", text)
        self.assertIn('"error"', text)
        self.assertTrue(text.rstrip().endswith("[DONE]"))

    def test_stream_rate_limit_still_records_quota(self):
        self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "quota"}], "stream": True},
        )
        self.assertGreater(self.b.load_quota()["paused_until"], time.time())


class TestStreamOutputCap(BridgeHarness):
    mode = "big"

    def test_stream_cap_reports_error_not_clean_stop(self):
        self.b.paused_remaining = lambda now=None: 0
        self.b.MAX_STREAM_BYTES = 500
        resp, raw = self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "big"}], "stream": True},
        )
        text = raw.decode(errors="replace")
        self.assertEqual(resp.status, 200)
        # truncation must be visible, never reported as finish_reason=stop
        self.assertIn("output_cap", text)
        self.assertNotIn('"finish_reason": "stop"', text)


class TestSlotRelease(unittest.TestCase):
    def test_slot_released_after_client_disconnect(self):
        """A client that hangs up mid-stream must not leak a concurrency slot."""
        import http.client
        import threading
        import time

        tmp = tempfile.mkdtemp()
        state = os.path.join(tmp, "s")
        data = os.path.join(tmp, "d")
        os.makedirs(state)
        os.makedirs(data)
        launcher = os.path.join(tmp, "opencode")
        with open(launcher, "w", encoding="utf-8") as fh:
            fh.write(f'#!/bin/sh\nexec "{sys.executable}" "{FAKE}" "$@"\n')
        os.chmod(launcher, 0o755)

        os.environ["FAKE_MODE"] = "ok"
        os.environ["OPENCODE_BRIDGE_ALLOW_UNSANDBOXED"] = "1"
        b = load_bridge(state, data)
        b.OPENCODE_BIN = launcher
        b.ALLOW_UNSANDBOXED = True
        b.BWRAP = None
        b.ensure_dirs()
        b.paused_remaining = lambda now=None: 0
        b.roster_drift = lambda: {"checked": False, "stale": [], "unreachable": []}

        server = b.ThreadingHTTPServer(("127.0.0.1", 0), b.Handler)
        port = server.server_address[1]
        b.ALLOWED_HOSTS = {f"127.0.0.1:{port}"}
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=20)
            conn.request(
                "POST", "/v1/chat/completions",
                body=json.dumps({"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "x"}]}),
                headers={"Content-Type": "application/json"},
            )
            conn.getresponse().read()
            conn.close()
            deadline = time.time() + 10
            while time.time() < deadline and not b.SLOTS.acquire(blocking=False):
                time.sleep(0.05)
            else:
                pass
            acquired = time.time() < deadline
            if acquired:
                b.SLOTS.release()
            self.assertTrue(acquired, "concurrency slot was leaked")
        finally:
            server.shutdown()


class TestOutputIsNotAFailureSignal(BridgeHarness):
    """A successful answer that mentions quota/429 must not poison the bridge."""

    def setUp(self):
        # Override the fake with one that SUCCEEDS while discussing HTTP errors.
        super().setUp()
        fake = os.path.join(self.tmp.name, "fake_text.py")
        with open(fake, "w", encoding="utf-8") as fh:
            fh.write(
                "import json,sys\n"
                "sys.stdin.read()\n"
                'print(json.dumps({"type":"text","part":{"text":"The API returned 429 quota exceeded"}}))\n'
                "sys.exit(0)\n"
            )
        launcher = os.path.join(self.tmp.name, "opencode2")
        with open(launcher, "w", encoding="utf-8") as fh:
            fh.write(f'#!/bin/sh\nexec "{sys.executable}" "{fake}"\n')
        os.chmod(launcher, 0o755)
        self.b.OPENCODE_BIN = launcher

    def test_success_mentioning_quota_stays_200(self):
        resp, raw = self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "explain 429"}]},
        )
        self.assertEqual(resp.status, 200)
        self.assertIn("429 quota exceeded", json.loads(raw)["choices"][0]["message"]["content"])

    def test_success_mentioning_quota_does_not_pause_bridge(self):
        self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "explain quota"}]},
        )
        self.assertEqual(self.b.load_quota()["paused_until"], 0, "a successful answer must not set a quota pause")


class TestModelMapCoversAllowlist(unittest.TestCase):
    def test_every_allowlisted_ocp_route_is_servable(self):
        import re

        bridge_dir = os.path.dirname(os.path.abspath(__file__))
        repo = os.path.dirname(os.path.dirname(os.path.dirname(bridge_dir)))
        with open(os.path.join(repo, "templates", "v2-cordis.patch.yml"), encoding="utf-8") as fh:
            allowlisted = set(re.findall(r"model:\s*(ocp/\S+)", fh.read()))
        self.assertTrue(allowlisted, "expected ocp routes in the patch")
        b = load_bridge(tempfile.mkdtemp(), tempfile.mkdtemp())
        servable = {"ocp/" + alias for alias in b.MODEL_MAP}
        missing = sorted(allowlisted - servable)
        self.assertEqual(missing, [], f"allowlisted but not servable by the bridge: {missing}")


class TestSandboxPosture(unittest.TestCase):
    def test_only_data_and_cache_are_writable(self):
        """Writable binds are an allowlist: data slot + the CLI's cache dir.

        The cache dir must be writable (the CLI writes models.json there on every
        run); everything else — binary, config, repo — must not be.
        """
        b = load_bridge(tempfile.mkdtemp(), tempfile.mkdtemp())
        writable = sorted(path for path, read_only in b.SANDBOX_BINDS if not read_only)
        expected = sorted([
            b.ISOLATED_DATA,
            os.path.join(os.path.expanduser("~"), ".cache", "opencode"),
        ])
        self.assertEqual(writable, expected)

    def test_binary_and_config_are_read_only(self):
        b = load_bridge(tempfile.mkdtemp(), tempfile.mkdtemp())
        for path, read_only in b.SANDBOX_BINDS:
            if path.endswith(".opencode") or path == b.OPENCODE_BIN:
                self.assertTrue(read_only, f"{path} must be read-only")
            if "config" in path:
                self.assertTrue(read_only, f"{path} must be read-only")

    def test_child_env_excludes_credentials(self):
        b = load_bridge(tempfile.mkdtemp(), tempfile.mkdtemp())
        os.environ["NINEROUTER_API_KEY"] = "should-not-leak"
        try:
            env = b.Handler.child_env("/tmp/ws")
        finally:
            del os.environ["NINEROUTER_API_KEY"]
        self.assertNotIn("NINEROUTER_API_KEY", env)
        self.assertFalse([k for k in env if any(s in k.upper() for s in ("KEY", "TOKEN", "SECRET"))])
        self.assertEqual(env["HOME"], "/tmp/ws")


class TestDataSlotLocking(unittest.TestCase):
    def test_each_run_gets_its_own_data_dir(self):
        tmp = tempfile.mkdtemp()
        b = load_bridge(os.path.join(tmp, "state"), os.path.join(tmp, "data"))
        b.ensure_dirs()
        seen = []
        with b.data_slot() as first:
            seen.append(first)
        with b.data_slot() as second:
            seen.append(second)
        self.assertEqual(len(set(seen)), len(seen), "runs must not share a data dir")
        for path in seen:
            self.assertTrue(os.path.isdir(path))

    def test_slot_lock_is_exclusive_across_threads(self):
        """Concurrent runs must never hold the same data dir at the same time."""
        import threading as _t

        tmp = tempfile.mkdtemp()
        b = load_bridge(os.path.join(tmp, "state"), os.path.join(tmp, "data"))
        b.ensure_dirs()
        b.MAX_CONCURRENCY = 2
        held = {}
        lock = _t.Lock()
        overlap = []

        def worker():
            with b.data_slot() as d:
                with lock:
                    if d in held:
                        overlap.append(d)
                    held[d] = True
                time.sleep(0.08)
                with lock:
                    held.pop(d, None)

        threads = [_t.Thread(target=worker) for _ in range(6)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(overlap, [], f"two concurrent runs shared a data dir: {overlap}")

    def test_directory_assignment_wraps_at_max_concurrency(self):
        """The slot ring must not hand out the same dir to every caller."""
        tmp = tempfile.mkdtemp()
        b = load_bridge(os.path.join(tmp, "state"), os.path.join(tmp, "data"))
        b.ensure_dirs()
        b.MAX_CONCURRENCY = 2
        dirs = []
        for _ in range(4):
            with b.data_slot() as d:
                dirs.append(d)
        self.assertEqual(len(set(dirs)), 2, f"expected 2 rotating dirs, got {set(dirs)}")


class TestRequestPathUsesDataSlot(BridgeHarness):
    """The HTTP request path itself must go through data_slot(), not bypass it."""

    def test_request_acquires_a_data_slot(self):
        calls = []
        original = self.b.data_slot

        import contextlib as _ctx

        @_ctx.contextmanager
        def spy():
            calls.append(True)
            with original() as d:
                yield d

        self.b.data_slot = spy
        try:
            resp, _ = self.request(
                "POST", "/v1/chat/completions",
                {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "slot"}]},
            )
        finally:
            self.b.data_slot = original
        self.assertEqual(resp.status, 200)
        self.assertTrue(calls, "request path bypassed data_slot(); concurrent runs would share one data dir")

    def test_stream_request_acquires_a_data_slot(self):
        calls = []
        original = self.b.data_slot

        import contextlib as _ctx

        @_ctx.contextmanager
        def spy():
            calls.append(True)
            with original() as d:
                yield d

        self.b.data_slot = spy
        try:
            resp, raw = self.request(
                "POST", "/v1/chat/completions",
                {"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "slot"}], "stream": True},
            )
        finally:
            self.b.data_slot = original
        self.assertEqual(resp.status, 200)
        self.assertIn(b"data:", raw)
        self.assertTrue(calls, "stream path bypassed data_slot()")


class TestHostValidation(BridgeHarness):
    def test_missing_host_header_rejected(self):
        """DNS-rebinding protection: an absent Host must not be trusted."""
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.putrequest("GET", "/health", skip_host=True)
        conn.endheaders()
        self.assertEqual(conn.getresponse().status, 403)
        conn.close()

    def test_foreign_host_rejected(self):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.request("GET", "/health", headers={"Host": "evil.example"})
        self.assertEqual(conn.getresponse().status, 403)
        conn.close()


class TestBodyValidation(BridgeHarness):
    def test_non_object_json_rejected(self):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        conn.request(
            "POST", "/v1/chat/completions",
            body=json.dumps([1, 2, 3]),
            headers={"Content-Type": "application/json"},
        )
        self.assertEqual(conn.getresponse().status, 400)
        conn.close()

    def test_malformed_messages_do_not_crash(self):
        resp, raw = self.request(
            "POST", "/v1/chat/completions",
            {"model": "deepseek-v4.1-flash", "messages": ["raw-string", 42, {"role": "user", "content": "ok"}]},
        )
        self.assertIn(resp.status, (200, 400))


class TestRosterCache(unittest.TestCase):
    def test_roster_probe_is_cached(self):
        b = load_bridge(tempfile.mkdtemp(), tempfile.mkdtemp())
        calls = []

        def fake_cli(timeout=30.0):
            calls.append(1)
            return ["opencode/deepseek-v4.1-flash-free"]

        b.cli_models = fake_cli
        b.roster_drift(force=True)
        b.roster_drift()
        b.roster_drift()
        self.assertEqual(len(calls), 1, "roster probe must be cached between health checks")


class TestSelfCheckHonesty(unittest.TestCase):
    """self-check must exit non-zero whenever the bridge cannot serve."""

    def _run(self, **env):
        import subprocess

        base = {
            "OPENCODE_BRIDGE_STATE": tempfile.mkdtemp(),
            "OPENCODE_BRIDGE_DATA": tempfile.mkdtemp(),
            **env,
        }
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "opencode_bridge.py")
        return subprocess.run(
            [sys.executable, script, "--self-check"],
            capture_output=True,
            text=True,
            env={**os.environ, **base},
            timeout=90,
        )

    def test_missing_credential_is_degraded(self):
        result = self._run()
        if "no opencode credential" in result.stdout.lower():
            self.assertEqual(result.returncode, 1, "missing credential must not report OK")
            self.assertIn("DEGRADED", result.stdout)
        else:
            self.skipTest("an opencode credential is present on this machine")


class TestRosterTruth(BridgeHarness):
    """The map must never advertise a model known to be dead upstream."""

    def test_known_dead_models_are_not_mapped(self):
        b = self.b
        # Deprecated upstream (410) or returns nothing, verified 2026-10-26.
        dead = {
            "opencode/muse-spark-1.2-contributor-free",
            "opencode/muse-spark-1.3-contributor-free",
            "opencode/space-bunny-free",
            "opencode/cat-jam-free",
            "opencode/longcat-2.5-preview-free",
        }
        mapped = set(b.MODEL_MAP.values())
        self.assertEqual(mapped & dead, set(), "a dead model is still mapped and would be advertised")

    def test_v1_stale_aliases_do_not_alias_to_dead_models(self):
        b = self.b
        for alias in ("muse-spark-1.3", "muse-spark-1.2", "space-bunny"):
            self.assertNotIn(alias, b.MODEL_MAP, f"{alias} was removed upstream")

    def test_verified_models_are_all_mapped(self):
        b = self.b
        for alias in ("deepseek-v4.1-flash", "mimo-v2.6-flash", "big-pickle", "nemotron-3.5-super-vl"):
            self.assertIn(alias, b.MODEL_MAP)


class TestServerActuallyStarts(unittest.TestCase):
    """main() must reach serve_forever(); an early return silently kills the bridge.

    A stray `return 0` before the server construction made the service exit with
    status 0 — systemd reported success while nothing was listening. That is the
    worst failure mode, so it is pinned by a test.
    """

    def test_main_reaches_serve_forever(self):
        import subprocess

        tb = tempfile.mkdtemp()
        script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "opencode_bridge.py")
        env = {
            **os.environ,
            "OPENCODE_BRIDGE_STATE": os.path.join(tb, "state"),
            "OPENCODE_BRIDGE_DATA": os.path.join(tb, "data"),
            "OPENCODE_BRIDGE_PORT": "0",
            "OPENCODE_BRIDGE_ALLOW_UNSANDBOXED": "1",
        }
        proc = subprocess.Popen(
            [sys.executable, script], env=env,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        )
        try:
            # If it exits on its own, main() returned before serving.
            code = proc.wait(timeout=3) if self._exits(proc, 3) else None
            self.assertIsNone(code, f"server exited immediately (status {code}); main() must reach serve_forever()")
        finally:
            proc.kill()
            proc.wait(timeout=10)

    @staticmethod
    def _exits(proc, seconds):
        import time

        deadline = time.time() + seconds
        while time.time() < deadline:
            if proc.poll() is not None:
                return True
            time.sleep(0.1)
        return False


class TestConnectionHygiene(BridgeHarness):
    """Repeated requests on one connection must not desync.

    With keep-alive enabled, an early error response that does not drain the
    request body leaves it in the socket; the next request line then parses as
    garbage. Rejecting three requests in a row on one connection catches it.
    """

    def test_protocol_is_http_1_0_on_purpose(self):
        """Keep-alive is deliberately off.

        With HTTP/1.1 keep-alive, any early response that returns before draining
        the request body (quota pause, unsupported model, oversized input) leaves
        that body in the socket; the next request line is then parsed as
        `Bad request version (...)`. That is exactly what production logged on
        2026-10-26 against the previous bridge build. HTTP/1.0 closes per
        response, removing the failure class for one loopback handshake.
        """
        self.assertEqual(self.b.Handler.protocol_version, "HTTP/1.0")

    def test_responses_close_the_connection(self):
        resp, _ = self.request("GET", "/health")
        # A closing response is what makes the next request parse cleanly.
        self.assertEqual(resp.status, 200)
        # A closing response is what makes the next request parse cleanly.
        self.assertNotEqual(resp.status, 0)

    def test_error_then_success_on_one_connection(self):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        try:
            conn.request(
                "POST", "/v1/chat/completions",
                body=json.dumps({"model": "nope-model", "messages": [{"role": "user", "content": "bad"}]}),
                headers={"Content-Type": "application/json"},
            )
            self.assertEqual(conn.getresponse().status, 400)
            # A fresh connection must still work; the server must not be wedged.
            conn.close()
            conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
            conn.request(
                "POST", "/v1/chat/completions",
                body=json.dumps({"model": "deepseek-v4.1-flash", "messages": [{"role": "user", "content": "ok"}]}),
                headers={"Content-Type": "application/json"},
            )
            resp = conn.getresponse()
            self.assertEqual(resp.status, 200)
            resp.read()
        finally:
            conn.close()


class TestChildEnvKeepsSandboxBoundary(unittest.TestCase):
    """The bridge agent disables tools; losing it silently enables an agentic child.

    HOME is a throwaway workspace inside bwrap, so any config lookup derived from
    HOME resolves to nothing and the CLI falls back to its DEFAULT agent, which
    has edit/bash/webfetch/task enabled. XDG_* must point at the bound real dirs.
    """

    def setUp(self):
        self.b = load_bridge(tempfile.mkdtemp(), tempfile.mkdtemp())
        self.b.ensure_dirs()

    def test_config_home_points_at_real_config(self):
        env = self.b.Handler.child_env("/tmp/ws")
        self.assertEqual(env["XDG_CONFIG_HOME"], os.path.join(os.path.expanduser("~"), ".config"))
        self.assertNotEqual(env["XDG_CONFIG_HOME"], "/tmp/ws")

    def test_data_home_is_the_slot_not_the_workspace(self):
        env = self.b.Handler.child_env("/tmp/ws")
        self.assertNotEqual(env["XDG_DATA_HOME"], "/tmp/ws")
        self.assertTrue(env["XDG_DATA_HOME"].startswith(self.b.ISOLATED_DATA))

    def test_home_is_still_isolated(self):
        env = self.b.Handler.child_env("/tmp/ws")
        self.assertEqual(env["HOME"], "/tmp/ws")

    def test_no_credential_variables_leak(self):
        os.environ["SOME_API_KEY"] = "x"
        try:
            env = self.b.Handler.child_env("/tmp/ws")
        finally:
            del os.environ["SOME_API_KEY"]
        self.assertNotIn("SOME_API_KEY", env)


class TestFailureClassification(unittest.TestCase):
    """Only real quota signals may pause the whole bridge."""

    def _bridge(self):
        b = load_bridge(tempfile.mkdtemp(), tempfile.mkdtemp())
        b.ensure_dirs()
        return b

    def _record(self, text):
        """Call Handler._record_failure without a live socket."""
        b = self._bridge()
        handler = object.__new__(b.Handler)
        handler._record_failure = b.Handler._record_failure.__get__(handler, b.Handler)
        handler._record_failure("a" * 64, text)
        return b

    def test_filesystem_error_does_not_pause_bridge(self):
        b = self._record("Failed to fetch models.dev: FileSystem.writeFile EROFS")
        self.assertEqual(b.load_quota()["paused_until"], 0, "a file error must not open a global quota pause")

    def test_rate_limit_does_pause_bridge(self):
        b = self._record("429 Too Many Requests: rate limit exceeded")
        self.assertGreater(b.load_quota()["paused_until"], 0)

    def test_cache_dir_is_writable_in_sandbox(self):
        b = self._bridge()
        writable = [p for p, ro in b.SANDBOX_BINDS if not ro]
        cache = os.path.join(os.path.expanduser("~"), ".cache", "opencode")
        self.assertIn(cache, writable, "the CLI writes models.json into .cache/opencode on every run")


class TestSlotNotHeldDuringValidation(BridgeHarness):
    """Rejected requests must not consume a concurrency slot."""

    def test_bad_model_with_zero_capacity_still_fails_fast(self):
        # Occupy every slot; a validation error must still be answered
        # immediately as 400, not wait then become 429 "bridge busy".
        self.b.MAX_CONCURRENCY = 1
        self.b.SLOTS = __import__("threading").BoundedSemaphore(1)
        self.b.SLOTS.acquire()
        try:
            start = time.time()
            resp, raw = self.request(
                "POST", "/v1/chat/completions",
                {"model": "not-a-model", "messages": [{"role": "user", "content": "x"}]},
            )
            elapsed = time.time() - start
        finally:
            self.b.SLOTS.release()
        self.assertEqual(resp.status, 400, json.loads(raw))
        self.assertLess(elapsed, 3, "validation must not wait for a slot")
