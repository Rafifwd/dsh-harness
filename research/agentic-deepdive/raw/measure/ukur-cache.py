#!/usr/bin/env python3
"""
ukur-cache.py — Mengukur P, g, dan cache break dari log sesi DSH.

Tidak butuh API key. Log sesi DSH sudah menyimpan `usage` per assistant/message:
  { inputTokens, outputTokens, totalTokens, cacheReadTokens? }

Model biaya:  T(L) = L*P + g*L*(L-1)/2
Regresi:      T/L = P + (g/2)*(L-1)     -> intercept P, slope g/2

Pemakaian:
  python3 ukur-cache.py [DIR_SESI...]

Default: ~/.dsh/sessions/--home-rafif-Projects-dst-routing-v3--
"""

import json
import os
import subprocess
import sys
import glob
from collections import Counter, defaultdict

SESSION_ROOT = os.path.expanduser(
    "~/.dsh/sessions/--home-rafif-Projects-dst-routing-v3--"
)


def read_session(path):
    """Baca .jsonl.zstd, kembalikan list event."""
    try:
        raw = subprocess.run(
            ["zstd", "-dc", path], capture_output=True, timeout=60, check=True
        ).stdout
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        return []
    events = []
    for line in raw.decode("utf-8", "ignore").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            events.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return events


def extract_turns(events):
    """Ambil satu baris per assistant/message yang punya usage."""
    rows = []
    model = None
    for e in events:
        t = e.get("type")
        if t == "request/context":
            model = e.get("data", {}).get("model")
        if t != "assistant/message":
            continue
        d = e.get("data", {})
        u = d.get("usage")
        if not isinstance(u, dict):
            continue
        src = d.get("message", {}).get("source", {}) or {}
        rows.append(
            {
                "seq": e.get("seq"),
                "turn": d.get("turn"),
                "step": d.get("step"),
                "model": src.get("model") or model,
                "inp": u.get("inputTokens", 0) or 0,
                "out": u.get("outputTokens", 0) or 0,
                "cached": u.get("cacheReadTokens", 0) or 0,
                "total": u.get("totalTokens", 0) or 0,
            }
        )
    return rows


def linreg(xs, ys):
    """Regresi linear sederhana: y = a + b*x. Kembalikan (a, b, r2)."""
    n = len(xs)
    if n < 2:
        return None
    mx = sum(xs) / n
    my = sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    if sxx == 0:
        return None
    b = sxy / sxx
    a = my - b * mx
    # r^2
    syy = sum((y - my) ** 2 for y in ys)
    if syy == 0:
        return (a, b, 1.0)
    ss_res = sum((y - (a + b * x)) ** 2 for x, y in zip(xs, ys))
    r2 = 1 - ss_res / syy
    return (a, b, r2)


def analyse(rows, label):
    if not rows:
        return None
    ctx = [r["inp"] + r["cached"] for r in rows]  # total prompt tokens
    caches = [r["cached"] for r in rows]
    tot_hit = sum(1 for c in caches if c > 0)
    # break = cache read turun padahal prefix seharusnya tumbuh
    breaks = 0
    for i in range(1, len(rows)):
        if caches[i - 1] > 0 and caches[i] < caches[i - 1] * 0.5:
            breaks += 1
    # regresi T/L vs (L-1)/2, T = inp + cached + out
    xs, ys = [], []
    for r in rows:
        L = r["inp"] + r["cached"]
        T = L + r["out"]
        if L > 0:
            xs.append((L - 1) / 2.0)
            ys.append(T / L)
    reg = linreg(xs, ys)
    P = reg[0] if reg else None
    g = 2 * reg[1] if reg else None
    r2 = reg[2] if reg else None
    return {
        "label": label,
        "steps": len(rows),
        "models": Counter(r["model"] for r in rows),
        "ctx_first": ctx[0],
        "ctx_last": ctx[-1],
        "ctx_max": max(ctx),
        "cache_steps": tot_hit,
        "cache_rate": tot_hit / len(rows),
        "cached_tokens": sum(caches),
        "input_tokens": sum(r["inp"] for r in rows),
        "output_tokens": sum(r["out"] for r in rows),
        "breaks": breaks,
        "P": P,
        "g": g,
        "r2": r2,
    }


def main():
    roots = sys.argv[1:] or [SESSION_ROOT]
    files = []
    for root in roots:
        files.extend(glob.glob(os.path.join(root, "*", "session.v*.jsonl.zstd")))
        files.extend(glob.glob(os.path.join(root, "session.v*.jsonl.zstd")))
    files = sorted(set(files))
    if not files:
        print("Tidak ada berkas sesi ditemukan.", file=sys.stderr)
        return 1

    print(f"Memindai {len(files)} berkas sesi...\n")

    per_model = defaultdict(list)
    all_rows = []
    sessions = []
    for f in files:
        rows = extract_turns(read_session(f))
        if not rows:
            continue
        sid = os.path.basename(os.path.dirname(f))[:8]
        sessions.append((sid, rows))
        all_rows.extend(rows)
        for r in rows:
            if r["model"]:
                per_model[r["model"]].append(r)

    if not all_rows:
        print("Tidak ada data usage. Sesi mungkin tidak menyimpan usage.")
        return 1

    print("=" * 74)
    print("RINGKASAN GLOBAL")
    print("=" * 74)
    g = analyse(all_rows, "SEMUA")
    print(f"  sesi dengan usage     : {len(sessions)}")
    print(f"  total step            : {g['steps']:,}")
    print(f"  input tokens (fresh)  : {g['input_tokens']:,}")
    print(f"  cache read tokens     : {g['cached_tokens']:,}")
    print(f"  output tokens         : {g['output_tokens']:,}")
    share = g["cached_tokens"] / max(1, g["cached_tokens"] + g["input_tokens"])
    print(f"  pangsa cache          : {share:.1%}")
    print(f"  step dengan cache hit : {g['cache_steps']:,}/{g['steps']:,} ({g['cache_rate']:.1%})")
    print(f"  cache break terdeteksi: {g['breaks']}")
    if g["P"] is not None:
        print(f"  P (intercept)         : {g['P']:,.0f} token-proporsi")
        print(f"  g (2*slope)           : {g['g']:.6f}")
        print(f"  r^2                   : {g['r2']:.3f}")
        if g["g"] and g["g"] > 0:
            print(f"  break-even L (~2P/g)  : {2*g['P']/max(g['g'],1e-9):,.0f}")
    print()

    print("=" * 74)
    print("PER MODEL")
    print("=" * 74)
    hdr = f"{'model':<44}{'step':>6}{'cache%':>8}{'P':>10}{'g':>11}{'r2':>7}"
    print(hdr)
    print("-" * len(hdr))
    results = []
    for m, rows in sorted(per_model.items(), key=lambda kv: -len(kv[1])):
        a = analyse(rows, m)
        results.append(a)
        P = f"{a['P']:,.0f}" if a["P"] is not None else "-"
        gg = f"{a['g']:.5f}" if a["g"] is not None else "-"
        r2 = f"{a['r2']:.2f}" if a["r2"] is not None else "-"
        print(f"{m[:43]:<44}{a['steps']:>6}{a['cache_rate']*100:>7.0f}%{P:>10}{gg:>11}{r2:>7}")
    print()

    print("=" * 74)
    print("10 SESI TERBESAR")
    print("=" * 74)
    big = sorted(sessions, key=lambda s: -len(s[1]))[:10]
    for sid, rows in big:
        a = analyse(rows, sid)
        share = a["cached_tokens"] / max(1, a["cached_tokens"] + a["input_tokens"])
        print(
            f"  {sid}  step={a['steps']:>4}  ctx {a['ctx_first']:>7,} -> {a['ctx_last']:>8,}"
            f"  cache {share:>5.1%}  break={a['breaks']}"
        )

    out = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                       "hasil-ukur-cache.json")
    with open(out, "w") as fh:
        json.dump(
            {
                "global": {k: v for k, v in g.items() if k != "models"},
                "per_model": [
                    {**a, "models": dict(a["models"])} for a in results
                ],
            },
            fh,
            indent=2,
            default=str,
        )
    print(f"\nHasil mentah: {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
