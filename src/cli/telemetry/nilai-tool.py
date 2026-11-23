#!/usr/bin/env python3
"""
nilai-tool.py — Nilai efektivitas setiap tool dari log sesi DSH.

Mengukur, per tool:
  - frekuensi panggilan
  - ukuran argumen (char) -> proksi biaya output
  - tingkat kegagalan
  - penyebab kegagalan (dikelompokkan)
  - apakah kegagalan disebabkan guard/policy atau kesalahan model

Pemakaian:
  python3 nilai-tool.py [DIR_SESI...]

Default: semua sesi di ~/.dsh/sessions/
"""

import json
import os
import subprocess
import sys
import glob
import collections

ROOT = os.path.expanduser("~/.dsh/sessions")

# Frasa yang menandakan kegagalan datang dari kebijakan/guard, bukan model.
POLICY_MARKERS = (
    "Delegation-only",
    "not allowed for this Session",
    "belongs to another parent",
    "is blocked",
    "denied",
    "path outside",
    "sandbox",
    "approval",
)


def read(path):
    try:
        raw = subprocess.run(
            ["zstd", "-dc", path], capture_output=True, timeout=120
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


def scan(files):
    calls = {}            # callId -> tool name
    n = collections.Counter()
    chars = collections.Counter()
    fails = collections.Counter()
    policy = collections.Counter()
    reasons = collections.defaultdict(collections.Counter)
    sessions = collections.Counter()

    for f in files:
        ev = read(f)
        seen_here = set()
        for e in ev:
            t = e.get("type")
            d = e.get("data") or {}
            if t == "tool/call":
                nm = d.get("name") or "?"
                a = d.get("arguments")
                s = a if isinstance(a, str) else json.dumps(a)
                calls[d.get("callId")] = nm
                n[nm] += 1
                chars[nm] += len(s)
                seen_here.add(nm)
            elif t == "tool/result":
                m = d.get("message") or {}
                nm = calls.get(m.get("toolCallId"))
                if not nm:
                    continue
                try:
                    txt = m["content"][0]["text"]
                except Exception:
                    txt = ""
                if m.get("isError"):
                    fails[nm] += 1
                    key = txt[:100].replace("\n", " ")
                    reasons[nm][key] += 1
                    if any(p in txt for p in POLICY_MARKERS):
                        policy[nm] += 1
        for nm in seen_here:
            sessions[nm] += 1
    return n, chars, fails, policy, reasons, sessions


def main():
    roots = sys.argv[1:] or [ROOT]
    files = []
    for r in roots:
        files += glob.glob(os.path.join(r, "*", "*", "session.v*.jsonl.zstd"))
        files += glob.glob(os.path.join(r, "*", "session.v*.jsonl.zstd"))
    files = sorted(set(files))
    if not files:
        print("Tidak ada sesi.", file=sys.stderr)
        return 1

    print(f"Memindai {len(files):,} sesi...\n", file=sys.stderr)
    n, chars, fails, policy, reasons, sessions = scan(files)

    total_calls = sum(n.values())
    total_fails = sum(fails.values())
    total_policy = sum(policy.values())

    print("=" * 96)
    print(f"PENILAIAN TOOL — {total_calls:,} panggilan, {len(n)} tool unik")
    print("=" * 96)
    hdr = (f"{'tool':<34}{'n':>7}{'char':>11}{'avg':>7}"
           f"{'fail%':>7}{'policy%':>9}{'sinyal':>8}")
    print(hdr)
    print("-" * len(hdr))

    def score(nm):
        """Sinyal = frekuensi / (1 + biaya_per_panggilan) / (1 + tingkat_gagal)."""
        cnt = n[nm]
        avg = chars[nm] / max(1, cnt)
        fr = fails[nm] / max(1, cnt)
        return cnt / (1 + avg / 1000.0) / (1 + fr * 10)

    for nm in sorted(n, key=lambda x: -score(x)):
        cnt = n[nm]
        avg = chars[nm] // max(1, cnt)
        fr = fails[nm] / max(1, cnt) * 100
        pol = policy[nm] / max(1, cnt) * 100
        print(f"{nm[:33]:<34}{cnt:>7,}{chars[nm]:>11,}{avg:>7,}"
              f"{fr:>6.1f}%{pol:>8.1f}%{score(nm):>8.0f}")

    print()
    print("=" * 96)
    print("KEGAGALAN: guard/policy vs kesalahan model")
    print("=" * 96)
    if total_fails:
        print(f"  total gagal            : {total_fails:,}")
        print(f"  karena guard/policy    : {total_policy:,} "
              f"({total_policy/total_fails*100:.1f}%)")
        print(f"  karena lain (model)    : {total_fails-total_policy:,} "
              f"({(total_fails-total_policy)/total_fails*100:.1f}%)")
    print()
    print(f"{'tool':<34}{'gagal':>7}{'policy':>9}{'pangsa_policy':>15}")
    print("-" * 65)
    for nm, c in fails.most_common(15):
        p = policy[nm]
        share = f"{p/c*100:.0f}%" if c else "-"
        print(f"{nm[:33]:<34}{c:>7,}{p:>9,}{share:>15}")

    print()
    print("=" * 96)
    print("ALASAN KEGAGALAN TERATAS (per tool)")
    print("=" * 96)
    for nm, c in fails.most_common(8):
        print(f"\n{nm}:")
        for txt, cnt in reasons[nm].most_common(3):
            print(f"  {cnt:>5}x  {txt[:88]}")

    out = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                       "hasil-nilai-tool.json")
    json.dump(
        {
            "total_panggilan": total_calls,
            "total_gagal": total_fails,
            "gagal_karena_policy": total_policy,
            "per_tool": {
                nm: {
                    "n": n[nm],
                    "char": chars[nm],
                    "avg_char": chars[nm] // max(1, n[nm]),
                    "gagal": fails[nm],
                    "gagal_policy": policy[nm],
                    "sesi": sessions[nm],
                    "alasan": dict(reasons[nm].most_common(5)),
                }
                for nm in n
            },
        },
        open(out, "w"),
        indent=2,
    )
    print(f"\nHasil: {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
