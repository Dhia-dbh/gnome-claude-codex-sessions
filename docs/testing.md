# Testing on every GNOME Shell

The extension runs on GNOME Shell 42 to 51. GNOME 45 changed how extensions are loaded (ES modules instead of
`imports.gi`), so the sources are written as ES modules and `tools/build.py` makes two builds: `build/45` for
GNOME 45 and later as written, and `build/42` for GNOME 42 to 44, with the block between the `@compat-begin` and
`@compat-end` markers swapped for legacy imports. The few calls that changed in between are kept to helpers in
`extension.js` (`vbox`, `setScrollChild`, `inputBackend`) and `prefs.js` (`loadCss`, `openUri`).

## The test

`test/run.sh` runs the extension on a real GNOME Shell from each distribution's own packages, in containers
(Docker), so nothing is installed on your computer:

```sh
test/run.sh                         # every target, 3 at a time (JOBS=n to change)
test/run.sh fedora-43 archlinux     # or some
```

For each target it builds an image once (`test/images/`), starts GNOME Shell headless on Wayland with the
extension (installed from its zip, as from extensions.gnome.org) and a test helper extension (`test/helper/`, which takes screenshots and opens the menu from inside
the shell), fakes a few sessions (`test/fake.py`), and checks that the extension is enabled with its top-bar
button, opens its menu and its settings window, turns it off and on again with a menu open and in the middle of a sweep, that only one sweep and one limits check run at a time, that a session whose process ended is dropped, and keeps the screenshots and logs in `test/results/<target>/`.
`test/results/summary.md` sums it up and `test/results/sheet.png` puts the screenshots side by side. The Test
workflow (`.github/workflows/test.yml`) runs the same on every push and pull request.

| Target | GNOME Shell | Build |
|---|---|---|
| Ubuntu 22.04 (and Pop!_OS 22.04) | 42.9 | build/42 |
| Debian 12 | 43.9 | build/42 |
| Fedora 38 | 44.10 | build/42 |
| Fedora 39 | 45.10 | build/45 |
| Ubuntu 24.04 | 46.0 | build/45 |
| Fedora 41 | 47.10 | build/45 |
| Debian 13 | 48.7 | build/45 |
| Fedora 43 | 49.10 | build/45 |
| Fedora 44, Ubuntu 26.04 | 50 | build/45 |
| Arch Linux | 51.2 | build/45 |

All pass. The containers have no terminal: a small window (`test/window.js`) stands in for one to test clicking a session
to raise it, and typing `continue` in it.

The containers have no system bus, so `test/session.sh` points the system bus at the session bus and starts a
stand-in for systemd-localed (`test/fake-localed.js`), without which GNOME Shell 45 and 47 crash at start.

## The hook

`test/hook.sh` sends `bin/claude-status-hook` the events of made-up sessions, in a temporary home, and checks the
states and project names it records. It needs only bash and jq, and the Test workflow runs it too.

## Other desktops

The extension is GNOME Shell only. KDE Plasma, COSMIC, Xfce, Cinnamon, Hyprland and Sway don't run GNOME Shell
extensions; the hooks (`bin/`) work anywhere, and write plain files (`~/.cache/claude-status/`) that another
front end could show.
