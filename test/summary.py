#!/usr/bin/env python3
"""Sums up test/results/<target>/ as test/results/summary.md: per target, the GNOME Shell, the build used, whether
the extension came up (state, indicator, menu, settings window), whether its asynchronous updates hold (async.txt, dead.txt), and whether a clicked session's window is raised and gets what is typed (raise.txt, typed.txt) and any JavaScript errors it logged; and a contact
sheet of the screenshots, test/results/sheet.png (Pillow, when installed). Usage: summary.py target..."""
import json, os, re, sys

RES = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'results')
STATES = {1: 'ENABLED', 2: 'DISABLED', 3: 'ERROR', 4: 'OUT OF DATE', 5: 'DOWNLOADING', 6: 'INITIALIZED',
          7: 'DISABLING', 8: 'ENABLING'}

def read(target, name):
    try:
        return open(os.path.join(RES, target, name), errors='replace').read()
    except OSError:
        return ''

rows, shots = [], []
for t in sys.argv[1:]:
    version = read(t, 'version.txt').splitlines()
    shell = version[0].replace('GNOME Shell ', '') if version else '?'
    build = version[2] if len(version) > 2 else '?'
    failed = read(t, 'failed').strip()
    try:
        st = json.loads(read(t, 'state.json') or 'null') or {}
    except ValueError:
        st = {'error': read(t, 'state.json').strip()}
    state = STATES.get(st.get('state'), str(st.get('state'))) if st else '—'
    logs = read(t, 'shell.log') + read(t, 'session.log') + read(t, 'prefs.log')
    ours = [l.strip() for l in logs.splitlines()
            if re.search(r'claude-sessions|claude_sessions|extension\.js|prefs\.js', l) and re.search(r'(?i)error|warning|exception|deprecat', l)]
    prefs = os.path.exists(os.path.join(RES, t, 'prefs.png'))
    menu = read(t, 'menu.txt').strip() == 'ok'
    cycle = read(t, 'cycle.txt').split('\n')[:-1]
    cycled = len(cycle) == 3 and all(l.endswith(': ok') for l in cycle)
    single = read(t, 'async.txt').split('\n')[:2] == ['single: ok', 'midsweep: ok']
    dead = read(t, 'dead.txt').splitlines()
    single = single and dead[:1] == ['dead: test-0 test-1 test-2 test-4'] and 'test-3.json' not in dead
    raised = read(t, 'raise.txt').strip() == 'raise: ok' and read(t, 'typed.txt') == 'continue'
    ok = raised and not failed and cycled and single and state == 'ENABLED' and st.get('indicator') and menu and not any('rror' in l for l in ours)
    rows.append((t, shell, build, failed or state, '✅' if st.get('indicator') else '❌', '✅' if menu else '❌',
                 '✅' if cycled else '❌', '✅' if single else '❌', '✅' if raised else '❌', '📷' if prefs else '—', len(ours), '✅' if ok else '❌'))
    if ours:
        open(os.path.join(RES, t, 'our-messages.txt'), 'w').write('\n'.join(ours) + '\n')
    shots.append((t, shell, [os.path.join(RES, t, f) for f in ('menu.png', 'prefs.png')]))

lines = ['| Target | GNOME Shell | Build | Extension | Top-bar button | Menu | Off and on | Async | Click | Settings window | Messages | Pass |',
         '|---|---|---|---|---|---|---|---|---|---|---|---|']
lines += ['| ' + ' | '.join(str(c) for c in r) + ' |' for r in rows]
open(os.path.join(RES, 'summary.md'), 'w').write('\n'.join(lines) + '\n')
print('\n'.join(lines))

try:
    from PIL import Image, ImageDraw
except ImportError:
    sys.exit(0)
W = 800
sheet = Image.new('RGB', (W * 2, (W * 9 // 16 + 30) * len(shots)), (30, 30, 30))
d = ImageDraw.Draw(sheet)
for i, (t, shell, files) in enumerate(shots):
    y = i * (W * 9 // 16 + 30)
    d.text((10, y + 8), f'{t}  (GNOME {shell})', fill=(255, 255, 0))
    for j, f in enumerate(files):
        if os.path.exists(f):
            im = Image.open(f).convert('RGB')
            im.thumbnail((W, W * 9 // 16))
            sheet.paste(im, (j * W, y + 30))
sheet.save(os.path.join(RES, 'sheet.png'))
