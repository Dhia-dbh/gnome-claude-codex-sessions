# Installation

## With the script

```sh
git clone https://github.com/Dhia-dbh/gnome-claude-codex-sessions.git ~/src/gnome-claude-codex-sessions
cd ~/src/gnome-claude-codex-sessions
./install.sh                      # every ~/.claude, ~/.claude-*, ~/.codex and ~/.codex-* account
./install.sh ~/.claude-work       # or only the config dirs you name (~/.codex* dirs are Codex homes)
```

The script:

1. builds the extension (`tools/build.py`: `build/45` for GNOME 45 and later, `build/42` for GNOME 42 to 44) and
   links the build for your GNOME Shell to `~/.local/share/gnome-shell/extensions/claude-sessions@dhia-dbh.github.io`;
2. links `bin/claude-status-hook`, `bin/claude-status-line` and `bin/claude-resume` to `~/.local/bin/`;
3. compiles the build's `schemas/`;
4. adds the hook to each Claude account's `settings.json` and each Codex home's `hooks.json`. Any
   earlier entries for the hook are replaced, so running it again is safe. Your other hooks are not
   changed. Each Claude account also gets `claude-resume` as a second `StopFailure` hook, which resumes
   a session stopped by its usage limit ([how-it-works.md](how-it-works.md#resuming-after-a-usage-limit)).
5. sets `claude-status-line` as each Claude account's status line, to record its usage limits. A status
   line you already had keeps working: it is passed to `claude-status-line`, which runs it.

Codex only runs hooks you have trusted. After installing, start `codex`, type `/hooks` and trust the
`claude-status-hook` entries. Do this once per Codex home, and again after the hook entries change.

Restart GNOME Shell (X11: <kbd>Alt</kbd>+<kbd>F2</kbd>, `r`, <kbd>Enter</kbd>; Wayland: log out and
back in), then enable the extension:

```sh
gnome-extensions enable claude-sessions@dhia-dbh.github.io
```

If GNOME has not seen the extension yet, `gnome-extensions enable` fails. Restart the shell first.

Sessions that were already running read their `settings.json` at start, so restart them to pick up
the hooks.

## From a release zip

Download the zip for your GNOME Shell from the
[releases page](https://github.com/Dhia-dbh/gnome-claude-codex-sessions/releases):
`claude-sessions@dhia-dbh.github.io.gnome45-51.shell-extension.zip` for GNOME 45 and later, or
`claude-sessions@dhia-dbh.github.io.gnome42-44.shell-extension.zip` for GNOME 42 to 44. Then:

```sh
gnome-extensions install claude-sessions@dhia-dbh.github.io.gnome45-51.shell-extension.zip
bash ~/.local/share/gnome-shell/extensions/claude-sessions@dhia-dbh.github.io/install.sh
```

The second command links the hook and wires it into your accounts. Then restart GNOME Shell and enable
the extension as above.

## Manually

```sh
python3 ~/src/gnome-claude-codex-sessions/tools/build.py   # build/45 for GNOME 45 and later, build/42 for 42 to 44
ln -s ~/src/gnome-claude-codex-sessions/build/45 ~/.local/share/gnome-shell/extensions/claude-sessions@dhia-dbh.github.io
ln -s ~/src/gnome-claude-codex-sessions/bin/claude-status-hook ~/.local/bin/claude-status-hook
ln -s ~/src/gnome-claude-codex-sessions/bin/claude-status-line ~/.local/bin/claude-status-line
ln -s ~/src/gnome-claude-codex-sessions/bin/claude-resume ~/.local/bin/claude-resume
```

Then add the hook to the `settings.json` of each account (`~/.claude/settings.json`, or
`$CLAUDE_CONFIG_DIR/settings.json`):

```json
{
  "hooks": {
    "SessionStart":     [{ "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook" }] }],
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook" }] }],
    "PostToolUse":      [{ "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook" }] }],
    "Stop":             [{ "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook" }] }],
    "SessionEnd":       [{ "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook" }] }],
    "Notification": [{ "matcher": "permission_prompt|elicitation_dialog",
                       "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook" }] }],
    "StopFailure":  [{ "matcher": "rate_limit",
                       "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook" }] },
                     { "matcher": "rate_limit",
                       "hooks": [{ "type": "command", "command": "~/.local/bin/claude-resume",
                                   "timeout": 864000, "asyncRewake": true }] }]
  },
  "statusLine": { "type": "command", "command": "~/.local/bin/claude-status-line" }
}
```

The `Notification` matcher skips the "still waiting" reminders. The `StopFailure` matcher limits the red
usage-limit light to rate limits, so it doesn't fire on other API errors. A turn that Claude Code winds down
itself as the limit nears or is reached ends with `Stop` instead; the hook then finds Claude Code's usage-limit
note in the turn's transcript and turns the light red all the same. `claude-resume` runs in the
background (`asyncRewake`) and may wait as long as the weekly limit does, hence its 10-day timeout. The
status line records the usage limits; to keep a status line of your own, pass its command to it:
`"~/.local/bin/claude-status-line 'your command'"`.

For Codex, add the hook to `~/.codex/hooks.json` (or `$CODEX_HOME/hooks.json`) with `--agent codex`, then
trust it with `/hooks`:

```json
{
  "hooks": {
    "SessionStart":      [{ "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook --agent codex" }] }],
    "UserPromptSubmit":  [{ "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook --agent codex" }] }],
    "PostToolUse":       [{ "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook --agent codex" }] }],
    "PermissionRequest": [{ "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook --agent codex" }] }],
    "Stop":              [{ "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook --agent codex" }] }],
    "Interrupt":         [{ "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook --agent codex", "timeout": 3 }] }],
    "SessionEnd":        [{ "hooks": [{ "type": "command", "command": "~/.local/bin/claude-status-hook --agent codex", "timeout": 3 }] }]
  }
}
```

## Uninstall

```sh
gnome-extensions disable claude-sessions@dhia-dbh.github.io
rm ~/.local/share/gnome-shell/extensions/claude-sessions@dhia-dbh.github.io ~/.local/bin/claude-status-hook \
  ~/.local/bin/claude-status-line ~/.local/bin/claude-resume
rm -rf ~/.cache/claude-status
```

Then remove the `claude-status-hook` entries from each account's `settings.json` and each Codex home's
`hooks.json`, the `claude-resume` entries from each `settings.json`, and the `statusLine` that runs
`claude-status-line` (if it wraps your own command, put that command back).

## Troubleshooting

- **No sessions show up.** Check that `~/.cache/claude-status/` gets a `<session id>.json` file when
  you send a prompt. If it doesn't, the hook isn't wired into that account, or `jq` is missing. For
  Codex, also check `/hooks`: untrusted hooks are skipped.
- **An account is missing or called "default".** The session was started without `CLAUDE_CONFIG_DIR`.
  See [accounts.md](accounts.md).
- **The light stays red after a usage limit.** It clears on the session's next prompt.
- **A session didn't resume after its limit reset.** Check that Settings → Resume sessions when their
  limit resets is on, or that the session's alarm was lit. A Claude session started before `install.sh`
  added the `claude-resume` hook is resumed by typing `continue` in its terminal instead. That works only
  when clicking the session in the menu raises its terminal. The notification says what went wrong.
- **"Can't check the usage limits: its login has expired."** Claude Code renews an account's login when
  one of its sessions runs. Send a prompt in that account, then try again.
- **Logs:** `journalctl --user -f /usr/bin/gnome-shell` shows extension errors.

## Releasing (maintainers)

Set `version-name` in `metadata.json` (and raise the integer `version`), commit to `main`, then tag and
push:

```sh
git tag v1.1.0 && git push origin main v1.1.0
```

The Release workflow (`.github/workflows/release.yml`) checks that the tag is on `main` and matches
`version-name`, builds the two extension zips (`tools/build.py`: GNOME 45 and later, GNOME 42 to 44) and
publishes the GitHub release. Upload both to extensions.gnome.org as well: it serves each GNOME Shell the zip
that lists its version.
