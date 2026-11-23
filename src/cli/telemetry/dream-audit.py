#!/usr/bin/env python3
"""
dream-audit.py — Generator laporan "dreaming" lintas-sesi (read-only).

Membaca log sesi DSH (~/.dsh/sessions), guard ledger, dan guard state, lalu
menulis ringkasan kesehatan ke research/agentic-deepdive/DREAMING-LATEST.md.
Semua angka dihitung, tidak ada yang dikira-kira.

Lima bagian laporan:
  1. Top 5 signature error berulang (>= 3x dalam window)
  2. Laju gagal tool orkestrasi (subagent, update_goal, send_message,
     create_goal, edit, write)
  3. Distribusi model pada dispatch sesi anak + kuota ag/claude-opus-*
  4. Ukuran guard state + kebutuhan dedup
  5. Alarm context rot (peak prompt token > 150k) + cache hit rate

Pemakaian:
  python3 dream-audit.py                      # tulis DREAMING-LATEST.md, window 7 hari
  python3 dream-audit.py --since 14 --verbose
  python3 dream-audit.py --json               # JSON ke stdout, tidak menulis markdown
  python3 dream-audit.py --self-test          # uji helper murni, tanpa baca sesi nyata

Aturan keras: hanya stdlib, tanpa network, tanpa menulis di luar --out.
"""

from __future__ import annotations

import argparse
import collections
import json
import os
import re
import statistics
import sys
import time

# --- path tetap -------------------------------------------------------------

DSH_DIR = os.environ.get("DSH_HOME") or os.path.expanduser("~/.dsh")
SESSION_ROOT = os.environ.get("DSH_SESSIONS_ROOT") or os.path.join(DSH_DIR, "sessions")
LEDGER_PATH = os.environ.get("ROUTING_GUARD_LEDGER") or os.path.join(DSH_DIR, "routing-guard-ledger.jsonl")
STATE_PATH = os.environ.get("ROUTING_GUARD_STATE") or os.path.join(DSH_DIR, "routing-guard-state.json")

HERE = os.path.dirname(os.path.abspath(__file__))
# .../src/cli/telemetry -> .../research/agentic-deepdive
ROOT_DIR = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
DEEPDIVE_DIR = os.path.join(ROOT_DIR, "research", "agentic-deepdive")
DEFAULT_OUT = os.path.join(DEEPDIVE_DIR, "DREAMING-LATEST.md")

# --- parameter --------------------------------------------------------------

ERROR_MIN_COUNT = 3        # signature error dianggap "berulang" mulai 3x
ERROR_TOP_N = 5
CONTEXT_ROT_TOKENS = 150_000
OPUS_QUOTA_SHARE = 0.05    # > 5% pangsa ag/claude-opus-* = pelanggaran kuota
WRITES_DEDUP_THRESHOLD = 1000
LEDGER_MAX_LINES = 20_000

ORCH_TOOLS = ("subagent", "update_goal", "send_message", "create_goal", "edit", "write")
# Tool yang mengirim sesi anak. Distribusi model dihitung dari keduanya; nama
# tool-nya ikut dilaporkan supaya angka bisa direproduksi.
DISPATCH_TOOLS = ("subagent", "subagent_fork")

# Normalisasi signature HARUS identik dengan plugin (repeat-guard.mjs).
_UUID_RE = re.compile(r"[0-9a-f]{8}-[0-9a-f-]{27}", re.IGNORECASE)
_INT_RE = re.compile(r"\b\d+\b")
_OPUS_RE = re.compile(r"^ag/claude-opus-", re.IGNORECASE)
SIGNATURE_MAX = 160

# Prefilter byte-level: hanya baris yang mungkin relevan yang di-parse JSON.
_WANTED_MARKERS = (
    b'"tool/call"',
    b'"tool/result"',
    b'"assistant/message"',
    b'"request/context"',
    b'"session"',
)


def log(verbose: bool, msg: str) -> None:
    """Progress hanya ke stderr, dan hanya saat --verbose."""
    if verbose:
        print(msg, file=sys.stderr, flush=True)


# --- helper murni (dipakai --self-test) -------------------------------------


def normalize_error_signature(tool_name: str, raw_error_text: str) -> str:
    """Normalisasi teks error persis seperti plugin repeat-guard.mjs.

    uuid -> <uuid>, integer berdiri sendiri -> <n>, trim, potong 160 char,
    lalu diberi prefix ``tool::``.
    """
    clean = _UUID_RE.sub("<uuid>", str(raw_error_text or ""))
    clean = _INT_RE.sub("<n>", clean)
    clean = clean.strip()[:SIGNATURE_MAX]
    return "{}::{}".format(str(tool_name or "?"), clean)


def fail_rate_percent(calls: int, failures: int) -> float:
    """Persentase gagal dengan penyebut aman (0 call -> 0.0%)."""
    if calls <= 0:
        return 0.0
    return failures * 100.0 / calls


def is_context_rot(peak_prompt_tokens: int, threshold: int = CONTEXT_ROT_TOKENS) -> bool:
    """Ambang context rot: peak prompt token melewati threshold (strict)."""
    return peak_prompt_tokens > threshold


def opus_share_exceeded(count: int, total: int, limit: float = OPUS_QUOTA_SHARE) -> bool:
    """Pangsa ag/claude-opus-* melewati limit (strict, pakai rasio eksak)."""
    if total <= 0:
        return False
    return count > total * limit


def median_int(values):
    """Median; None kalau kosong."""
    if not values:
        return None
    return statistics.median(values)


# --- pembacaan sesi (streaming, tanpa menahan seluruh file di memori) -------


class _ProcStream:
    """Pembungkus stream baris dari proses `zstd -dc` agar selalu ditutup."""

    def __init__(self, proc):
        self._proc = proc
        self._stream = proc.stdout

    def __iter__(self):
        return iter(self._stream)

    def close(self) -> None:
        try:
            self._stream.close()
        finally:
            try:
                self._proc.wait(timeout=5)
            except Exception:
                self._proc.kill()


def _open_session_stream(path: str):
    """Buka stream baris dari file .zstd, stdlib dulu lalu fallback ke CLI.

    Catatan performa (terukur pada mesin ini, 135 file / window 7 hari):
    `compression.zstd.ZstdFile` = 0.43 s untuk 142 MB terdekompresi, sementara
    `zstd -dc` per file = 0.69 s. Keduanya dipakai sebagai *stream*: satu file
    tidak pernah ditahan utuh di memori sebagai daftar event.
    """
    try:
        from compression import zstd  # Python >= 3.14
    except ImportError:
        zstd = None
    if zstd is not None and hasattr(zstd, "ZstdFile"):
        return zstd.ZstdFile(path, "rb")
    import subprocess

    proc = subprocess.Popen(
        ["zstd", "-dc", path], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
    )
    return _ProcStream(proc)


def list_session_files(root: str, since_days: int):
    """Daftar file sesi di dalam window, diurutkan; hanya stat, file tak dibaca."""
    cutoff = time.time() - since_days * 86400
    found = []
    try:
        projects = os.listdir(root)
    except OSError as exc:
        raise SystemExit("tidak bisa membaca {}: {}".format(root, exc))
    for project in projects:
        pdir = os.path.join(root, project)
        if not os.path.isdir(pdir):
            continue
        try:
            entries = os.listdir(pdir)
        except OSError:
            continue
        for entry in entries:
            sdir = os.path.join(pdir, entry)
            if not os.path.isdir(sdir):
                continue
            try:
                files = os.listdir(sdir)
            except OSError:
                continue
            for name in files:
                if not (name.startswith("session.v") and name.endswith(".jsonl.zstd")):
                    continue
                fpath = os.path.join(sdir, name)
                try:
                    if os.path.getmtime(fpath) >= cutoff:
                        found.append((os.path.getmtime(fpath), fpath))
                except OSError:
                    continue
    found.sort(key=lambda x: (x[1], x[0]))
    return [p for _, p in found]


class Audit:
    """Akumulator lintas-sesi; angka kecil, jadi aman ditahan di memori."""

    def __init__(self):
        self.sessions_scanned = 0
        self.skipped_files = []
        self.lines_seen = 0
        self.events_parsed = 0
        self.errors_unattributed = 0

        self.error_counts = collections.Counter()      # signature -> count
        self.error_tool = {}                          # signature -> tool
        self.tool_calls = collections.Counter()
        self.tool_fails = collections.Counter()

        self.dispatch_models = collections.Counter()
        self.dispatch_tools = collections.Counter()

        # per sesi: peak prompt token, total prompt token, request, cache hit
        self.session_peak = {}
        self.session_total = {}
        self.session_requests = {}
        self.session_cache_hit = {}
        self.session_models = {}
        self.cache_tokens_seen = False
        self.usage_events = 0

    # -- satu file ----------------------------------------------------------

    def scan_file(self, path: str, session_id: str) -> None:
        calls = {}          # callId -> tool name (cakupan satu file)
        peak = 0
        total = 0
        requests = 0
        hit_sum = 0
        models = collections.Counter()
        stream = None
        try:
            stream = _open_session_stream(path)
            for raw in stream:
                self.lines_seen += 1
                if not any(m in raw for m in _WANTED_MARKERS):
                    continue
                line = raw.strip()
                if not line:
                    continue
                try:
                    event = json.loads(line)
                except (json.JSONDecodeError, UnicodeDecodeError):
                    continue
                self.events_parsed += 1
                if not isinstance(event, dict):
                    continue
                etype = event.get("type")
                data = event.get("data")
                if not isinstance(data, dict):
                    # Bentuk event tak terduga: lewati, jangan pernah crash.
                    continue

                if etype == "tool/call":
                    name = data.get("name") or "?"
                    call_id = data.get("callId")
                    if call_id is not None:
                        calls[call_id] = name
                    self.tool_calls[name] += 1
                    if name in DISPATCH_TOOLS:
                        self._record_dispatch(name, data.get("arguments"))

                elif etype == "tool/result":
                    message = data.get("message")
                    if not isinstance(message, dict) or not message.get("isError"):
                        continue
                    tool = calls.get(message.get("toolCallId"))
                    if tool is None:
                        self.errors_unattributed += 1
                        continue
                    self.tool_fails[tool] += 1
                    signature = normalize_error_signature(tool, _error_text(message))
                    self.error_counts[signature] += 1
                    self.error_tool[signature] = tool

                elif etype == "assistant/message":
                    usage = data.get("usage")
                    if not isinstance(usage, dict):
                        continue
                    miss = _as_int(usage.get("inputTokens"))
                    cached_raw = usage.get("cacheReadTokens")
                    if cached_raw is None:
                        cached = 0
                    else:
                        cached = _as_int(cached_raw)
                        self.cache_tokens_seen = True
                    prompt = miss + cached
                    if prompt <= 0:
                        continue
                    self.usage_events += 1
                    requests += 1
                    total += prompt
                    hit_sum += cached
                    if prompt > peak:
                        peak = prompt
                    message = data.get("message")
                    source = message.get("source") if isinstance(message, dict) else None
                    model = source.get("model") if isinstance(source, dict) else None
                    if model:
                        models[model] += 1

                elif etype == "request/context":
                    model = data.get("model")
                    if model:
                        models[model] += 1
        finally:
            try:
                if stream is not None:
                    stream.close()
            except Exception:
                pass

        if requests:
            sid = session_id
            self.session_peak[sid] = peak
            self.session_total[sid] = total
            self.session_requests[sid] = requests
            self.session_cache_hit[sid] = hit_sum
            self.session_models[sid] = dict(models)

    def _record_dispatch(self, tool: str, arguments) -> None:
        self.dispatch_tools[tool] += 1
        payload = arguments
        if isinstance(payload, str):
            try:
                payload = json.loads(payload)
            except json.JSONDecodeError:
                payload = None
        model = None
        if isinstance(payload, dict):
            model = payload.get("model")
        self.dispatch_models[model or "(unspecified / inherited)"] += 1

    # -- seluruh window -----------------------------------------------------

    def to_dict(self, since_days: int, duration_s: float) -> dict:
        # 1. signature error berulang
        repeat = [
            {"signature": sig, "tool": self.error_tool.get(sig, "?"), "count": cnt}
            for sig, cnt in sorted(
                self.error_counts.items(), key=lambda kv: (-kv[1], kv[0])
            )
            if cnt >= ERROR_MIN_COUNT
        ][:ERROR_TOP_N]

        # 2. laju gagal tool orkestrasi
        orch = []
        for tool in ORCH_TOOLS:
            calls = self.tool_calls[tool]
            fails = self.tool_fails[tool]
            orch.append(
                {
                    "tool": tool,
                    "calls": calls,
                    "failures": fails,
                    "fail_percent": round(fail_rate_percent(calls, fails), 1),
                }
            )

        # 3. distribusi model dispatch
        dispatch_total = sum(self.dispatch_models.values())
        models = [
            {
                "model": model,
                "count": cnt,
                "share": round(cnt * 100.0 / dispatch_total, 1) if dispatch_total else 0.0,
            }
            for model, cnt in sorted(
                self.dispatch_models.items(), key=lambda kv: (-kv[1], kv[0])
            )
        ]
        opus_count = sum(c for m, c in self.dispatch_models.items() if _OPUS_RE.match(m))
        quota = {
            "opus_count": opus_count,
            "dispatch_total": dispatch_total,
            "opus_share_percent": round(
                opus_count * 100.0 / dispatch_total, 1
            ) if dispatch_total else 0.0,
            "limit_percent": OPUS_QUOTA_SHARE * 100,
            "exceeded": opus_share_exceeded(opus_count, dispatch_total),
        }

        # 5. context rot
        rot = [
            {
                "session_id": sid,
                "peak_prompt_tokens": self.session_peak[sid],
                "total_prompt_tokens": self.session_total[sid],
                "requests": self.session_requests[sid],
            }
            for sid in self.session_peak
            if is_context_rot(self.session_peak[sid])
        ]
        rot.sort(key=lambda r: (-r["peak_prompt_tokens"], r["session_id"]))
        rot_all = [
            {
                "session_id": sid,
                "peak_prompt_tokens": self.session_peak[sid],
                "total_prompt_tokens": self.session_total[sid],
                "requests": self.session_requests[sid],
            }
            for sid in self.session_peak
        ]
        rot_all.sort(key=lambda r: (-r["peak_prompt_tokens"], r["session_id"]))
        # Alternatif yang juga dihitung: sesi yang TOTAL akumulasinya melewati
        # ambang. Dilaporkan terpisah supaya tidak ada metrik yang disembunyikan.
        rot_cumulative = sorted(
            (row for row in rot_all
             if row["total_prompt_tokens"] > CONTEXT_ROT_TOKENS),
            key=lambda r: (-r["total_prompt_tokens"], r["session_id"]))

        hit = sum(self.session_cache_hit.values())
        prompt_total = sum(self.session_total.values())
        cache = {
            "measurable": self.cache_tokens_seen,
            "cached_tokens": hit,
            "prompt_tokens": prompt_total,
            "hit_rate_percent": round(hit * 100.0 / prompt_total, 1) if prompt_total else None,
        }

        return {
            "generatedAt": int(time.time() * 1000),
            "windowDays": since_days,
            "durationSeconds": round(duration_s, 2),
            "source": {
                "sessionsRoot": SESSION_ROOT,
                "ledgerPath": LEDGER_PATH,
                "statePath": STATE_PATH,
            },
            "scan": {
                "filesScanned": self.sessions_scanned,
                "skippedFiles": list(self.skipped_files),
                "linesSeen": self.lines_seen,
                "eventsParsed": self.events_parsed,
                "usageEvents": self.usage_events,
                "sessionsWithUsage": len(self.session_peak),
                "errorsUnattributed": self.errors_unattributed,
            },
            "topErrorSignatures": repeat,
            "orchestrationFailRate": orch,
            "childModelDistribution": models,
            "childDispatchTools": dict(self.dispatch_tools),
            "opusQuota": quota,
            "contextRot": {
                "threshold": CONTEXT_ROT_TOKENS,
                "worst": rot_all[:10],
                "count": len(rot),
                "sessions": rot,
                "cumulative_count": len(rot_cumulative),
                "cumulative_sessions": rot_cumulative[:10],
                "cache": cache,
            },
            "guardState": None,  # diisi read_guard_state()
            "guardLedger": None,  # diisi read_ledger()
        }


def _as_int(value) -> int:
    """Koersi token ke int; nilai aneh (str/None/float) tidak boleh membuat crash."""
    if isinstance(value, bool):
        return 0
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(value)
    if isinstance(value, str):
        try:
            return int(float(value))
        except (TypeError, ValueError):
            return 0
    return 0


def _error_text(message: dict) -> str:
    """Ambil teks error; toleran terhadap bentuk content yang aneh."""
    if not isinstance(message, dict):
        return ""
    content = message.get("content")
    if isinstance(content, list):
        for block in content:
            if isinstance(block, dict) and isinstance(block.get("text"), str):
                return block["text"]
    elif isinstance(content, str):
        return content
    err = message.get("error")
    if isinstance(err, dict):
        return str(err.get("message") or err.get("code") or "")
    return ""


# --- guard state & ledger ---------------------------------------------------


def read_guard_state(path: str = STATE_PATH) -> dict:
    """Hitung isi state. json.load hanya untuk menghitung, bukan didump balik."""
    if not os.path.exists(path):
        return {"found": False}
    try:
        size = os.path.getsize(path)
        with open(path, "r", encoding="utf-8", errors="ignore") as handle:
            state = json.load(handle)
    except (OSError, json.JSONDecodeError, RecursionError) as exc:
        return {"found": True, "readable": False, "error": type(exc).__name__}

    result = {"found": True, "readable": True, "bytes": size,
              "version": state.get("version"), "savedAt": state.get("savedAt")}
    for key in ("writes", "reviews"):
        entries = state.get(key) or []
        per_session = collections.Counter()
        sessions = set()
        for entry in entries:
            sid = None
            if isinstance(entry, (list, tuple)) and entry:
                sid = entry[0]
            elif isinstance(entry, dict):
                sid = entry.get("sessionId") or entry.get("id")
            if sid is None:
                sid = "(unknown)"
            per_session[sid] += 1
            sessions.add(sid)
        counts = list(per_session.values())
        result[key] = {
            "entries": len(entries),
            "distinct_sessions": len(sessions),
            "max_per_session": max(counts) if counts else 0,
            "median_per_session": median_int(counts),
        }
    result["dedup_needed"] = result.get("writes", {}).get("entries", 0) > WRITES_DEDUP_THRESHOLD
    return result


def read_ledger(path: str = LEDGER_PATH, max_lines: int = LEDGER_MAX_LINES) -> dict:
    """Stream ledger JSONL; hanya max_lines terakhir yang dianalisis."""
    if not os.path.exists(path):
        return {"found": False}
    tail = collections.deque(maxlen=max_lines)
    total = 0
    try:
        with open(path, "r", encoding="utf-8", errors="ignore") as handle:
            for line in handle:
                total += 1
                if line.strip():
                    tail.append(line)
    except OSError as exc:
        return {"found": True, "readable": False, "error": type(exc).__name__}

    decisions = collections.Counter()
    kinds = collections.Counter()
    codes = collections.Counter()
    tools = collections.Counter()
    bad = 0
    for line in tail:
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            bad += 1
            continue
        if not isinstance(record, dict):
            bad += 1
            continue
        kind = record.get("kind")
        if kind:
            kinds[kind] += 1
            continue
        decisions[str(record.get("decision") or "(no decision field)")] += 1
        if record.get("enforced"):
            decisions["enforced"] += 1
        code = record.get("code")
        if code:
            codes[str(code)] += 1
        tool = record.get("tool")
        if tool:
            tools[str(tool)] += 1

    return {
        "found": True,
        "readable": True,
        "bytes": os.path.getsize(path),
        "lines_total": total,
        "lines_analysed": len(tail),
        "unparsable": bad,
        "kinds": dict(kinds.most_common(10)),
        "decisions": dict(decisions.most_common(10)),
        "codes": dict(codes.most_common(10)),
        "tools": dict(tools.most_common(10)),
    }


# --- render markdown --------------------------------------------------------


def _fmt(n) -> str:
    if isinstance(n, float):
        return "{:,.1f}".format(n)
    return "{:,}".format(int(n))


def _median_text(value) -> str:
    if value is None:
        return "-"
    if isinstance(value, float) and value.is_integer():
        return "{:,}".format(int(value))
    return _fmt(value)


def render_markdown(report: dict) -> str:
    scan = report["scan"]
    out = []
    add = out.append

    add("# DREAMING — audit kesehatan sesi lintas-sesi")
    add("")
    add("Dihasilkan oleh `research/agentic-deepdive/raw/measure/dream-audit.py` "
        "(read-only, stdlib saja).")
    add("")
    add("| field | nilai |")
    add("|---|---|")
    add("| generatedAt | `{}` |".format(report["generatedAt"]))
    add("| window | {} hari (`--since`) |".format(report["windowDays"]))
    add("| durasi run | {} s |".format(report["durationSeconds"]))
    add("| file sesi dipindai | {} |".format(_fmt(scan["filesScanned"])))
    add("| file dilewati (korup/tidak terbaca) | {} |".format(len(scan["skippedFiles"])))
    add("| baris terbaca | {} |".format(_fmt(scan["linesSeen"])))
    add("| event JSON relevan | {} |".format(_fmt(scan["eventsParsed"])))
    add("| sesi dengan usage | {} |".format(_fmt(scan["sessionsWithUsage"])))
    add("| error result tanpa pasangan call | {} |".format(_fmt(scan["errorsUnattributed"])))
    add("")
    if scan["skippedFiles"]:
        add("File yang dilewati (tidak menggagalkan run):")
        add("")
        for item in scan["skippedFiles"][:10]:
            add("- `{}` — {}".format(item["path"], item["error"]))
        add("")

    # --- 1
    add("## 1. Top {} signature error berulang (>= {}x dalam window)".format(
        ERROR_TOP_N, ERROR_MIN_COUNT))
    add("")
    rows = report["topErrorSignatures"]
    if not rows:
        add("Tidak ada signature error yang mencapai {}x dalam window ini.".format(ERROR_MIN_COUNT))
    else:
        add("| # | count | tool | signature |")
        add("|---|---|---|---|")
        for i, row in enumerate(rows, 1):
            add("| {i} | {c} | `{t}` | `{s}` |".format(
                i=i, c=_fmt(row["count"]), t=row["tool"],
                s=row["signature"].replace("|", "\\|")))
    add("")
    add("Normalisasi mengikuti plugin: uuid -> `<uuid>`, integer berdiri sendiri "
        "-> `<n>`, trim, potong 160 char, prefix `tool::`.")
    add("")

    # --- 2
    add("## 2. Laju gagal tool orkestrasi")
    add("")
    add("| tool | n call | n gagal | fail % |")
    add("|---|---|---|---|")
    for row in report["orchestrationFailRate"]:
        add("| `{}` | {} | {} | {:.1f}% |".format(
            row["tool"], _fmt(row["calls"]), _fmt(row["failures"]), row["fail_percent"]))
    add("")
    total_calls = sum(r["calls"] for r in report["orchestrationFailRate"])
    total_fails = sum(r["failures"] for r in report["orchestrationFailRate"])
    add("Agregat {} call, {} gagal = {:.1f}%.".format(
        _fmt(total_calls), _fmt(total_fails),
        fail_rate_percent(total_calls, total_fails)))
    add("")

    # --- 3
    add("## 3. Distribusi model pada dispatch sesi anak")
    add("")
    add("Tool dispatch yang dihitung: {}.".format(
        ", ".join("`{}`".format(t) for t in DISPATCH_TOOLS)))
    tools_line = ", ".join(
        "`{}`={}".format(k, _fmt(v))
        for k, v in sorted(report.get("childDispatchTools", {}).items()))
    if tools_line:
        add("Rincian per tool: {}.".format(tools_line))
    add("")
    models = report["childModelDistribution"]
    if not models:
        add("Tidak ada dispatch sesi anak di window ini.")
    else:
        add("| model | count | share |")
        add("|---|---|---|")
        for row in models:
            add("| `{}` | {} | {:.1f}% |".format(
                row["model"], _fmt(row["count"]), row["share"]))
    add("")
    quota = report["opusQuota"]
    status = "MELEBIHI KUOTA" if quota["exceeded"] else "aman"
    add("Kuota `ag/claude-opus-*`: {} dari {} dispatch = {:.1f}% "
        "(batas {:.0f}%) -> {}.".format(
            _fmt(quota["opus_count"]), _fmt(quota["dispatch_total"]),
            quota["opus_share_percent"], quota["limit_percent"], status))
    add("")

    # --- 4
    add("## 4. Ukuran guard state")
    add("")
    gs = report.get("guardState") or {"found": False}
    if not gs.get("found"):
        add("`routing-guard-state.json`: not found.")
    elif not gs.get("readable", True):
        add("`routing-guard-state.json`: tidak terbaca ({}).".format(gs.get("error")))
    else:
        add("| field | nilai |")
        add("|---|---|")
        add("| bytes | {} |".format(_fmt(gs["bytes"])))
        add("| version / savedAt | `{}` / `{}` |".format(gs.get("version"), gs.get("savedAt")))
        for key in ("writes", "reviews"):
            block = gs[key]
            add("| {k} entries | {e} |".format(k=key, e=_fmt(block["entries"])))
            add("| {k} distinct session id | {d} |".format(
                k=key, d=_fmt(block["distinct_sessions"])))
            add("| {k} max per session | {m} |".format(
                k=key, m=_fmt(block["max_per_session"])))
            add("| {k} median per session | {md} |".format(
                k=key, md=_median_text(block["median_per_session"])))
        add("")
        if gs.get("dedup_needed"):
            add("Status: `writes` = {} (> {}) -> **dedup needed**.".format(
                _fmt(gs["writes"]["entries"]), _fmt(WRITES_DEDUP_THRESHOLD)))
        else:
            add("Status: `writes` = {} (<= {}) -> dedup belum perlu.".format(
                _fmt(gs["writes"]["entries"]), _fmt(WRITES_DEDUP_THRESHOLD)))
    add("")

    # --- 5
    add("## 5. Alarm context rot")
    add("")
    rot = report["contextRot"]
    cache = rot["cache"]
    add("Definisi: prompt token per request = `inputTokens + cacheReadTokens`; "
        "alarm memakai **peak** (request terbesar) karena context rot adalah soal "
        "ukuran satu konteks, bukan akumulasi. Ambang: > {} token.".format(
            _fmt(rot["threshold"])))
    add("")
    worst = rot["worst"]
    if not worst:
        add("Tidak ada data usage di window ini.")
    else:
        add("| # | session id | peak prompt token | total prompt token | request |")
        add("|---|---|---|---|---|")
        for i, row in enumerate(worst[:10], 1):
            add("| {i} | `{s}` | {p} | {t} | {r} |".format(
                i=i, s=row["session_id"], p=_fmt(row["peak_prompt_tokens"]),
                t=_fmt(row["total_prompt_tokens"]), r=_fmt(row["requests"])))
        add("")
        add("Sesi melewati ambang: {} dari {} sesi ber-usage.".format(
            _fmt(rot["count"]), _fmt(scan["sessionsWithUsage"])))
        # Transparansi metrik: total adalah akumulasi, bukan ukuran konteks.
        add("")
        add("Catatan metrik: kolom `total prompt token` adalah **akumulasi** seluruh "
            "request dalam satu sesi (bisa ratusan juta) dan bukan ukuran konteks; "
            "alarm memakai kolom `peak prompt token`. Bila diukur dengan total "
            "akumulasi, {} sesi juga melewati ambang (angka dilaporkan terpisah, "
            "bukan pengganti alarm peak).".format(
                _fmt(rot.get("cumulative_count", 0))))
    add("")
    if cache.get("measurable") and cache.get("hit_rate_percent") is not None:
        add("Cache hit rate: {:.1f}% (cached {:,} dari {:,} prompt token).".format(
            cache["hit_rate_percent"], cache["cached_tokens"], cache["prompt_tokens"]))
    else:
        add("Cache hit rate: not measurable from this source.")
    add("")

    # --- lampiran
    add("## Lampiran. Guard ledger (read-only)")
    add("")
    gl = report.get("guardLedger") or {"found": False}
    if not gl.get("found"):
        add("`routing-guard-ledger.jsonl`: not found.")
    elif not gl.get("readable", True):
        add("`routing-guard-ledger.jsonl`: tidak terbaca ({}).".format(gl.get("error")))
    else:
        add("| field | nilai |")
        add("|---|---|")
        add("| bytes | {} |".format(_fmt(gl["bytes"])))
        add("| total baris | {} |".format(_fmt(gl["lines_total"])))
        add("| baris dianalisis (maks {:,}) | {} |".format(
            LEDGER_MAX_LINES, _fmt(gl["lines_analysed"])))
        add("| baris tak terbaca | {} |".format(_fmt(gl["unparsable"])))
        if gl["decisions"]:
            add("| decisions | {} |".format(
                ", ".join("`{}`={}".format(k, _fmt(v)) for k, v in gl["decisions"].items())))
        if gl["codes"]:
            add("| codes | {} |".format(
                ", ".join("`{}`={}".format(k, _fmt(v)) for k, v in gl["codes"].items())))
        if gl["kinds"]:
            add("| kinds | {} |".format(
                ", ".join("`{}`={}".format(k, _fmt(v)) for k, v in gl["kinds"].items())))
    add("")
    return "\n".join(out) + "\n"


# --- self-test --------------------------------------------------------------


def self_test() -> int:
    """Uji helper murni dengan 3 fixture sintetis in-memory. Tanpa baca sesi."""
    failures = []

    # Fixture 1: normaliser signature.
    # Catatan semantik (sama dengan plugin): `\b\d+\b` hanya mengenai integer
    # yang berdiri sendiri, jadi "30s" TIDAK menjadi "<n>s" sedangkan "30"
    # menjadi "<n>". Uji batas ini ikut dipertahankan.
    # Paritas dengan `repeat-guard.mjs` sudah diverifikasi silang lewat node
    # (regex JS vs regex Python): identik untuk 4 kasus termasuk echo kosong
    # dan truncation 160 char.
    raw = ('Error: cannot read "/tmp/2d9c1f3a-1111-2222-3333-444455556666/out.txt"'
           ': not found after 30 s (attempt 2, limit 30s)')
    got = normalize_error_signature("read", raw)
    expected = ('read::Error: cannot read "/tmp/<uuid>/out.txt": not found after '
                '<n> s (attempt <n>, limit 30s)')
    if got != expected:
        failures.append("signature: got {!r} expected {!r}".format(got, expected))
    if normalize_error_signature("write", "") != "write::":
        failures.append("signature: empty text harus jadi 'write::'")
    long_sig = normalize_error_signature("x", "a" * 500)
    if len(long_sig) != len("x::") + SIGNATURE_MAX:
        failures.append("signature: truncation 160 char gagal")

    # Fixture 2: fail-rate maths.
    cases = [(40, 10, 25.0), (0, 0, 0.0), (3, 3, 100.0), (0, 5, 0.0)]
    for calls, fails, want in cases:
        got_pct = fail_rate_percent(calls, fails)
        if abs(got_pct - want) > 1e-9:
            failures.append("fail_rate({}, {}): got {} want {}".format(calls, fails, got_pct, want))
    if median_int([5]) != 5 or median_int([]) is not None:
        failures.append("median_int: kasus dasar gagal")

    # Fixture 3: ambang context rot + kuota opus.
    if is_context_rot(CONTEXT_ROT_TOKENS):
        failures.append("context rot: tepat di ambang harus False")
    if not is_context_rot(CONTEXT_ROT_TOKENS + 1):
        failures.append("context rot: ambang+1 harus True")
    if not is_context_rot(480_000):
        failures.append("context rot: 480k harus True")
    if opus_share_exceeded(5, 100) or not opus_share_exceeded(6, 100):
        failures.append("opus quota: batas 5% salah")

    if failures:
        for item in failures:
            print("SELFTEST FAIL: " + item, file=sys.stderr)
        return 1
    print("SELFTEST OK")
    return 0


# --- main -------------------------------------------------------------------


def build_report(since_days: int, verbose: bool):
    started = time.time()
    audit = Audit()
    files = list_session_files(SESSION_ROOT, since_days)
    log(verbose, "dream-audit: {} file sesi dalam window {} hari".format(len(files), since_days))

    for index, path in enumerate(files, 1):
        session_id = os.path.basename(os.path.dirname(path))
        try:
            audit.scan_file(path, session_id)
            audit.sessions_scanned += 1
        except Exception as exc:  # file korup tidak boleh menggagalkan run
            audit.skipped_files.append({"path": path, "error": type(exc).__name__})
        if verbose and (index % 25 == 0 or index == len(files)):
            log(verbose, "  {}/{} file, {} event".format(
                index, len(files), audit.events_parsed))

    log(verbose, "dream-audit: baca guard state & ledger")
    duration = time.time() - started
    report = audit.to_dict(since_days, duration)
    report["guardState"] = read_guard_state()
    report["guardLedger"] = read_ledger()
    report["durationSeconds"] = round(time.time() - started, 2)
    return report


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        description="Audit dreaming lintas-sesi DSH (read-only).")
    parser.add_argument("--out", default=DEFAULT_OUT,
                        help="path markdown keluaran (default: %(default)s)")
    parser.add_argument("--since", type=int, default=7, metavar="DAYS",
                        help="window dalam hari (default: 7)")
    parser.add_argument("--verbose", action="store_true",
                        help="progress ke stderr")
    parser.add_argument("--json", action="store_true",
                        help="JSON ke stdout, tidak menulis markdown")
    parser.add_argument("--self-test", action="store_true",
                        help="uji helper murni lalu keluar")
    args = parser.parse_args(argv)

    if args.self_test:
        return self_test()

    if args.since <= 0:
        print("--since harus > 0", file=sys.stderr)
        return 2

    report = build_report(args.since, args.verbose)

    if args.json:
        print(json.dumps(report, indent=2, ensure_ascii=False))
        return 0

    markdown = render_markdown(report)
    out_path = os.path.abspath(args.out)
    out_dir = os.path.dirname(out_path)
    try:
        if out_dir and not os.path.isdir(out_dir):
            os.makedirs(out_dir, exist_ok=True)
        with open(out_path, "w", encoding="utf-8") as handle:
            handle.write(markdown)
    except OSError as exc:
        print("gagal menulis {}: {}".format(out_path, exc), file=sys.stderr)
        return 1

    log(args.verbose, "dream-audit: laporan ditulis ke {}".format(out_path))
    print("Laporan: {} ({} file, {:.2f} s)".format(
        out_path, report["scan"]["filesScanned"], report["durationSeconds"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
