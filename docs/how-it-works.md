# How it works

```
claude / codex session ──hook event──▶ claude-status-hook ──writes──▶ ~/.cache/claude-status/<id>.json
                                                                      │ inotify
                                       GNOME Shell extension ◀────────┘  + periodic /proc sweep
```

## The hook (`bin/claude-status-hook`)

Claude Code and Codex run the hook on each event and pass the event as JSON on stdin. Codex runs it as
`claude-status-hook --agent codex`. The hook maps the event to a state:

| Claude Code event | Codex event | State |
|-------------------|-------------|-------|
| `SessionStart` | `SessionStart` | idle (after a compaction: unchanged) |
| `UserPromptSubmit`, `PostToolUse` | `UserPromptSubmit`, `PostToolUse` | working |
| `Notification` (permission prompt / question) | `PermissionRequest` | waiting |
| `StopFailure` with `error: rate_limit` | — | limited |
| `Stop` | `Stop` | done |
| — | `Interrupt` | idle |
| `SessionEnd` | `SessionEnd` | file removed |

Compacting a conversation also sends `SessionStart`, and Claude Code compacts a long one by itself once the
session has been left alone for about an hour. The session keeps the state it had, so a *done* one doesn't turn
into an *idle* one, which Settings may hide.

Codex has no usage-limit hook, so a Codex light never shows *limited*. For a Codex session, the waiting
message is the approval reason or the command it wants to run.

It writes `~/.cache/claude-status/<session id>.json` atomically (it writes to a temporary file, then
renames it). The file contains the agent (`claude` or `codex`; a file without it is Claude's), the
account id (see [accounts.md](accounts.md)), the state, the project (its folder, `root`, and that folder's
name; see below), the working directory, the waiting message, and the pid and start time of the `claude` or
`codex` process. The hook finds that process by walking up its own parent processes.

### The project's name

Agents change directory as they work, so a session isn't named after its working directory of the moment. The
name follows the project:

- It stays while the session moves about its project: into a subfolder (`shop/app` is still *shop*), or up out
  of it.
- It changes when the session enters another project. A project is a folder with a `.git`, or one that Claude
  Code or Codex was opened in before: both keep a list (`projects` in `.claude.json` and in Codex's
  `config.toml`), so there is none to maintain. A visit to a folder that is no project changes nothing.
- A folder that only holds projects names the session just until it enters one, so a session opened in your
  home folder takes the name of the project you send it to. That is the home folder and those above it, and
  any folder without a `.git` that holds two or more folders with projects you have opened.
- A session opened in a project's subfolder gets the project's name, and one in a git worktree or submodule
  the name of the repository it belongs to.

### Codex's daemon

Recent Codex versions (0.167 does; 0.144 and older run the session in the terminal's own `codex`) run
their threads in a shared daemon, `codex app-server --managed-daemon`, that the first `codex` starts, and
that keeps running after the terminals close. An editor's own `codex app-server` is not a daemon: it ends
with the editor, so the hook treats it like a terminal's `codex`. The hooks run under the daemon. So for a Codex thread, the
hook records the daemon as the session's *host* (`host`, `hoststart`). It also looks for the terminal's
`codex` process: one with the same Codex home and working directory that no other session has claimed. A
process the session already had stays its own. When more than one terminal fits, or none does, the pid is 0.
Then clicking the session can't raise its terminal, and resuming can't type into it.

Codex also runs a background agent of its own after some sessions start: the memories agent, in
`$CODEX_HOME/memories`. It keeps no transcript and never sends `Stop` or `SessionEnd`. The hook skips every
Codex thread without a transcript, so these agents don't show.

## The extension (`extension.js`)

- **Watching.** A `Gio.FileMonitor` on the status directory triggers a refresh, so a state change
  appears as soon as the hook writes it. Bursts of events are combined into one refresh (100 ms).
- **Asynchronous.** An extension runs inside GNOME Shell, on the thread that draws the desktop, so the extension never
  waits there for a file or a program. It reads files (status, limits and `/proc`) asynchronously and runs the
  limits checks as separate processes. One sweep and one limits check run at a time, each behind a semaphore; whatever asks
  meanwhile shares the next one. A limits check that hangs is ended after 60 s per account. Turning the extension
  off cancels the reads under way.
- **Sweep.** On a timer (Settings → Background check interval), the extension also checks what no hook
  reports:
  - A session whose process no longer exists has crashed or been killed. The extension deletes its file.
    The pid's start time is checked too, because pids get reused.
  - A Codex thread hosted by the daemon is gone once the daemon no longer has it loaded (its transcript
    and writer lock are no longer open in `/proc/<daemon>/fd`), or once its terminal's `codex` exits. When
    the hook found the terminal, closing it removes the session at once. Otherwise the session goes when
    the daemon unloads the thread, about a minute after its last terminal closes. Codex then also sends
    `SessionEnd`. Resuming a thread keeps its id, so it is still one session.
  - A done or idle Claude session that still has a Monitor script running shows as *monitor* (purple). If it has
    a background Bash command, it shows as *shell* (blue). The extension finds these by looking for
    `shell-snapshots` child processes of `claude` in `/proc`. A Monitor's stdout is a socket.
- **Lights.** Each account's light shows the most urgent state among its unmuted sessions. From most to
  least urgent: limited, waiting, working, monitor, shell, done, idle. The top bar shows one group per
  agent with sessions: its mark (✳ Claude Code, `>_` Codex), then its accounts' lights. The menu has one
  section per agent, each with its accounts and their sessions.
- **Raising a terminal.** Clicking a session walks up from the `claude` process to the first ancestor
  that owns a window. If a terminal process owns several windows, `WINDOWID` picks the right one. For a
  background Claude session, the extension asks `claude agents --json` for the job id. It then raises a
  terminal already running `claude attach <id>`, or opens a new one. The menu closes before the window is
  raised: Pop Shell ignores focus changes while a menu is open, and wouldn't draw its outline around the window.
- **Muting.** Muting a session creates an empty file, `~/.cache/claude-status/muted/<session id>`.
- **Fitting the menu.** The menu is at most half the screen tall. The timer switch and **Settings…** sit
  below the part that scrolls, so they stay in reach. Each account's header and limit bars stay put, and
  its sessions are in a list of their own. The lists share the height that is left equally. A list that
  needs less leaves the rest to the others, and the one that needs more scrolls. Each list keeps room for
  two sessions. When the accounts need more than half the screen even then, the whole menu scrolls too.
- **Right-click.** A right click on the indicator opens a second menu with the settings window's pages.
  The window opens on the page asked for, or switches to it if it is already open (the extension sets
  the `prefs-page` key, which `prefs.js` reads and clears).

## Usage limits

Neither CLI has a hook for its usage limits, so they come from elsewhere and are written to
`~/.cache/claude-status/limits/<agent>-<account>.json` (each window's length, % used and reset time):

- **Claude Code** sends `rate_limits` (5-hour and 7-day) only to its
  [status line](https://code.claude.com/docs/en/statusline). `install.sh` sets `bin/claude-status-line` as
  each account's status line. It records the limits and prints nothing, or runs the status line the
  account already had and prints its output. Limits only move while a session works, so it records them
  only then, and once more when the session stops, to catch what its last turn used. An idle session's
  status line does nothing. Claude sends limits only to Pro / Max subscribers and only
  after a session's first response, so an account's limits are as recent as its last active session.
  Older than 15 minutes, the menu says how old they are.
- **Codex** answers `account/rateLimits/read` from `codex app-server` without a session or a terminal.
  Limits only move while a session works, so the extension runs `bin/codex-limits` only for the accounts
  with a working Codex session (every 2 minutes by default, Settings → Codex limits check interval), once
  more when an account's sessions stop working, to catch what the last turn used, and once when an
  account with no limits known yet opens a session. Accounts without sessions are never asked. Codex's windows depend on the plan: 5h and weekly
  on paid plans, one monthly window on the free plan.

On demand, both are asked directly. This happens when you press an account's refresh button, and, with
the timer on (Settings → Check them on a timer, or the switch in the menu), for every account with a
session every 15 minutes:

- **Claude Code**: `bin/claude-limits` asks Anthropic for the account's usage, as `/usage` does
  (`GET https://api.anthropic.com/api/oauth/usage`), with the login Claude Code keeps in
  `<config dir>/.credentials.json`. The token goes to `curl` on stdin, never on its command line. A login
  whose token has expired is skipped: Claude Code renews it the next time a session runs, and renewing it
  here could race with that.
- **Codex**: `bin/codex-limits`, as above.

A refresh button that fails says why in a notification (not signed in, login expired, network error).
The timer fails silently and tries again next time.

A window whose reset time has passed counts as unused until new values arrive. Limits show only for
accounts with open sessions: in the menu, a bar per window under the account; in the top bar (Settings →
Show usage limits in the top bar), the shortest and longest window (5h over weekly) stacked after the
account's light. A bar empties as the limit is used; it is white, and amber with 20 % or less left.
The weekly bar in the menu has small marks splitting it into equal shares (Settings → Sections on the weekly bar,
7 by default: a day each), half as tall as the bar so they don't cut it in two. If a day's use takes the
fill back past more than one mark, that day used more than its share of the week.

## Resuming after a usage limit

A session's resume is planned in `~/.cache/claude-status/resume/<session id>.json`: when (`at`), when it
was decided (`made`), and whether the setting did it (`auto`) rather than the alarm button.
`claude-resume plan` writes it. It asks for fresh limits (`claude-limits` or `codex-limits`), takes the
most used window as the one that stopped the session, and plans for a minute after that window resets.
When no window resets later, it plans for half an hour later.

Plans are made in three ways:

- **The alarm button** in the menu plans one session. Pressed again, it cancels the plan (`at` is set to 0).
- **The `StopFailure` hook.** `install.sh` adds `bin/claude-resume` as a second `rate_limit` hook for Claude
  Code, with `asyncRewake`, so Claude Code runs it in the background and doesn't wait for it. With
  Settings → Resume sessions when their limit resets on, the hook plans the resume itself. It needs no
  extension, so it works while the screen is locked (GNOME turns extensions off then).
- **The extension**, with the setting on, plans any limited session that has no plan 30 seconds after it
  stopped: sessions started before the hook was wired. Codex sessions never show as limited (Codex has
  no usage-limit hook), so the setting doesn't see them stop. Use the alarm button instead: it shows on
  the sessions of an account whose limit is used up.

Then, when the planned time comes:

- **Claude Code**, through the hook. The hook waits while the session stays stopped on its limit. When the
  time comes, it exits with code 2. Claude Code then wakes the session with the hook's message: *The
  usage limit that stopped this session has reset. Carry on with the task you were doing when it
  stopped.* The session then picks up its task again. The hook never holds up `claude -p`, which would
  wait for it.
- **Everything else**, through the terminal. The extension types `continue` and <kbd>Enter</kbd> into
  the session's terminal. This covers Codex, which has no usage-limit hook, and Claude sessions without
  the hook, or whose hook hasn't woken them a minute after the time. A session in tmux gets the keys
  through `tmux send-keys`. Otherwise the extension raises the session's terminal window, as clicking
  the session does, and types on a virtual keyboard. Then it gives the focus back to the window that had
  it. It waits while you hold a modifier key or a dialog is open, and tries again on the next sweep. A
  notification says when a session was resumed, or why it couldn't be.

A plan is dropped when the session does anything else first (you prompt it, or it ends), and when it
can't be carried out. Nothing is typed into a session that is working or waiting for you.

## Files

| Path | Purpose |
|------|---------|
| `extension.js` | top-bar indicator and menu |
| `prefs.js` | settings window (GTK 4 + libadwaita) |
| `schemas/` | GSettings schema |
| `stylesheet.css` | light colours |
| `bin/claude-status-hook` | the Claude Code and Codex hook |
| `bin/claude-status-line` | Claude Code status line that records usage limits |
| `bin/claude-limits` | asks Anthropic for Claude accounts' usage limits (refresh button, timer) |
| `bin/codex-limits` | asks Codex for its accounts' usage limits |
| `bin/claude-resume` | plans a resume, and the `StopFailure` hook that wakes a Claude session |
| `install.sh` | installer |
