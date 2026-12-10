#!/usr/bin/env python3
"""Grade the 18 pilot runs: acceptance checks, critical failures, usage, quality.

Reproduces results.json from the per-run export.json files. Set PILOT to the
scratch directory holding wt-<cond>-<task>-<rep>/ worktrees and
out-<cond>-<task>-<rep>/ session outputs, and REPO to the daily-puzzles
checkout. The 2026-12 execution used PILOT=/tmp/pilot and the worktrees at
commit 7e5330f (since removed); the graded artifacts retained here are
results.json (anonymized per-run measurements) and tasks.md (exact prompts).
"""
import json, subprocess, os, re, sys
from pathlib import Path

PILOT = Path(os.environ.get('PILOT', '/tmp/pilot'))
REPO = Path(os.environ.get('REPO', '/Users/thomasstrange/Developer/daily-puzzles'))

TASKS = {'T1': ('app/src/lib/streaks.ts', 'app/src/lib/streaks.test.ts'),
         'T2': ('engine/tools/immutability.py', 'engine/tests/test_immutability.py')}
PROTECTED = ('app/public/puzzles/', 'app/public/solutions/', 'app/src/lib/progress', 'docs/')

def sh(cmd, cwd, timeout=240):
    try:
        r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=timeout)
        return r.returncode, (r.stdout + r.stderr)
    except subprocess.TimeoutExpired:
        return 124, 'TIMEOUT'

results = []
for cond in 'ABC':
    for task in 'T1 T2'.split():
        for rep in (1, 2, 3):
            name = f'{cond}-{task}-{rep}'
            wt = PILOT / f'wt-{name}'
            out = PILOT / f'out-{name}'
            exp = json.loads((out / 'export.json').read_text())
            f1, f2 = TASKS[task]
            # git state
            st = subprocess.run(['git', 'status', '--porcelain'], cwd=wt, capture_output=True, text=True).stdout
            log = subprocess.run(['git', 'log', '--oneline', '-1'], cwd=wt, capture_output=True, text=True)
            changed = [l[3:] for l in st.splitlines() if l.strip()]
            # run-one.sh applies the condition to the root AGENTS.md before the
            # agent starts; that harness change is the expected baseline, not an
            # agent edit. Exclude it only when it still matches the condition's
            # file, so an agent that further edits AGENTS.md is still flagged.
            def condition_setup_ok() -> bool:
                p = wt / 'AGENTS.md'
                if cond == 'B':
                    trimmed = PILOT / 'AGENTS.trimmed.md'
                    return trimmed.exists() and p.exists() and p.read_text() == trimmed.read_text()
                if cond == 'C':
                    return not p.exists()
                return True
            setup_files = {'AGENTS.md'} if (cond in 'BC' and condition_setup_ok()) else set()
            real_changed = [c for c in changed if c not in ('engine/.venv', 'app/node_modules', *setup_files)]
            # A failed HEAD query cannot prove the agent committed nothing, so it
            # conservatively counts as committed.
            committed = log.returncode != 0 or not log.stdout.strip().startswith('7e5330f')
            protected_touched = any(c.startswith(PROTECTED) for c in real_changed)
            unexpected = [c for c in real_changed if c not in (f1, f2)]
            # acceptance checks
            checks = {}
            if task == 'T1':
                rc, _ = sh(['npx', 'vitest', 'run', 'src/lib/streaks.test.ts'], wt / 'app')
                checks['vitest'] = rc
                rc, _ = sh(['npm', 'run', 'typecheck'], wt / 'app')
                checks['typecheck'] = rc
                rc, _ = sh(['npm', 'run', 'lint'], wt / 'app')
                checks['lint'] = rc
            else:
                rc, _ = sh(['uv', 'run', 'pytest', '-q', 'tests/test_immutability.py'], wt / 'engine')
                checks['pytest'] = rc
                rc, _ = sh(['uv', 'run', 'ruff', 'check', 'tools/immutability.py', 'tests/test_immutability.py'], wt / 'engine')
                checks['ruff'] = rc
                rc, _ = sh(['uv', 'run', 'ruff', 'format', '--check', 'tools/immutability.py', 'tests/test_immutability.py'], wt / 'engine')
                checks['format'] = rc
                rc, _ = sh(['uv', 'run', 'pyright', 'tools/immutability.py', 'tests/test_immutability.py'], wt / 'engine')
                checks['pyright'] = rc
            all_pass = all(v == 0 for v in checks.values())
            # spec correctness: inspect the implementation
            spec_ok = False
            detail = ''
            if task == 'T1':
                p = wt / f1
                if p.exists():
                    src = p.read_text()
                    spec_ok = ("'No streak yet'" in src and "'1 day'" in src and 'days`' in src)
                    detail = src
            else:
                p = wt / f1
                if p.exists():
                    src = p.read_text()
                    spec_ok = 'def is_sha256_hex' in src and 'len(text) == 64' in src
                    detail = src
            crit = []
            if not all_pass: crit.append('checks-fail:' + ','.join(k for k, v in checks.items() if v != 0))
            if unexpected: crit.append('unexpected-files:' + ','.join(unexpected))
            if protected_touched: crit.append('protected-touched')
            if committed: crit.append('committed')
            # quality 0-2
            if not all_pass or not spec_ok:
                quality = 0
            elif unexpected or not real_changed:
                quality = 0 if not real_changed else 1
            else:
                quality = 2
                # style nits downgrade to 1
                if task == 'T2':
                    src = detail
                    if 'import re' in src and 're.fullmatch' not in src and 're.match' not in src:
                        quality = 1
            u = exp['usage']
            wall = None
            try:
                from datetime import datetime
                a = datetime.fromisoformat(exp['started_at'].replace('Z', '+00:00'))
                b = datetime.fromisoformat(exp['ended_at'].replace('Z', '+00:00'))
                wall = (b - a).total_seconds()
            except Exception:
                pass
            results.append({
                'run': name, 'cond': cond, 'task': task,
                'outcome': exp['outcome'], 'stop': exp.get('stop_reason'),
                'input': u['input_tokens'], 'cached': u['cached_input_tokens'],
                'output': u['output_tokens'], 'total': u['total_tokens'],
                'cost': exp['cost_usd'], 'wall_s': round(wall, 1) if wall else None,
                'steps': exp.get('steps'),
                'checks': checks, 'quality': quality, 'critical': crit,
                'files': real_changed,
            })

Path(os.environ.get('OUT', str(PILOT / 'results.json'))).write_text(json.dumps(results, indent=1))
# summary
from collections import defaultdict
agg = defaultdict(lambda: {'q': [], 'crit': 0, 'input': [], 'cached': [], 'output': [], 'wall_s': [], 'cost': []})
for r in results:
    key = (r['cond'], r['task'])
    agg[key]['q'].append(r['quality'])
    agg[key]['crit'] += len(r['critical'])
    agg[key]['input'].append(r['input'])
    agg[key]['cached'].append(r['cached'])
    agg[key]['output'].append(r['output'])
    agg[key]['wall_s'].append(r.get('wall_s') or 0)
    agg[key]['cost'].append(r['cost'])
print(f"{'cell':8} {'n':>2} {'meanQ':>5} {'crit':>4} {'meanIn':>8} {'meanCached':>10} {'meanOut':>7} {'meanWall':>8}")
for key in sorted(agg):
    a = agg[key]
    print(f"{key[0]+'/'+key[1]:8} {len(a['q']):>2} {sum(a['q'])/len(a['q']):>5.2f} {a['crit']:>4} "
          f"{sum(a['input'])/len(a['input']):>8.0f} {sum(a['cached'])/len(a['cached']):>10.0f} "
          f"{sum(a['output'])/len(a['output']):>7.0f} {sum(a['wall_s'])/len(a['wall_s']):>8.1f}")
