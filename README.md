<div align="center">

<img src="docs/header.svg" alt="Claude &amp; Codex Sessions: each Claude and Codex session, at a glance" width="100%">

[![Release](https://img.shields.io/github/v/release/Dhia-dbh/gnome-claude-codex-sessions?sort=semver&color=d97757)](https://github.com/Dhia-dbh/gnome-claude-codex-sessions/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-2ec27e)](LICENSE)
[![GNOME Shell 42](https://img.shields.io/badge/GNOME%20Shell-42-4a86cf?logo=gnome&logoColor=white)](https://extensions.gnome.org/)
[![Claude Code](https://img.shields.io/badge/Claude%20Code-hooks-d97757)](https://docs.claude.com/en/docs/claude-code/hooks)
[![Release workflow](https://img.shields.io/github/actions/workflow/status/Dhia-dbh/gnome-claude-codex-sessions/release.yml?label=build)](https://github.com/Dhia-dbh/gnome-claude-codex-sessions/actions/workflows/release.yml)

</div>

# Claude & Codex Sessions

A GNOME Shell extension that shows what every [Claude Code](https://claude.com/claude-code) and
[Codex](https://developers.openai.com/codex) session on your computer is doing, right in the top bar —
across several accounts of each at once.

<p align="center">
  <img src="docs/screenshots/menu.png" alt="The menu: sessions grouped by account, with state, age and a mute toggle" width="500">
</p>

- **One light per account**, coloured by its most urgent session: you see at a glance when a session
  needs you, hit its usage limit, is still working, or is done.
- **Claude Code and Codex side by side.** Each agent with open sessions gets its mark in the top bar
  (✳ Claude Code, `>_` Codex) followed by its accounts' lights. The menu is split by agent, then by
  account (work, personal, …). The colours mean the same thing for both.
- **Usage limits per account.** Bars that empty as the 5-hour and weekly limits are used, with the time
  until each resets, under every account in the menu, and (optional) stacked after its light in the top
  bar. In the menu, small marks split the weekly bar into a share per day (1 to 7 shares, in the settings), so a day
  that eats more than its share shows. Only accounts with open sessions show them. A button by each account checks them now, and a switch
  in the menu checks them on a timer (every 15 minutes by default).
- **Resume after a usage limit.** A session stopped by its limit can carry on by itself once the limit
  resets: its hook wakes it, or `continue` is typed in its terminal. On for every session in the settings,
  or for one with the alarm button next to it.
- **Click a session** in the menu to raise its terminal. Background sessions (`claude --bg`) open in a
  terminal attached to them.
- **Mute** a session (eye icon) to keep it out of the top-bar light.
- **Fits in half the screen.** Each account gets the same share of the menu, and its sessions scroll
  within it. With many accounts the whole menu scrolls; the settings stay in reach below it.
- **Right-click the indicator** for the settings window's pages: Settings, Colours (what each light and
  mark means) and About.
- **Rename and reorder accounts**, and choose which states are shown, in the settings window.
- **Instant updates**: Claude Code hooks write each session's state, and the extension watches them.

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

## Requirements

| | |
|---|---|
| **Version** | 1.2.0 ([changelog](https://github.com/Dhia-dbh/gnome-claude-codex-sessions/releases)) |
| **GNOME Shell** | 42 (tested on Pop!_OS 22.04, X11) |
| **Claude Code** | with hooks (`StopFailure` for the usage-limit light and resuming) |
| **Codex CLI** | optional, with hooks (on by default; trust them once with `/hooks`); tested with 0.136 to 0.177 |
| **Tools** | `jq`, `curl`, `glib-compile-schemas` |
| **License** | MIT |

The project was called *Claude Sessions* until it learned about Codex. Its extension id
(`claude-sessions@dhia.local`), settings schema and cache directory keep that name, so existing installs
and settings carry on unchanged.

## Install

Grab the zip from the [latest release](https://github.com/Dhia-dbh/gnome-claude-codex-sessions/releases/latest):

```sh
gnome-extensions install claude-sessions@dhia.local.shell-extension.zip
bash ~/.local/share/gnome-shell/extensions/claude-sessions@dhia.local/install.sh
```

or clone the repository:

```sh
git clone https://github.com/Dhia-dbh/gnome-claude-codex-sessions.git ~/src/gnome-claude-codex-sessions
cd ~/src/gnome-claude-codex-sessions
./install.sh
```

`install.sh` links the extension and the hook into place, compiles the settings schema, and adds the
hook to the `settings.json` of every Claude account (`~/.claude` and `~/.claude-*`) and to the
`hooks.json` of every Codex home (`~/.codex` and `~/.codex-*`) it finds. In Codex, run `/hooks` once and
trust the new hooks: Codex skips hooks you haven't reviewed. Then
restart GNOME Shell (X11: <kbd>Alt</kbd>+<kbd>F2</kbd>, `r`; Wayland: log out and in) and run:

```sh
gnome-extensions enable claude-sessions@dhia.local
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
bash ~/.local/share/gnome-shell/extensions/claude-sessions@dhia.local/install.sh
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

![Settings window](docs/screenshots/settings.png)
![Accounts settings](docs/screenshots/settings-accounts.png)

Open them from the menu (**Settings…**), by right-clicking the indicator, or with
`gnome-extensions prefs claude-sessions@dhia.local`. The window has three pages: **Settings**,
**Colours** (what each light, mark and bar means) and **About**. Every option is described in
[docs/settings.md](docs/settings.md).

## Documentation

- [Installation](docs/installation.md)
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
