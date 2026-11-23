#!/usr/bin/env python3
"""
hitung-biaya.py — Hitung biaya nyata & pertumbuhan konteks dari log sesi DSH.

Tidak butuh API key. Log sesi DSH menyimpan `usage` per assistant/message:
  { inputTokens, outputTokens, totalTokens, cacheReadTokens }

Dua model yang BENAR (perbaikan dari ukur-cache.py):

  1. BIAYA
     cost = miss*harga_miss + hit*harga_hit + out*harga_out
     Dibandingkan dengan skenario "tanpa cache" (semua input dihitung miss).

  2. PERTUMBUHAN KONTEKS
     L(t) = P + g*t      <- t = indeks step, BUKAN L di ruas kanan
     P = panjang konteks awal (system prompt + tools + pesan pertama)
     g = token pertumbuhan per step
     Regresi L terhadap t. Ini yang bisa diukur.

Pemakaian:
  python3 hitung-biaya.py [DIR_SESI...]
"""

import json
import os
import subprocess
import sys
import glob
import statistics
from collections import Counter, defaultdict

SESSION_ROOT = os.path.expanduser(
    "~/.dsh/sessions/--home-rafif-Projects-dst-routing-v3--"
)

# Harga DeepSeek V4.1 Flash per 1M token, off-peak (USD)
# Sumber: raw/ds-pricing.md
PRICE_MISS = 0.15
PRICE_HIT = 0.003
PRICE_OUT = 0.60
PEAK_MULT = 2.0  # peak = 2x off-peak


def read_session(path):
    try:
        raw = subprocess.run(
            ["zstd", "-dc", path], capture_output=True, timeout=90, check=True
        ).stdout
    except Exception:
        return []
    out = []
    for line in raw.decode("utf-8", "ignore").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return out


def extract(events):
    """Satu baris per assistant/message ber-usage."""
    rows = []
    model = None
    for e in events:
        t = e.get("type")
        if t == "request/context":
            model = e.get("data", {}).get("model") or model
        if t != "assistant/message":
            continue
        d = e.get("data", {})
        u = d.get("usage")
        if not isinstance(u, dict):
            continue
        src = (d.get("message") or {}).get("source") or {}
        rows.append(
            {
                "turn": d.get("turn"),
                "step": d.get("step"),
                "model": src.get("model") or model,
                "miss": u.get("inputTokens", 0) or 0,
                "hit": u.get("cacheReadTokens", 0) or 0,
                "out": u.get("outputTokens", 0) or 0,
            }
        )
    return rows


def linreg(xs, ys):
    n = len(xs)
    if n < 3:
        return None
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    if sxx == 0:
        return None
    sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    b = sxy / sxx
    a = my - b * mx
    syy = sum((y - my) ** 2 for y in ys)
    if syy == 0:
        return (a, b, 1.0)
    ss_res = sum((y - (a + b * x)) ** 2 for x, y in zip(xs, ys))
    return (a, b, 1 - ss_res / syy)


def cost(row):
    return (
        row["miss"] * PRICE_MISS
        + row["hit"] * PRICE_HIT
        + row["out"] * PRICE_OUT
    ) / 1_000_000


def cost_nocache(row):
    """Skenario pembanding: tidak ada cache sama sekali."""
    return (row["miss"] + row["hit"]) * PRICE_MISS / 1_000_000 + row["out"] * PRICE_OUT / 1_000_000


def stats(rows):
    if not rows:
        return None
    ctx = [r["miss"] + r["hit"] for r in rows]
    # break: cache read turun >50% padahal konteks seharusnya tumbuh
    breaks = sum(
        1
        for i in range(1, len(rows))
        if rows[i - 1]["hit"] > 0 and rows[i]["hit"] < rows[i - 1]["hit"] * 0.5
    )
    # pertumbuhan: L(t) = P + g*t
    ts = list(range(len(rows)))
    reg = linreg(ts, ctx)
    actual = sum(cost(r) for r in rows)
    nocache = sum(cost_nocache(r) for r in rows)
    return {
        "steps": len(rows),
        "ctx_first": ctx[0],
        "ctx_last": ctx[-1],
        "ctx_max": max(ctx),
        "hit_token": sum(r["hit"] for r in rows),
        "miss_token": sum(r["miss"] for r in rows),
        "out_token": sum(r["out"] for r in rows),
        "cache_rate": sum(1 for r in rows if r["hit"] > 0) / len(rows),
        "breaks": breaks,
        "actual": actual,
        "nocache": nocache,
        "save": nocache - actual,
        "P": reg[0] if reg else None,
        "g": reg[1] if reg else None,
        "r2": reg[2] if reg else None,
    }


def main():
    roots = sys.argv[1:] or [SESSION_ROOT]
    files = []
    for root in roots:
        files += glob.glob(os.path.join(root, "*", "session.v*.jsonl.zstd"))
        files += glob.glob(os.path.join(root, "session.v*.jsonl.zstd"))
    files = sorted(set(files))
    if not files:
        print("Tidak ada sesi.", file=sys.stderr)
        return 1

    per_model = defaultdict(list)
    allrows = []
    sessions = []
    for f in files:
        rows = extract(read_session(f))
        if not rows:
            continue
        sid = os.path.basename(os.path.dirname(f))[:8]
        sessions.append((sid, rows))
        allrows += rows
        for r in rows:
            per_model[r["model"] or "?"].append(r)

    if not allrows:
        print("Tidak ada usage.")
        return 1

    G = stats(allrows)
    W = 76
    print("=" * W)
    print("BIAYA NYATA & PERTUMBUHAN KONTEKS — data log sesi DSH")
    print("=" * W)
    print(f"  sesi                  : {len(sessions)}")
    print(f"  total step            : {G['steps']:,}")
    print(f"  token input (miss)    : {G['miss_token']:,}")
    print(f"  token cache (hit)     : {G['hit_token']:,}")
    print(f"  token output          : {G['out_token']:,}")
    print(f"  step dengan cache hit : {G['cache_rate']:.1%}")
    print()
    print(f"  BIAYA nyata (off-peak): ${G['actual']:.4f}")
    print(f"  BIAYA tanpa cache     : ${G['nocache']:.4f}")
    print(f"  HEMAT dari cache      : ${G['save']:.4f}  ({G['save']/G['nocache']*100:.1f}%)")
    print(f"  kalau peak (2x)       : ${G['actual']*PEAK_MULT:.4f}")
    print()
    print(f"  cache break           : {G['breaks']} dari {G['steps']:,} step "
          f"= {G['breaks']/G['steps']*100:.2f}%")
    print(f"  target Neuralwatt     : < 3.00%  -> "
          f"{'LULUS' if G['breaks']/G['steps'] < 0.03 else 'DI ATAS TARGET'}")
    print()
    print("  PERTUMBUHAN KONTEKS  L(t) = P + g*t")
    if G["P"] is not None:
        print(f"    P (konteks awal)    : {G['P']:,.0f} token")
        print(f"    g (per step)        : {G['g']:,.0f} token/step")
        print(f"    r^2                 : {G['r2']:.3f}")
        if G["g"] > 0:
            print(f"    step sampai 100k    : {(100_000-G['P'])/G['g']:,.0f} step")
            print(f"    step sampai 200k    : {(200_000-G['P'])/G['g']:,.0f} step")
    print()

    print("=" * W)
    print("PER MODEL")
    print("=" * W)
    hdr = f"{'model':<42}{'step':>6}{'cache%':>8}{'biaya$':>10}{'P':>9}{'g':>8}"
    print(hdr)
    print("-" * W)
    for m, rows in sorted(per_model.items(), key=lambda kv: -len(kv[1])):
        a = stats(rows)
        if not a:
            continue
        P = f"{a['P']:,.0f}" if a["P"] is not None else "-"
        gg = f"{a['g']:,.0f}" if a["g"] is not None else "-"
        print(f"{m[:41]:<42}{a['steps']:>6}{a['cache_rate']*100:>7.0f}%"
              f"{a['actual']:>10.4f}{P:>9}{gg:>8}")
    print()

    print("=" * W)
    print("SESI TERPANJANG — apakah konteks meledak?")
    print("=" * W)
    hdr2 = f"{'sesi':<10}{'step':>6}{'awal':>10}{'akhir':>10}{'g/step':>9}{'break':>7}{'biaya$':>9}"
    print(hdr2)
    print("-" * W)
    for sid, rows in sorted(sessions, key=lambda s: -len(s[1]))[:12]:
        a = stats(rows)
        gg = f"{a['g']:,.0f}" if a["g"] is not None else "-"
        print(f"{sid:<10}{a['steps']:>6}{a['ctx_first']:>10,}{a['ctx_last']:>10,}"
              f"{gg:>9}{a['breaks']:>7}{a['actual']:>9.4f}")
    print()

    out = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                       "hasil-biaya.json")
    json.dump(
        {
            "harga": {
                "miss_per_1m": PRICE_MISS,
                "hit_per_1m": PRICE_HIT,
                "out_per_1m": PRICE_OUT,
                "peak_multiplier": PEAK_MULT,
                "sumber": "raw/ds-pricing.md (off-peak)",
            },
            "global": G,
            "per_model": {m: stats(r) for m, r in per_model.items()},
            "sesi": [{"id": s, **stats(r)} for s, r in sessions],
        },
        open(out, "w"),
        indent=2,
    )
    print(f"Hasil: {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
