#!/usr/bin/env bash
# Installs Claude & Codex Sessions from this checkout: links the extension and the hook, compiles the settings
# schema, and wires the hook into every Claude Code account found in ~ (the settings.json of ~/.claude and
# ~/.claude-*) and every Codex home (the hooks.json of ~/.codex and ~/.codex-*).
# Each Claude account also gets bin/claude-status-line as its status line, which records the usage limits;
# a status line the account already had is kept: claude-status-line runs it and prints its output. And
# bin/claude-resume as a second StopFailure hook, which waits in the background to resume a session stopped by its
# usage limit (Settings → Resume).
# Safe to run again: existing hooks for claude-status-hook are replaced.
# Usage: ./install.sh [config dir...]   (default: every ~/.claude, ~/.claude-*, ~/.codex and ~/.codex-* directory;
#        a dir named .codex or .codex-* is a Codex home, anything else a Claude config dir)
set -euo pipefail
repo=$(cd "$(dirname "$0")" && pwd -P)
uuid=claude-sessions@dhia-dbh.github.io
ext="$HOME/.local/share/gnome-shell/extensions/$uuid"
hook="$HOME/.local/bin/claude-status-hook"
line="$HOME/.local/bin/claude-status-line"
resume="$HOME/.local/bin/claude-resume"

need() {   # a command the extension needs, and its package on the usual distributions
  command -v "$1" >/dev/null && return
  echo "$1 is required. Install it with your package manager:" >&2
  echo "  Debian, Ubuntu: sudo apt install $2   Fedora: sudo dnf install $3   Arch: sudo pacman -S $4" >&2
  exit 1
}
need jq jq jq jq
need glib-compile-schemas libglib2.0-bin glib2 glib2

mkdir -p "$(dirname "$ext")" "$(dirname "$hook")"
# up to 1.3 the extension's id was claude-sessions@dhia.local: remove that copy, so the two don't run side by side
olduuid=claude-sessions@dhia.local
old="$HOME/.local/share/gnome-shell/extensions/$olduuid"
if [ -L "$old" ] || [ -e "$old" ]; then
  gnome-extensions disable "$olduuid" 2>/dev/null || true
  if [ -L "$old" ]; then rm "$old"; else gnome-extensions uninstall "$olduuid" 2>/dev/null || true; fi
  if [ -e "$old" ]; then echo "note: remove the old copy yourself: gnome-extensions uninstall $olduuid"
  else echo "removed the old extension id $olduuid (settings are kept)"; fi
fi
if [ -f "$repo/tools/build.py" ]; then
  # a checkout: build for this GNOME Shell (ES modules from GNOME 45 on, legacy imports before) and link that build
  need python3 python3 python3 python
  major=$(gnome-shell --version 2>/dev/null | grep -oE '[0-9]+' | head -1 || true)
  [ -n "$major" ] || { echo "GNOME Shell not found: this extension runs in GNOME Shell 42 or later" >&2; exit 1; }
  [ "$major" -ge 42 ] || { echo "GNOME Shell $major is too old: this extension needs 42 or later" >&2; exit 1; }
  if [ "$major" -ge 45 ]; then variant=45; else variant=42; fi
  python3 "$repo/tools/build.py" --no-zip >/dev/null
  built="$repo/build/$variant"
  [ -L "$ext" ] || [ ! -e "$ext" ] || { echo "$ext exists and is not a link: move it away first" >&2; exit 1; }
  ln -sfn "$built" "$ext"
  echo "linked $ext to the build for GNOME $major"
  bindir="$repo/bin"   # the hooks run from the checkout, so editing them needs no rebuild
else
  # installed from a release zip: this directory already is the extension, built for its GNOME versions
  glib-compile-schemas "$repo/schemas"
  bindir="$repo/bin"
fi
ln -sf "$bindir/claude-status-hook" "$hook"
ln -sf "$bindir/claude-status-line" "$line"
ln -sf "$bindir/claude-resume" "$resume"
chmod +x "$bindir/claude-status-hook" "$bindir/claude-status-line" "$bindir/claude-resume" \
  "$bindir/claude-limits" "$bindir/codex-limits"
echo "linked $hook, $line and $resume"

if [ $# -gt 0 ]; then configs=("$@"); else
  configs=()
  for d in "$HOME"/.claude "$HOME"/.claude-* "$HOME"/.codex "$HOME"/.codex-*; do [ -d "$d" ] && configs+=("$d"); done
fi

# wire(command; event; matcher; timeout; extra fields) replaces the command's entries for the event, wire(event;
# matcher; timeout) those of the hook; the same JSON shape for both agents
wire='def entry(cmd; m; t; x): (if m then {matcher: m} else {} end) + {hooks: [{type: "command", command: cmd, timeout: t} + x]};
      def wire(cmd; event; m; t; x): .hooks[event] = ([(.hooks[event] // [])[] | select(all(.hooks[]?; .command != cmd))] + [entry(cmd; m; t; x)]);
      def wire(event; m; t): wire($cmd; event; m; t; {});
      .hooks //= {}'
codex=0
for config in "${configs[@]}"; do
  case "$(basename "$config")" in
    .codex|.codex-*)
      file="$config/hooks.json"
      [ -f "$file" ] || echo '{}' > "$file"
      # SessionEnd and Interrupt allow at most 3 s
      jq --arg cmd "$hook --agent codex" "$wire"'
        | wire("SessionStart"; null; 10) | wire("UserPromptSubmit"; null; 10) | wire("PostToolUse"; null; 10)
        | wire("PermissionRequest"; null; 10) | wire("Stop"; null; 10)
        | wire("Interrupt"; null; 3) | wire("SessionEnd"; null; 3)' "$file" > "$file.tmp" && mv "$file.tmp" "$file"
      # Codex loads hooks from both files of a layer, and warns when both have some ([hooks.state] is only
      # Codex's record of which hooks are trusted)
      if grep -qE '^\[\[hooks\.' "$config/config.toml" 2>/dev/null; then
        echo "note: $config/config.toml also declares hooks; Codex will warn that the layer has two hook sources"
      fi
      codex=1 ;;
    *)
      file="$config/settings.json"
      [ -f "$file" ] || echo '{}' > "$file"
      # claude-resume waits in the background (asyncRewake) for a limit to reset: a week at most, so 10 days
      jq --arg cmd "$hook" "$wire"'
        | wire("SessionStart"; null; 10) | wire("UserPromptSubmit"; null; 10) | wire("PostToolUse"; null; 10)
        | wire("Stop"; null; 10) | wire("SessionEnd"; null; 10)
        | wire("Notification"; "permission_prompt|elicitation_dialog"; 10)
        | wire("StopFailure"; "rate_limit"; 10)
        | wire($resume; "StopFailure"; "rate_limit"; 864000; {asyncRewake: true})
        | if (.statusLine.command // "") | startswith($line) then .
          elif .statusLine.command then .statusLine.command = "\($line) \(.statusLine.command | @sh)"
          else .statusLine = {type: "command", command: $line} end' --arg line "$line" --arg resume "$resume" \
        "$file" > "$file.tmp" && mv "$file.tmp" "$file" ;;
  esac
  echo "hooks wired in $file"
done

cat <<EOF

Done. Restart GNOME Shell (X11: Alt+F2, type r, Enter; Wayland: log out and back in), then:
  gnome-extensions enable $uuid
Sessions already running pick up the hooks when they are restarted.
EOF
if [ "$codex" = 1 ]; then cat <<EOF
Codex runs a hook only once you trust it: start codex, type /hooks and trust the claude-status-hook
entries (once per Codex home, and again whenever they change).
EOF
fi
