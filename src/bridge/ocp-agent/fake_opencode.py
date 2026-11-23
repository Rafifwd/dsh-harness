#!/usr/bin/env python3
"""Fake OpenCode CLI for bridge tests.

Mimics `opencode run ... --format json` closely enough to exercise the bridge
without network, credentials, or quota. Behaviour is selected by FAKE_MODE:

  ok        -> two text events, exit 0
  rate      -> rate-limit text on stderr, exit 1
  slow      -> sleeps past the bridge timeout
  big       -> emits an output larger than the byte cap
  fail      -> non-zero exit with an opaque message
"""

import json
import os
import sys
import time

mode = os.environ.get("FAKE_MODE", "ok")
prompt = sys.stdin.read() if not sys.stdin.isatty() else ""

if mode == "rate":
    sys.stderr.write("AI_APICallError: Free usage limit reached. resets in 30s\n")
    sys.exit(1)

if mode == "fail":
    sys.stderr.write("Unknown: boom\n")
    sys.exit(1)

if mode == "slow":
    time.sleep(30)
    sys.exit(0)

if mode == "big":
    print(json.dumps({"type": "text", "part": {"text": "x" * 400000}}), flush=True)
    sys.exit(0)

# Record what the bridge sent so tests can assert prompt plumbing.
log = os.environ.get("FAKE_LOG")
if log:
    with open(log, "w", encoding="utf-8") as fh:
        fh.write(json.dumps({"prompt": prompt, "argv": sys.argv[1:]}))

print(json.dumps({"type": "text", "part": {"text": "FAKE"}}), flush=True)
print(json.dumps({"type": "text", "part": {"text": "_OK"}}), flush=True)
sys.exit(0)
