#!/usr/bin/env python3
"""Fake `opencode run` for the agent bridge's HTTP tests.

Modes are selected by FAKE_AGENT_MODE so one harness can drive every failure
shape the real CLI produces:
  ok        narrate, then finish cleanly
  fail      narrate, then exit 1 (the silent-success bug)
  rate      narrate, then exit 1 with a 429 on stderr
  notext    exit 1 with no output at all
  slow      sleep past the bridge timeout
  huge      emit more than the output cap
"""
import json
import os
import sys
import time

mode = os.environ.get("FAKE_AGENT_MODE", "ok")
# The bridge passes the prompt as the final argv element (that is how the real
# `opencode run` is invoked), so read it from there rather than stdin.
prompt = sys.argv[-1] if len(sys.argv) > 1 else ""
log = os.environ.get("FAKE_AGENT_LOG")
if log:
    with open(log, "w", encoding="utf-8") as fh:
        json.dump({"prompt": prompt, "argv": sys.argv[1:]}, fh)


def emit(kind, **part):
    print(json.dumps({"type": kind, "part": part}), flush=True)


if mode == "notext":
    sys.stderr.write("opencode exploded\n")
    sys.exit(1)

if mode == "slow":
    time.sleep(60)
    sys.exit(0)

if mode == "endless":
    # Runaway stream: must be killed at the cap, not buffered to completion.
    for _ in range(100000):
        print("x" * 1000, flush=True)
    sys.exit(0)

if mode == "huge":
    emit("text", text="x" * 200000)
    sys.exit(0)

# Every realistic run narrates before it acts — that is what makes the bug real.
emit("text", text="I will inspect the files first.")
emit("tool_use", type="tool", tool="read")

if mode == "streamerror":
    # Real opencode shape: a top-level error event, exit code 0.
    print(json.dumps({"type": "error", "error": {"name": "APIError",
          "data": {"message": "Model has been deprecated.", "statusCode": 410}}}), flush=True)
    sys.exit(0)

if mode == "rate":
    sys.stderr.write("Error: 429 Free usage limit reached\n")
    sys.exit(1)
if mode == "fail":
    sys.stderr.write("Error: tool crashed\n")
    sys.exit(1)

emit("tool_use", type="tool", tool="edit")
emit("text", text=" Done: 3/3 passed.")
emit("step_finish", tokens={"input": 100, "output": 20, "total": 120, "cache": {"read": 50}})
sys.exit(0)
