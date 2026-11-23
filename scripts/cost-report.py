#!/usr/bin/env python3
"""Per-route cost and cache report from the 9Router usage ledger.

Reads `~/.9router/db/data.sqlite` READ-ONLY and never selects the `apiKey`
column. This exists because the two biggest facts about this setup — the
orchestrator averaging ~618k prompt tokens per call and a 45.6% cache hit rate —
were sitting in a local sqlite table while every decision was made from memory.

Two numbers matter more than the totals:
  * avg prompt tokens/call  -> context bloat
  * cache rate by idle gap  -> whether upstream KV cache survives parent waits

Usage:
    python3 scripts/cost-report.py [--db PATH] [--limit N]
"""
import argparse
import json
import os
import sqlite3
import sys
from collections import defaultdict

DEFAULT_DB = os.path.expanduser('~/.9router/db/data.sqlite')


def connect(path: str) -> sqlite3.Connection:
    # Read-only URI: this database belongs to another running process.
    return sqlite3.connect(f'file:{path}?mode=ro', uri=True, timeout=5)


def fetch(conn: sqlite3.Connection) -> list[tuple]:
    cur = conn.cursor()
    # apiKey is deliberately not selected.
    cur.execute("""
        SELECT timestamp, model, promptTokens, completionTokens, cost, tokens
        FROM usageHistory
        WHERE promptTokens > 0
        ORDER BY timestamp
    """)
    return cur.fetchall()


def bucket_gap(seconds: float) -> str:
    if seconds < 60:
        return '<60s'
    if seconds < 180:
        return '1-3m'
    if seconds < 600:
        return '3-10m'
    return '>10m'


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument('--db', default=DEFAULT_DB)
    ap.add_argument('--limit', type=int, default=10)
    args = ap.parse_args()

    if not os.path.exists(args.db):
        print(f'no usage ledger at {args.db}', file=sys.stderr)
        return 1

    try:
        conn = connect(args.db)
        rows = fetch(conn)
        conn.close()
    except sqlite3.Error as err:
        print(f'cannot read ledger: {err}', file=sys.stderr)
        return 1

    per_model = defaultdict(lambda: {'calls': 0, 'prompt': 0, 'cached': 0, 'cost': 0.0})
    gaps = defaultdict(lambda: {'n': 0, 'cached': 0, 'prompt': 0})
    last_by_model = {}
    total_cost = 0.0

    for ts, model, prompt, completion, cost, tokens in rows:
        try:
            token_map = json.loads(tokens) if tokens else {}
        except ValueError:
            token_map = {}
        cached = token_map.get('cached_tokens', 0) or 0
        entry = per_model[model]
        entry['calls'] += 1
        entry['prompt'] += prompt
        entry['cached'] += cached
        entry['cost'] += cost or 0.0
        total_cost += cost or 0.0

        key = bucket_gap(1e9)
        previous = last_by_model.get(model)
        if previous is not None:
            from datetime import datetime
            try:
                now = datetime.fromisoformat(ts.replace('Z', '+00:00')).timestamp()
                gap = now - previous
            except ValueError:
                gap = 1e9
            key = bucket_gap(gap)
            bucket = gaps[key]
            bucket['n'] += 1
            bucket['prompt'] += prompt
            bucket['cached'] += cached
        try:
            from datetime import datetime
            last_by_model[model] = datetime.fromisoformat(ts.replace('Z', '+00:00')).timestamp()
        except ValueError:
            pass

    ranked = sorted(per_model.items(), key=lambda kv: kv[1]['cost'], reverse=True)[: args.limit]
    print(f'{len(rows):,} calls, ${total_cost:,.2f} total\n')
    print(f"{'model':44s} {'calls':>6s} {'prompt':>12s} {'cache%':>7s} {'avg/call':>10s} {'cost':>9s} {'share':>6s}")
    for model, e in ranked:
        hit = 100 * e['cached'] / e['prompt'] if e['prompt'] else 0
        avg = e['prompt'] / e['calls'] if e['calls'] else 0
        share = 100 * e['cost'] / total_cost if total_cost else 0
        print(f'{model[:42]:44s} {e["calls"]:6d} {e["prompt"]:12,} {hit:6.1f}% {avg:10,.0f} ${e["cost"]:8.2f} {share:5.1f}%')

    print('\ncache rate vs idle gap since the previous call to the same model')
    print(f"{'gap':8s} {'calls':>7s} {'cache%':>8s}")
    for key in ('<60s', '1-3m', '3-10m', '>10m'):
        b = gaps.get(key)
        if b and b['n']:
            hit = 100 * b['cached'] / b['prompt'] if b['prompt'] else 0
            print(f'{key:8s} {b["n"]:7d} {hit:7.1f}%')
    print('\nA falling cache rate as the gap grows means upstream KV cache is being')
    print('evicted while the orchestrator waits on children — not a prompt-layout bug.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
