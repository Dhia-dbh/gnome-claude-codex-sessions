<div align="center">

<img src="docs/header.svg" alt="Claude &amp; Codex Sessions: each Claude and Codex session, at a glance" width="100%">

[![Release](https://img.shields.io/github/v/release/Dhia-dbh/gnome-claude-codex-sessions?sort=semver&color=d97757)](https://github.com/Dhia-dbh/gnome-claude-codex-sessions/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-2ec27e)](LICENSE)
[![GNOME Shell 42–51](https://img.shields.io/badge/GNOME%20Shell-42–51-4a86cf?logo=gnome&logoColor=white)](https://extensions.gnome.org/)
[![Claude Code](https://img.shields.io/badge/Claude%20Code-hooks-d97757)](https://docs.claude.com/en/docs/claude-code/hooks)
[![Release workflow](https://img.shields.io/github/actions/workflow/status/Dhia-dbh/gnome-claude-codex-sessions/release.yml?label=build)](https://github.com/Dhia-dbh/gnome-claude-codex-sessions/actions/workflows/release.yml)
[![Tests on GNOME 42–51](https://img.shields.io/github/actions/workflow/status/Dhia-dbh/gnome-claude-codex-sessions/test.yml?label=GNOME%2042%E2%80%9351%20tests)](https://github.com/Dhia-dbh/gnome-claude-codex-sessions/actions/workflows/test.yml)

</div>

# Claude & Codex Sessions

A GNOME Shell extension that shows what every [Claude Code](https://claude.com/claude-code) and
[Codex](https://developers.openai.com/codex) session on your computer is doing, right in the top bar,
across several accounts of each at once. It runs on GNOME Shell 42 to 51, on X11 and Wayland, so on
Ubuntu, Debian, Fedora, Arch and the other distributions that ship GNOME.

https://github.com/user-attachments/assets/fb728d95-c988-45c1-8588-ae6784870502

<p align="center">
  <img src="docs/screenshots/panel.png" alt="The top bar: the Claude Code mark, a light and two limit bars for the Personal and Work accounts, then the Codex mark and its account" width="600">
</p>

Each account gets one light, coloured by its most urgent session, and two bars for its 5-hour and weekly
usage limits. Above: a Personal session is working (amber), Work and Codex are done (green).

<p align="center">
  <img src="docs/screenshots/menu.png" alt="The menu: Claude Code and Codex sections, each account with its 5h and weekly limit bars and its sessions, a switch to check limits every 15 minutes, and Settings" width="520">
</p>

Click the indicator for every session, split by agent and then by account, with each account's limits
and when they reset.

## Features

- **One light per account**, coloured by its most urgent session: you see at a glance when a session
  needs you, hit its usage limit, is still working, or is done.
- **Claude Code and Codex side by side.** Each agent with open sessions gets its mark in the top bar
  (✳ Claude Code, `>_` Codex) followed by its accounts' lights. The menu is split by agent, then by
  account (work, personal, …). The colours mean the same thing for both.
- **Usage limits per account.** Bars that empty as the 5-hour and weekly limits are used, with the time
  until each resets, under every account in the menu, and (optional) stacked after its light in the top
  bar. In the menu, small marks split the weekly bar into a share per day (1 to 7 shares, in the
  settings), so a day that eats more than its share shows. Only accounts with open sessions show them.
  A button by each account checks them now, and a switch in the menu checks them on a timer (every
  15 minutes by default).
- **Resume after a usage limit.** A session stopped by its limit can carry on by itself once the limit
  resets (see [below](#resume-after-a-usage-limit)).
- **Click a session** in the menu to raise its terminal. Background sessions (`claude --bg`) open in a
  terminal attached to them.
- **Mute** a session (eye icon) to keep it out of the top-bar light.
- **Fits in half the screen.** Each account gets the same share of the menu, and its sessions scroll
  within it. With many accounts the whole menu scrolls; the settings stay in reach below it.
- **Right-click the indicator** for the settings window's pages: Settings, Colours (what each light and
  mark means) and About.
- **Rename and reorder accounts**, and choose which states are shown, in the settings window.
- **Instant updates**: Claude Code and Codex hooks write each session's state, and the extension watches
  them.

| Light | Meaning |
|-------|---------|
| 🔴 red, outlined | hit its usage limit (the turn was cut off, or wound down, by a usage limit) |
| 🔴 red, pulsing | needs you (permission prompt or question) |
| 🟠 amber | working |
| 🟣 purple | turn ended, a Monitor script is still running |
| 🔵 blue | turn ended, a background Bash command is still running |
| 🟢 green | done |
| ⚪ grey | idle |
| ◯ hollow ring | every session of the account is muted |

## Resume after a usage limit

When a session hits its limit, its light turns red and outlined, and the menu says when the limit resets.
Press the alarm button next to the session (it lights up amber) and walk away:

<p align="center">
  <img src="docs/screenshots/usage-limit.png" alt="The menu: the Personal account at 0% of its 5-hour limit, its webapp session hit its usage limit and resumes in 60 minutes, with the alarm button lit" width="600">
</p>

Once the limit resets, the session carries on by itself: its hook wakes it, or `continue` is typed in its
terminal, and a notification says so.

<p align="center">
  <img src="docs/screenshots/resumed.png" alt="A Claude Code session that hit its usage limit, then continue typed in its terminal and the session editing again" width="600">
</p>

To do this for every session, turn on **Resume sessions when their limit resets** in the settings.
[How it works](docs/how-it-works.md#resuming-after-a-usage-limit).

## Requirements

| | |
|---|---|
| **Version** | 1.3.0 ([changelog](https://github.com/Dhia-dbh/gnome-claude-codex-sessions/releases)) |
| **GNOME Shell** | 42 to 51, on X11 and Wayland ([tested on](docs/testing.md) Ubuntu, Debian, Fedora and Arch) |
| **Claude Code** | with hooks (`StopFailure` for the usage-limit light and resuming) |
| **Codex CLI** | optional, with hooks (on by default; trust them once with `/hooks`); tested with 0.136 to 0.177 |
| **Tools** | `jq`, `curl`, `glib-compile-schemas` |
| **License** | MIT |

The project was called *Claude Sessions* until it learned about Codex. Its settings schema and cache directory
keep that name, so settings carry on unchanged. Up to version 1.3 the extension id was `claude-sessions@dhia.local`;
it is now `claude-sessions@dhia-dbh.github.io`, as extensions.gnome.org asks for a namespace its author owns.
`install.sh` removes the old one.

## Supported GNOME versions and distributions

Any distribution with GNOME Shell 42 or later works. The extension is tested on each GNOME Shell release
from 42 to 51, each on a distribution that ships it, by running that distribution's own GNOME Shell with the
extension in a container ([how](docs/testing.md)):

| GNOME Shell | Tested on | Also covers | Zip to install |
|---|---|---|---|
| 42 | Ubuntu 22.04 | Pop!_OS 22.04 | `gnome42-44` |
| 43 | Debian 12 | | `gnome42-44` |
| 44 | Fedora 38 | | `gnome42-44` |
| 45 | Fedora 39 | | `gnome45-51` |
| 46 | Ubuntu 24.04 LTS | | `gnome45-51` |
| 47 | Fedora 41 | | `gnome45-51` |
| 48 | Debian 13 | Fedora 42 | `gnome45-51` |
| 49 | Fedora 43 | Ubuntu 25.10 | `gnome45-51` |
| 50 | Fedora 44, Ubuntu 26.04 LTS | | `gnome45-51` |
| 51 | Arch Linux | Manjaro, EndeavourOS (rolling releases follow the newest GNOME) | `gnome45-51` |

Check yours with `gnome-shell --version`. Installing from a clone with `install.sh` picks the right build by
itself.

Both X11 and Wayland sessions are supported. Clicking a session to bring up its terminal and typing `continue`
when a limit resets act on real terminal windows, which the container tests can't open: these were tried on
GNOME 42 (X11).

**Other desktops** (KDE Plasma, COSMIC (Pop!_OS 24.04), Xfce, Cinnamon (Linux Mint), Hyprland, Sway) don't
run GNOME Shell extensions, so the top-bar lights aren't available there. The hooks in `bin/` work on any desktop and write plain JSON files
to `~/.cache/claude-status/`, which another front end could show.

## Install

Grab the zip for your GNOME Shell (`gnome-shell --version`) from the
[latest release](https://github.com/Dhia-dbh/gnome-claude-codex-sessions/releases/latest):
`…gnome45-51…` for GNOME 45 and later (Ubuntu 24.04 and later, Debian 13, Fedora 39 and later, Arch), or
`…gnome42-44…` for GNOME 42 to 44 (Ubuntu 22.04, Pop!_OS 22.04, Debian 12, Fedora 36 to 38).

```sh
gnome-extensions install claude-sessions@dhia-dbh.github.io.gnome45-51.shell-extension.zip
bash ~/.local/share/gnome-shell/extensions/claude-sessions@dhia-dbh.github.io/install.sh
```

or clone the repository:

```sh
git clone https://github.com/Dhia-dbh/gnome-claude-codex-sessions.git ~/src/gnome-claude-codex-sessions
cd ~/src/gnome-claude-codex-sessions
./install.sh
```

`install.sh` builds the extension for your GNOME Shell (`tools/build.py`), links it and the hook into place, and adds the
hook to the `settings.json` of every Claude account (`~/.claude` and `~/.claude-*`) and to the
`hooks.json` of every Codex home (`~/.codex` and `~/.codex-*`) it finds. In Codex, run `/hooks` once and
trust the new hooks: Codex skips hooks you haven't reviewed. Then
restart GNOME Shell (X11: <kbd>Alt</kbd>+<kbd>F2</kbd>, `r`; Wayland: log out and in) and run:

```sh
gnome-extensions enable claude-sessions@dhia-dbh.github.io
```

See [docs/installation.md](docs/installation.md) for manual setup and uninstalling.

## Multiple accounts

Each account gets its own directory: `~/.claude-<name>` for Claude Code, `~/.codex-<name>` for Codex.
The extension shows `<name>` as the account. Plain `claude` and `codex` use `~/.claude` and `~/.codex`
(**default**). Replace `work` and `personal` below with your own names.

**1. Create one directory per account:**

```sh
mkdir -p ~/.claude-work ~/.claude-personal ~/.codex-work ~/.codex-personal
```

**2. Add an alias per account** to `~/.zshrc` (bash: `~/.bashrc`), then reload it:

```sh
cat >> ~/.zshrc <<'EOF'
alias claude-work='CLAUDE_CONFIG_DIR=~/.claude-work claude'
alias claude-personal='CLAUDE_CONFIG_DIR=~/.claude-personal claude'
alias codex-work='CODEX_HOME=~/.codex-work codex'
alias codex-personal='CODEX_HOME=~/.codex-personal codex'
EOF
source ~/.zshrc
```

**3. Add the hooks to the new directories** (safe to run again whenever you add an account):

```sh
bash ~/.local/share/gnome-shell/extensions/claude-sessions@dhia-dbh.github.io/install.sh
```

**4. Sign in to each account, and trust the hooks in each Codex account:**

```sh
claude-work            # sign in when asked (or type /login)
claude-personal
codex-work login
codex-work             # trust the hooks when asked (or type /hooks)
codex-personal login
codex-personal
```

Always start sessions with these aliases. A session started without its variable counts as **default**.
[docs/accounts.md](docs/accounts.md) explains the detection in full.

## Settings

Open them from the menu (**Settings…**), by right-clicking the indicator, or with
`gnome-extensions prefs claude-sessions@dhia-dbh.github.io`. The window has three pages: **Settings**,
**Colours** (what each light, mark and bar means) and **About**. Every option is described in
[docs/settings.md](docs/settings.md).

<details open>
<summary>The Settings page: sessions, top bar, menu, usage limits, accounts and advanced options</summary>

<p align="center">
  <img src="docs/screenshots/settings.png" alt="The Settings page: Sessions, Top bar, Menu, Usage limits (weekly bar sections, check on a timer, resume when the limit resets), Claude Code accounts, Codex accounts and Advanced" width="560">
</p>

</details>

## Documentation

- [Installation](docs/installation.md)
- [Testing on every GNOME Shell](docs/testing.md)
- [Accounts: how they are detected](docs/accounts.md)
- [Settings](docs/settings.md)
- [How it works](docs/how-it-works.md)

## Contributing

Issues and pull requests are welcome. To release a new version, see
[Releasing](docs/installation.md#releasing-maintainers).

## License

[MIT](LICENSE) © 2026 [Dhia Ben Hamouda](https://github.com/Dhia-dbh). You may use, modify and sell this
software, as long as the copyright notice and license text are kept in copies of it.

<sub>Not affiliated with Anthropic. Claude and Claude Code are trademarks of Anthropic.</sub>
