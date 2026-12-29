#!/usr/bin/env bash
# Runs in a test container, inside its own D-Bus session (test/in-container.sh): starts GNOME Shell headless on
# Wayland with the extension and the test helper enabled, fakes some sessions, and has the helper report the
# extension's state and take screenshots of the top bar, the menu and the settings window. Writes to $OUT.
set -u
OUT=${OUT:?}
UUID=claude-sessions@dhia-dbh.github.io
H=/tmp/helper
mkdir -p "$H"
# no system bus in a container: GNOME Shell's look-ups there (login manager, power) fail cleanly on the session bus
export DBUS_SYSTEM_BUS_ADDRESS=$DBUS_SESSION_BUS_ADDRESS
gjs /ext/test/fake-localed.js &   # the locale service GNOME Shell 45 and 47 need to start

gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.shell enabled-extensions "['test-helper@local', '$UUID']"   # the helper first: turning an extension off restarts those after it
gsettings set org.gnome.shell welcome-dialog-last-shown-version '9999' 2>/dev/null
gsettings set org.gnome.desktop.interface enable-animations false
python3 /ext/test/fake.py > "$OUT/fake.log" 2>&1

flags=(--headless --virtual-monitor 1600x900)
gnome-shell --help 2>&1 | grep -q -- '--wayland' && flags=(--wayland "${flags[@]}")
gnome-shell --help 2>&1 | grep -q -- '--no-x11' && flags+=(--no-x11)
echo "gnome-shell ${flags[*]}" > "$OUT/command.txt"
gnome-shell "${flags[@]}" > "$OUT/shell.log" 2>&1 &
shell=$!

for _ in $(seq 120); do [ -f "$H/ready" ] && break; kill -0 $shell 2>/dev/null || break; sleep 0.5; done
if [ ! -f "$H/ready" ]; then echo "the shell or the test helper did not start" > "$OUT/failed"; kill $shell 2>/dev/null; exit 1; fi
sleep 3

n=0
cmd() {   # run a helper command and print its answer
  n=$((n + 1))
  echo "$*" > "$H/$n.cmd"
  for _ in $(seq 60); do [ -f "$H/$n.done" ] && { cat "$H/$n.done"; return; }; sleep 0.25; done
  echo "timeout: $*"
}

cmd overview > /dev/null
sleep 1
cmd state > "$OUT/state.json"
cmd shot "$OUT/desktop.png" > /dev/null
cmd menu > /dev/null
sleep 1.5
cmd shot "$OUT/menu.png" > "$OUT/menu.txt"
cmd close > /dev/null
sleep 0.5
for which in menu pages menu; do echo -n "$which: "; cmd cycle $which; echo; sleep 0.5; done > "$OUT/cycle.txt"   # no $(cmd): it counts

{ echo -n "single: "; cmd single; echo; } > "$OUT/async.txt"
{ echo -n "midsweep: "; cmd midsweep; echo; } >> "$OUT/async.txt"
# a session whose process ends is dropped, and only that one
kill "$(python3 -c 'import json, os; print(json.load(open(os.path.expanduser("~/.cache/claude-status/test-3.json")))["pid"])')"
sleep 0.5; cmd refresh > /dev/null; sleep 1
{ echo -n "dead: "; cmd sessions; echo; ls ~/.cache/claude-status/; } > "$OUT/dead.txt"

# the settings window, through the shell like the Extensions app does; its process gets the session's display
dbus-update-activation-environment WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}" XDG_RUNTIME_DIR="$XDG_RUNTIME_DIR" 2>/dev/null
WAYLAND_DISPLAY=$(cd "$XDG_RUNTIME_DIR" && ls wayland-* 2>/dev/null | grep -v lock | head -1)
dbus-update-activation-environment WAYLAND_DISPLAY="$WAYLAND_DISPLAY" 2>/dev/null
gnome-extensions prefs "$UUID" > "$OUT/prefs.log" 2>&1
sleep 8
cmd shot "$OUT/prefs.png" > /dev/null
cmd state > "$OUT/state-after.json"
# clicking a session raises its window, and `continue` typed in it arrives: test/window.js stands in for a terminal
WAYLAND_DISPLAY="$WAYLAND_DISPLAY" GDK_BACKEND=wayland gjs /ext/test/window.js "$OUT/typed.txt" > "$OUT/window.log" 2>&1 &
window=$!
sleep 2
python3 - "$window" <<'EOF'
import json, os, sys, time
pid = int(sys.argv[1])
start = int(open(f'/proc/{pid}/stat').read().rsplit(')', 1)[1].split()[19])
path = os.path.expanduser('~/.cache/claude-status/test-raise.json')
json.dump(dict(session='test-raise', agent='claude', account='work', state='working', project='raiseme', cwd='/', message='',
               pid=pid, pidstart=start, updated=int(time.time()), started=int(time.time())), open(path + '.tmp', 'w'))
os.rename(path + '.tmp', path)
EOF
sleep 1
{ echo -n "raise: "; cmd raise "$window"; echo; } > "$OUT/raise.txt"

gnome-extensions info "$UUID" > "$OUT/info.txt" 2>&1
kill $window $shell 2>/dev/null
wait $shell 2>/dev/null
exit 0
