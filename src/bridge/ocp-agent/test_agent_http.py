#!/usr/bin/env python3
"""HTTP-level tests for the agent bridge — the path that actually carries traffic.

`test_agent_bridge.py` tests helpers and greps source; it never starts a server.
Every bug that reached production on this bridge (silent success, slot-before-
validation, missing per-packet lock) is invisible to that style of test.
"""
import http.client
import importlib.util
import json
import os
import sys
import tempfile
import threading
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
FAKE = os.path.join(HERE, "fake_agent_cli.py")


def load():
    spec = importlib.util.spec_from_file_location(
        "agent_bridge_http", os.path.join(HERE, "opencode_agent_bridge.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class BridgeHarness(unittest.TestCase):
    mode = "ok"

    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.ws = os.path.join(self.tmp, "ws")
        os.makedirs(self.ws)
        self.log = os.path.join(self.tmp, "fake.json")

        launcher = os.path.join(self.tmp, "opencode")
        with open(launcher, "w", encoding="utf-8") as fh:
            # "$@" is essential: the bridge passes model/variant/flags/prompt as
            # argv, and dropping them makes the fake read the wrong prompt.
            fh.write(f'#!/bin/sh\nexec "{sys.executable}" "{FAKE}" "$@"\n')
        os.chmod(launcher, 0o755)

        os.environ["FAKE_AGENT_MODE"] = self.mode
        os.environ["FAKE_AGENT_LOG"] = self.log

        self.b = load()
        self.b.OPENCODE_BIN = launcher
        self.b.BWRAP = None
        self.b.ALLOW_UNSANDBOXED = True
        self.b.WORKSPACE_ROOT = self.tmp
        self.b.DEFAULT_WORKSPACE = self.ws
        self.b.SLOTS = threading.BoundedSemaphore(2)
        self.b.MAX_CONCURRENCY = 2
        self.b.TIMEOUT = 8
        self.b.MAX_OUTPUT_BYTES = 64 * 1024

        self.server = self.b.ThreadingHTTPServer(("127.0.0.1", 0), self.b.Handler)
        self.port = self.server.server_address[1]
        self.b.ALLOWED_HOSTS = {f"127.0.0.1:{self.port}"}
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.shutdown)

    def post(self, body, timeout=30):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=timeout)
        conn.request("POST", "/v1/chat/completions",
                     body=json.dumps(body),
                     headers={"Content-Type": "application/json"})
        resp = conn.getresponse()
        raw = resp.read()
        conn.close()
        try:
            parsed = json.loads(raw.replace(b"data: [DONE]", b"").strip())
        except ValueError:
            parsed = None
        return resp, raw, parsed

    def ask(self, content="do the task", model="big-pickle", **extra):
        body = {"model": model, "workspace": "ws",
                "messages": [{"role": "user", "content": content}]}
        body.update(extra)
        return self.post(body)

    def sse(self, content="do the task", **extra):
        """POST a streaming request; return (resp, raw bytes, parsed events, saw_done)."""
        body = {"model": "big-pickle", "workspace": "ws", "stream": True,
                "messages": [{"role": "user", "content": content}]}
        body.update(extra)
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        conn.request("POST", "/v1/chat/completions", body=json.dumps(body),
                     headers={"Content-Type": "application/json"})
        resp = conn.getresponse()
        raw = resp.read()
        conn.close()
        events, done = [], False
        for line in raw.decode("utf-8", "replace").split("\n"):
            if not line.startswith("data: "):
                continue
            payload = line[len("data: "):]
            if payload == "[DONE]":
                done = True
                continue
            events.append(json.loads(payload))
        return resp, raw, events, done


class TestSilentSuccessIsImpossible(BridgeHarness):
    """P0-1: a failed run must never come back as finish_reason=stop."""

    def test_narrate_then_fail_is_an_error(self):
        self.b.__dict__  # noqa: B018 - keep reference explicit
        os.environ["FAKE_AGENT_MODE"] = "fail"
        resp, raw, data = self.ask()
        self.assertNotEqual(resp.status, 200,
                            "a run that exited 1 must not return 200")
        self.assertIn("error", data or {})
        self.assertNotEqual((data or {}).get("choices"), [{"index": 0, "message": {}, "finish_reason": "stop"}])

    def test_narrate_then_rate_limit_is_429(self):
        os.environ["FAKE_AGENT_MODE"] = "rate"
        resp, raw, data = self.ask()
        self.assertEqual(resp.status, 429)
        self.assertEqual((data or {}).get("error", {}).get("type"), "rate_limit_error")
        self.assertIsNotNone(resp.getheader("Retry-After"))

    def test_partial_text_is_not_returned_as_success(self):
        os.environ["FAKE_AGENT_MODE"] = "fail"
        resp, raw, data = self.ask()
        if resp.status == 200:
            self.fail(f"200 with body: {raw[:200]!r}")
        # if the implementation chooses to include partial text, it must be inside
        # an error payload, never as a normal completion
        self.assertNotIn("I will inspect the files first.",
                         json.dumps((data or {}).get("choices", [])))

    def test_exit_zero_with_stream_error_is_a_failure(self):
        """opencode reports some failures in-band and still exits 0."""
        os.environ["FAKE_AGENT_MODE"] = "streamerror"
        resp, raw, data = self.ask()
        self.assertNotEqual(resp.status, 200, "an in-band error event is not success")
        self.assertIn("deprecated", json.dumps(data or {}).lower())

    def test_failure_with_no_text_still_errors(self):
        os.environ["FAKE_AGENT_MODE"] = "notext"
        resp, raw, data = self.ask()
        self.assertIn(resp.status, (502, 500, 429))


class TestSuccessPath(BridgeHarness):
    def test_clean_run_returns_text_and_tools(self):
        resp, raw, data = self.ask()
        self.assertEqual(resp.status, 200)
        choice = data["choices"][0]
        self.assertEqual(choice["finish_reason"], "stop")
        self.assertIn("3/3 passed", choice["message"]["content"])
        self.assertEqual(sorted(data["x_agent"]["tools"]), ["edit", "read"])
        self.assertEqual(data["usage"]["prompt_tokens"], 100)

    def test_prompt_reaches_the_cli(self):
        self.ask(content="fix the parser")
        with open(self.log, encoding="utf-8") as fh:
            recorded = json.load(fh)
        self.assertIn("fix the parser", recorded["prompt"])
        self.assertIn("--auto", recorded["argv"])


class TestOutputCap(BridgeHarness):
    """P1-4: MAX_OUTPUT_BYTES was dead code."""

    def test_oversized_output_is_rejected(self):
        os.environ["FAKE_AGENT_MODE"] = "huge"
        self.b.MAX_OUTPUT_BYTES = 4096
        resp, raw, data = self.ask()
        self.assertNotEqual(resp.status, 200, "unbounded output must not pass as success")
        self.assertIn("cap", json.dumps(data or {}).lower())


class TestOutputCapKillsEarly(BridgeHarness):
    """A runaway stream must be killed at the cap, not buffered then rejected."""

    def test_endless_output_is_killed_quickly(self):
        os.environ["FAKE_AGENT_MODE"] = "endless"
        self.b.MAX_OUTPUT_BYTES = 100_000
        self.b.TIMEOUT = 30
        start = time.time()
        resp, raw, data = self.ask()
        elapsed = time.time() - start
        self.assertEqual(resp.status, 502)
        self.assertIn("cap", json.dumps(data or {}).lower())
        self.assertLess(elapsed, 15, "the cap must stop the process, not merely reject the result")


class TestPromptTooLarge(BridgeHarness):
    """The prompt rides in argv; over MAX_ARG_STRLEN it crashed with E2BIG -> 500."""

    def test_oversized_prompt_is_rejected_clearly(self):
        huge = "x" * 200_000
        resp, raw, data = self.ask(content=huge)
        self.assertEqual(resp.status, 400)
        self.assertEqual((data or {}).get("error", {}).get("type"), "prompt_too_large")
        self.assertIn("argv", json.dumps(data or {}).lower())


class TestValidationBeforeSlot(BridgeHarness):
    """P1-2: a rejected request must not consume a concurrency slot."""

    def test_bad_model_with_zero_capacity_still_fails_fast(self):
        self.b.SLOTS = threading.BoundedSemaphore(1)
        self.b.SLOTS.acquire()
        try:
            start = time.time()
            resp, raw, data = self.ask(model="not-a-model")
            elapsed = time.time() - start
        finally:
            self.b.SLOTS.release()
        self.assertEqual(resp.status, 400)
        self.assertLess(elapsed, 3, "validation must not wait behind running work")


class TestPerPacketLock(BridgeHarness):
    """P1-1: two leaves in one packet must not write the same files at once."""

    def test_same_workspace_is_serialised(self):
        self.b.MAX_CONCURRENCY = 4
        self.b.SLOTS = threading.BoundedSemaphore(4)
        os.environ["FAKE_AGENT_MODE"] = "slow"
        self.b.TIMEOUT = 4
        threads = [threading.Thread(target=self.ask, kwargs={"content": "t"}) for _ in range(3)]
        for t in threads:
            t.start()
        time.sleep(1.5)  # let them contend
        for t in threads:
            t.join(timeout=40)
        self.assertEqual(self.b.lock_overlaps_for_tests(), 0,
                         "two runs held the same packet concurrently")

    def test_packet_busy_instead_of_starving(self):
        """A caller waiting on a busy packet fails fast, it does not pin a slot.

        503 (not 429): this is local contention, and a caller that mistakes it
        for a quota wall switches routes for no reason. See
        TestContentionIsNotQuota for the classification contract.
        """
        self.b.PACKET_LOCK_TIMEOUT = 0.5
        os.environ["FAKE_AGENT_MODE"] = "slow"
        self.b.TIMEOUT = 5
        self.b.MAX_CONCURRENCY = 4
        self.b.SLOTS = threading.BoundedSemaphore(4)
        first = threading.Thread(target=self.ask, kwargs={"content": "hold"})
        first.start()
        time.sleep(0.6)
        start = time.time()
        resp, raw, data = self.ask(content="second")
        elapsed = time.time() - start
        first.join(timeout=30)
        self.assertEqual(resp.status, 503)
        self.assertEqual((data or {}).get("error", {}).get("type"), "packet_busy")
        self.assertLess(elapsed, 4, "must fail fast, not wait out the run timeout")

    def test_different_workspaces_run_in_parallel(self):
        self.b.MAX_CONCURRENCY = 4
        self.b.SLOTS = threading.BoundedSemaphore(4)
        for name in ("a", "b", "c"):
            os.makedirs(os.path.join(self.tmp, name), exist_ok=True)
        os.environ["FAKE_AGENT_MODE"] = "slow"
        self.b.TIMEOUT = 3
        start = time.time()
        threads = []

        def one(ws):
            self.post({"model": "big-pickle", "workspace": ws,
                       "messages": [{"role": "user", "content": "x"}]}, timeout=30)

        for name in ("a", "b", "c"):
            t = threading.Thread(target=one, args=(name,))
            threads.append(t)
            t.start()
        for t in threads:
            t.join(timeout=40)
        elapsed = time.time() - start
        self.assertLess(elapsed, 9, "distinct packets must not block each other")


if __name__ == "__main__":
    unittest.main(verbosity=2)


class TestBridgeToken(BridgeHarness):
    """The sandbox shares the netns, so a leaf can call this port itself.

    TOKEN was defined and never read; when configured it must gate every request.
    """

    def test_token_required_when_configured(self):
        self.b.TOKEN = "secret-token"
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=20)
        conn.request("POST", "/v1/chat/completions",
                     body=json.dumps({"model": "big-pickle", "messages": [{"role": "user", "content": "x"}]}),
                     headers={"Content-Type": "application/json"})
        self.assertEqual(conn.getresponse().status, 401)
        conn.close()

    def test_token_accepted_when_supplied(self):
        self.b.TOKEN = "secret-token"
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=30)
        conn.request("POST", "/v1/chat/completions",
                     body=json.dumps({"model": "big-pickle", "workspace": "ws",
                                      "messages": [{"role": "user", "content": "x"}]}),
                     headers={"Content-Type": "application/json", "X-Bridge-Token": "secret-token"})
        self.assertEqual(conn.getresponse().status, 200)
        conn.close()


class TestContentionIsNotQuota(BridgeHarness):
    """A busy packet is NOT a quota wall, and saying so cost a debugging detour.

    The caller acts very differently on each: quota => switch to a paid route;
    contention => wait ten seconds. Both used to answer 429, which is why a user
    reset their IP for nothing and three diagnoses went the wrong way.
    """

    def test_packet_busy_is_503_not_429(self):
        self.b.PACKET_LOCK_TIMEOUT = 0.4
        os.environ["FAKE_AGENT_MODE"] = "slow"
        self.b.TIMEOUT = 5
        self.b.MAX_CONCURRENCY = 4
        self.b.SLOTS = threading.BoundedSemaphore(4)

        first = threading.Thread(target=self.ask, kwargs={"content": "hold"})
        first.start()
        time.sleep(0.6)
        resp, raw, data = self.ask(content="second")
        first.join(timeout=30)

        self.assertEqual(resp.status, 503, "contention must not masquerade as a quota limit")
        err = (data or {}).get("error", {})
        self.assertEqual(err.get("type"), "packet_busy")
        # The message is the only thing that survives a gateway, so it must say
        # which of the two situations this is.
        self.assertIn("not a quota", err.get("message", "").lower())
        self.assertIn("@workspace", err.get("message", ""), "must name the parallel escape hatch")

    def test_capacity_exhaustion_is_503_bridge_busy(self):
        self.b.MAX_CONCURRENCY = 1
        self.b.SLOTS = threading.BoundedSemaphore(1)
        os.environ["FAKE_AGENT_MODE"] = "slow"
        self.b.TIMEOUT = 6
        os.makedirs(os.path.join(self.tmp, "other"), exist_ok=True)

        first = threading.Thread(target=self.ask, kwargs={"content": "hold"})
        first.start()
        time.sleep(0.5)
        resp, raw, data = self.ask(content="second", workspace="other")
        first.join(timeout=30)

        self.assertEqual(resp.status, 503)
        self.assertEqual((data or {}).get("error", {}).get("type"), "bridge_busy")
        self.assertIn("not a provider quota", (data or {}).get("error", {}).get("message", "").lower())

class TestStreamingSSE(BridgeHarness):
    """DSH subagents ALWAYS send stream:true, and the bridge used to ignore it.

    It answered with a single-line JSON body: no `data:` prefix, no newlines.
    9Router's SSE parser therefore produced ZERO chunks, logged `IN 0 · OUT 0`,
    and the caller re-sent the identical request forever. One delegated task
    became four full CLI runs (48s, 130s, 70s, 117s) and 8-16 upstream calls.
    The text-only spare already streamed correctly; this bridge never did.
    """

    def test_stream_true_returns_sse_chunks(self):
        resp, raw, events, done = self.sse()
        self.assertEqual(resp.status, 200)
        self.assertEqual(resp.getheader("Content-Type"), "text/event-stream")
        self.assertTrue(raw.startswith(b"data: "),
                        f"a stream response must be SSE, got {raw[:80]!r}")
        self.assertTrue(done, "the stream must terminate with data: [DONE]")

        first = events[0]
        self.assertEqual(first["object"], "chat.completion.chunk")
        self.assertEqual(first["model"], "big-pickle")
        self.assertEqual(first["choices"][0]["delta"]["role"], "assistant")
        self.assertIn("3/3 passed", first["choices"][0]["delta"]["content"])

        last = events[-1]
        self.assertEqual(last["choices"][0]["finish_reason"], "stop")
        # humans and tests rely on x_agent surviving the stream path
        self.assertEqual(sorted(last["x_agent"]["tools"]), ["edit", "read"])
        self.assertIn("elapsed_s", last["x_agent"])
        self.assertEqual(last.get("usage", {}).get("prompt_tokens"), 100)

    def test_every_frame_is_blank_line_terminated(self):
        """The SSE parser splits on blank lines; a missing one drops the frame."""
        resp, raw, events, done = self.sse()
        body = raw.decode()
        self.assertTrue(body.endswith("data: [DONE]\n\n"),
                        f"stream must end with a blank line, got {body[-40:]!r}")
        self.assertEqual(body.count("data: "), len(events) + 1)

    def test_streaming_failure_still_returns_a_real_status(self):
        """The error paths must not be swallowed into a 200 SSE frame."""
        os.environ["FAKE_AGENT_MODE"] = "rate"
        resp, raw, events, done = self.sse()
        self.assertEqual(resp.status, 429, "a rate limit must reach the client as 429")
        self.assertNotEqual(resp.getheader("Content-Type"), "text/event-stream")
        self.assertFalse(done)
        data = json.loads(raw)
        self.assertEqual(data["error"]["type"], "rate_limit_error")
        self.assertIsNotNone(resp.getheader("Retry-After"))

    def test_streaming_upstream_failure_is_502(self):
        os.environ["FAKE_AGENT_MODE"] = "fail"
        resp, raw, events, done = self.sse()
        self.assertEqual(resp.status, 502)
        self.assertFalse(done)

    def test_stream_absent_still_returns_json(self):
        """Regression guard: non-streaming callers stay byte-identical."""
        resp, raw, data = self.ask()
        self.assertEqual(resp.status, 200)
        self.assertEqual(resp.getheader("Content-Type"), "application/json")
        self.assertEqual(data["object"], "chat.completion")
        self.assertEqual(data["choices"][0]["message"]["role"], "assistant")
        self.assertIn("3/3 passed", data["choices"][0]["message"]["content"])
