#!/usr/bin/env bash
# Tests bin/claude-status-hook without an agent or GNOME: sends it the events a session would and checks the status
# file it writes: the state across a compaction, and the project name as the session changes directory. Works in a
# temporary home. Usage: test/hook.sh [path of the hook]
set -u
hook=$(realpath "${1:-$(dirname "$0")/../bin/claude-status-hook}")
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
export HOME=$tmp/home XDG_CACHE_HOME=$tmp/cache
unset CLAUDE_CONFIG_DIR CODEX_HOME
W=$tmp/disk/Work
mkdir -p "$HOME/.config/alacritty" "$HOME/notes/sub" "$HOME/.codex" "$W"/{shop/{app/android,.git/worktrees/fix,.claude/worktrees/fix/src},blog/.git,suite/{one/.git,two/.git/x},plain/app} "$tmp/visit"
echo "gitdir: $W/shop/.git/worktrees/fix" > "$W/shop/.claude/worktrees/fix/.git"
# opened before: suite and plain have no .git of their own, and Work was opened too but holds the others
jq -n --arg w "$W" --arg h "$HOME" '{projects: ([$h, $w, $w + "/shop", $w + "/suite"] | map({key: ., value: {}}) | from_entries)}' > "$HOME/.claude.json"
printf '[projects."%s"]\ntrust_level = "trusted"\n' "$W/plain" > "$HOME/.codex/config.toml"

n=0 failed=0
send() { jq -n --arg e "$1" --arg d "$2" --arg s "${3:-}" --arg id "s$n" '{session_id: $id, hook_event_name: $e, cwd: $d, source: $s}' | bash "$hook"; }
get() { jq -r ".$1" "$XDG_CACHE_HOME/claude-status/s$n.json"; }
check() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: expected '$3', got '$2'"; failed=1; fi; }
# names <what> <directory> <expected name> [<directory> <expected name>]...: one session moving through them
names() {
  local what=$1 event=SessionStart got= want=; shift; n=$((n + 1))
  while [ $# -gt 0 ]; do
    send "$event" "$1" startup; event=PostToolUse
    got+="$(get project) "; want+="$2 "; shift 2
  done
  check "$what" "$got" "$want"
}

names 'subfolders keep the name' "$W/shop" shop "$W/shop/app" shop "$W/shop/app/android" shop
names 'opened in a subfolder' "$W/shop/app" shop
names 'a folder of repositories opened as one project' "$W/suite" suite "$W/suite/one" suite "$W/suite/two/x" suite
names 'a repository in it, opened by itself' "$W/suite/one" one "$W/suite" one "$W/suite/one" one
names 'no .git, but opened before' "$W/plain" plain "$W/plain/app" plain
names 'from home into a project' "$HOME" home "$W/blog" blog "$HOME" blog
names 'from a folder of projects into one' "$W" Work "$W/shop/app" shop "$W" shop
names 'from one project to another' "$W/shop" shop "$W" shop "$W/blog" blog
names 'visiting a folder that is no project' "$W/shop" shop "$tmp/visit" shop "$HOME/.config/alacritty" shop "$W/shop" shop
names 'a worktree is its repository' "$W/shop" shop "$W/shop/.claude/worktrees/fix" shop
names 'opened in a worktree' "$W/shop/.claude/worktrees/fix/src" shop
names 'a folder nothing is known of' "$HOME" home "$HOME/notes" notes "$HOME/notes/sub" notes "$W/blog" blog
names 'the root folder' / /

n=$((n + 1)); send SessionStart "$W/shop" startup; check 'a new session is idle' "$(get state)" idle
send UserPromptSubmit "$W/shop"; send SessionStart "$W/shop" compact; check 'compacted at work: still working' "$(get state)" working
send Stop "$W/shop"
f=$XDG_CACHE_HOME/claude-status/s$n.json; jq '.updated = 1000' "$f" > "$f.x" && mv "$f.x" "$f"
send SessionStart "$W/shop" compact; check 'compacted when done: still done' "$(get state) $(get updated)" 'done 1000'
send SessionStart "$W/shop" resume; check 'resumed: idle' "$(get state)" idle
send UserPromptSubmit "$W/shop"; jq '.updated = 1000' "$f" > "$f.x" && mv "$f.x" "$f"
send PostToolUse "$W/blog"; check 'a new directory keeps the time work began' "$(get project) $(get updated)" 'blog 1000'
send SessionEnd "$W/blog"; check 'an ended session is removed' "$([ -e "$f" ] && echo there || echo gone)" gone
exit $failed
