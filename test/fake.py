#!/usr/bin/env python3
"""Fake Claude Code and Codex sessions for the tests: a sleeping process for each (the extension drops sessions
whose process is gone) and the status and limits files the hooks would write for it."""
import json, os, subprocess, time

DIR = os.path.expanduser('~/.cache/claude-status')
os.makedirs(os.path.join(DIR, 'limits'), exist_ok=True)
now = int(time.time())

def pidstart(pid):
    return int(open(f'/proc/{pid}/stat').read().rsplit(')', 1)[1].split()[19])

SESSIONS = [   # (agent, account, state, project, message)
    ('claude', 'personal', 'working', 'webapp', ''),
    ('claude', 'personal', 'limited', 'blog', ''),
    ('claude', 'work', 'waiting', 'api', 'Claude needs your permission to use Bash'),
    ('claude', 'work', 'done', 'infra', ''),
    ('codex', 'default', 'done', 'cli', ''),
]
for i, (agent, account, state, project, message) in enumerate(SESSIONS):
    p = subprocess.Popen(['sleep', '100000'], start_new_session=True)
    sid = f'test-{i}'
    json.dump(dict(session=sid, agent=agent, account=account, state=state, project=project, cwd=f'/home/tester/{project}',
                   message=message, pid=p.pid, pidstart=pidstart(p.pid), updated=now - 60 * i, started=now - 600),
              open(os.path.join(DIR, f'{sid}.json'), 'w'))
for agent, account, five, week in (('claude', 'personal', 100, 64), ('claude', 'work', 35, 52), ('codex', 'default', 18, 9)):
    json.dump(dict(agent=agent, account=account, updated=now, windows=[
        dict(minutes=300, used=five, resets_at=now + 3 * 3600), dict(minutes=10080, used=week, resets_at=now + 4 * 86400)]),
        open(os.path.join(DIR, 'limits', f'{agent}-{account}.json'), 'w'))
print('fake sessions written')
