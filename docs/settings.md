# Settings

Open the settings from the indicator menu (**Settings…**), by right-clicking the indicator, or with
`gnome-extensions prefs claude-sessions@dhia-dbh.github.io`. Changes apply immediately.

The window has three pages, and the right-click menu opens each one directly:

- **Settings**: the options below.
- **Colours**: what each light, agent mark, usage bar and menu button means. The *needs you* light pulses
  as it does in the top bar (when Pulse when a session needs you is on, and the system's animations are).
- **About**: version, author and links.

| Group | Option | Default | What it does |
|-------|--------|---------|--------------|
| Sessions | Show idle sessions | off | Show sessions that haven't run a turn since they started |
| Sessions | Show finished sessions | on | Show sessions whose last turn has ended |
| Top bar | Show the agent marks | on | ✳ (Claude Code) or `>_` (Codex) before each agent's lights. Always shown when there are no sessions, so the menu stays reachable, and when both agents have sessions, so their lights can be told apart |
| Top bar | Show account names | on | Each account's name next to its light |
| Top bar | Pulse when a session needs you | on | Animate the light of an account with a waiting session |
| Top bar | Show usage limits in the top bar | on | Each account's 5h and weekly bars, stacked after its light (the menu always shows them). See [how-it-works.md](how-it-works.md#usage-limits) |
| Top bar | Hide when there are no sessions to show | off | Remove the indicator entirely when empty |
| Top bar | Position | Right | Left, center or right part of the top bar |
| Menu | Show what a waiting session is asking | on | The prompt text under a waiting session |
| Menu | Show when limits reset as a time of day | off | Each limit row says when it resets as a 24h time (“resets at 19:55”, with the weekday when a day or more away), and the time left on hover. Off, the other way round |
| Usage limits | Sections on the weekly bar | 7 | Small marks, half as tall as the bar, split the weekly bar in the menu into this many equal shares (1 to 7); the top bar has none. With 7, one per day: a day's use should take the fill back by one mark at most. 1 for no marks |
| Usage limits | Check them on a timer | off | Ask for the limits of every account with a session, idle ones too, every few minutes. The same switch is in the menu. Off, limits only update as sessions work. See [how-it-works.md](how-it-works.md#usage-limits) |
| Usage limits | Minutes between checks | 15 | How often the timer asks (5 to 1440 minutes) |
| Usage limits | Resume sessions when their limit resets | off | A session stopped by its usage limit carries on by itself once the limit resets. The alarm button in the menu does this for one session. See [how-it-works.md](how-it-works.md#resuming-after-a-usage-limit) |
| Claude Code accounts, Codex accounts | name / ↑ ↓ | — | Display name and order of each account ([accounts.md](accounts.md)) |
| Advanced | Background check interval | 10 s | How often to check for crashed sessions, Monitor scripts and background shells |
| Advanced | Codex limits check interval | 120 s | How often to ask Codex for the usage limits of accounts with a working session. Idle accounts are not asked; an account is asked once more when it stops working, and once when its first session opens if nothing is known yet |

Hidden sessions are counted in the menu ("2 hidden sessions"), so they aren't lost.

## In the menu

| Button | Where | What it does |
|--------|-------|--------------|
| ⟳ refresh | each account's header | Check the account's usage limits now. Says why in a notification if it can't |
| ⏰ alarm | a session stopped by its limit, and any session not working or waiting in an account with a limit used up | Resume the session when the limit resets. Lit (amber) while planned, and the session says when; press again to cancel |
| 👁 eye | each session | Mute the session: it no longer counts toward its account's top-bar light |
| Check usage limits every … min | under the sessions | Same as Check them on a timer |

The menu is at most half the screen tall. Each account gets the same share of it, and its sessions scroll
within it. An account that needs less leaves the rest to the others. With many accounts, the whole menu
scrolls. The switch and **Settings…** stay below it, always in reach.

All options are GSettings keys under `org.gnome.shell.extensions.claude-sessions`, and can also be set
from a script:

```sh
schemas=~/.local/share/gnome-shell/extensions/claude-sessions@dhia-dbh.github.io/schemas
gsettings --schemadir $schemas set org.gnome.shell.extensions.claude-sessions account-order "['work', 'personal']"
gsettings --schemadir $schemas set org.gnome.shell.extensions.claude-sessions account-names "{'work': 'Company', 'codex:work': 'Company'}"
```
