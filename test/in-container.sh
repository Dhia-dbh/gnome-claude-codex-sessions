#!/usr/bin/env bash
# The test container's entry point, as the unprivileged user `tester`: installs the zip of the extension for
# this GNOME Shell and the test helper, then runs test/session.sh in a fresh D-Bus session. The repo is mounted
# read-only at /ext, the results directory at /results.
set -u
export OUT=/results
export XDG_RUNTIME_DIR=/tmp/xdg-$(id -u)
mkdir -p -m 700 "$XDG_RUNTIME_DIR"
major=$(gnome-shell --version | grep -oE '[0-9]+' | head -1)
if [ "$major" -ge 45 ]; then variant=45; else variant=42; fi
gnome-shell --version > "$OUT/version.txt"
grep -E '^(PRETTY_NAME)=' /etc/os-release | cut -d= -f2 | tr -d '"' >> "$OUT/version.txt"
echo "build/$variant" >> "$OUT/version.txt"

dest=~/.local/share/gnome-shell/extensions
mkdir -p "$dest"
# from the zip, as GNOME Shell installs it from extensions.gnome.org: 42 and 43 only unzip it, 44 on compiles its schemas
zip=$(ls /ext/dist/claude-sessions@dhia-dbh.github.io.gnome$variant-*.zip)
if [ "$major" -ge 44 ]; then gnome-extensions install --force "$zip"
else python3 -m zipfile -e "$zip" "$dest/claude-sessions@dhia-dbh.github.io"; fi
cp -r "/ext/test/helper/$variant" "$dest/test-helper@local"
exec dbus-run-session -- bash /ext/test/session.sh > "$OUT/session.log" 2>&1
