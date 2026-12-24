#!/usr/bin/env python3
"""Builds the extension for every GNOME Shell it supports, from the ES-module sources in the repo's root.

GNOME 45 changed how extensions are loaded: ES modules (import/export) from then on, legacy imports (imports.gi,
init()) before. The sources are written as ES modules; the code between the `// @compat-begin` and
`// @compat-end` markers is all that differs, so for GNOME 42-44 this swaps that block for legacy imports plus
the small Extension / ExtensionPreferences classes those versions lack, drops `export default`, and adds the
init() / fillPreferencesWindow() entry points they call.

Writes build/45 (GNOME 45 on) and build/42 (GNOME 42-44), each a complete extension directory with its schemas
compiled (left out of the GNOME 45 zip), and a zip of each in dist/, the form extensions.gnome.org and `gnome-extensions install` take.
Usage: tools/build.py [--no-zip]"""
import json, os, re, shutil, subprocess, sys, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD, DIST = os.path.join(ROOT, 'build'), os.path.join(ROOT, 'dist')
# the GNOME Shell versions each build is for; extensions.gnome.org and the shell itself go by this list
VARIANTS = {
    '42': ['42', '43', '44'],
    '45': ['45', '46', '47', '48', '49', '50', '51'],
}
FILES = ['extension.js', 'prefs.js', 'stylesheet.css', 'LICENSE', 'install.sh', 'README.md']
DIRS = ['schemas', 'bin']

LEGACY = {
    'extension.js': ('''const { Clutter, Gio, GLib, Meta, St } = imports.gi;
const Main = imports.ui.main;
const PanelMenu = imports.ui.panelMenu;
const PopupMenu = imports.ui.popupMenu;
const ExtensionUtils = imports.misc.extensionUtils;
const ensureVisible = imports.misc.util.ensureActorVisibleInScrollView;

// what GNOME 45's Extension class gives an extension, for GNOME 42-44
class Extension {
    constructor(meta) {
        this.metadata = meta.metadata;
        this.uuid = meta.uuid;
        this.path = meta.path;
        this.dir = meta.dir;
    }

    getSettings() {
        return ExtensionUtils.getSettings();
    }

    openPreferences() {
        ExtensionUtils.openPrefs();
    }
}''', '''
// GNOME 42-44 call init() with the extension's metadata, and enable() / disable() on what it returns
function init(meta) {
    return new {cls}(meta);
}
'''),
    'prefs.js': ('''const { Adw, Gdk, Gio, GLib, Gtk } = imports.gi;
const ExtensionUtils = imports.misc.extensionUtils;

// what GNOME 45's ExtensionPreferences class gives the settings window, for GNOME 42-44
class ExtensionPreferences {
    constructor(meta) {
        this.metadata = meta.metadata;
        this.uuid = meta.uuid;
        this.path = meta.path;
        this.dir = meta.dir;
    }

    getSettings() {
        return ExtensionUtils.getSettings();
    }
}''', '''
// GNOME 42-44 call init(), then fillPreferencesWindow() with the window
function init() {
}

function fillPreferencesWindow(window) {
    new {cls}(ExtensionUtils.getCurrentExtension()).fillPreferencesWindow(window);
}
'''),
}

def legacy(name, source):
    header, footer = LEGACY[name]
    block = re.compile(r'// @compat-begin[^\n]*\n.*?// @compat-end\n', re.S)
    if len(block.findall(source)) != 1:
        sys.exit(f'{name}: expected one @compat-begin/@compat-end block')
    source = block.sub(lambda m: header + '\n', source)
    found = re.findall(r'^export default class (\w+)', source, re.M)
    if len(found) != 1:
        sys.exit(f'{name}: expected one `export default class`')
    source = re.sub(r'^export default class ', 'class ', source, flags=re.M)
    if re.search(r'^\s*(import|export)\b', source, re.M):
        sys.exit(f'{name}: an import or export is left outside the compat block')
    return source + footer.replace('{cls}', found[0])

def build(variant, versions):
    final = os.path.join(BUILD, variant)
    out = final + '.new'
    shutil.rmtree(out, ignore_errors=True)
    os.makedirs(out)
    for name in FILES:
        src = os.path.join(ROOT, name)
        if name.endswith('.js'):
            text = open(src).read()
            open(os.path.join(out, name), 'w').write(legacy(name, text) if variant == '42' else text)
        else:
            shutil.copy2(src, out)
    for d in DIRS:
        shutil.copytree(os.path.join(ROOT, d), os.path.join(out, d),
                        ignore=shutil.ignore_patterns('gschemas.compiled', 'reload-extension'))
    meta = json.load(open(os.path.join(ROOT, 'metadata.json')))
    meta['shell-version'] = versions
    json.dump(meta, open(os.path.join(out, 'metadata.json'), 'w'), indent=2, ensure_ascii=False)
    subprocess.run(['glib-compile-schemas', os.path.join(out, 'schemas')], check=True)
    # swapped in rather than overwritten: a running GNOME Shell may hold the old build's files open, and on some
    # filesystems (FUSE, as NTFS) those can't be deleted until it lets go; the old build goes, or waits, aside
    if os.path.exists(final):
        old = f'{final}.old-{os.getpid()}'
        os.rename(final, old)
        shutil.rmtree(old, ignore_errors=True)
    os.rename(out, final)
    for name in os.listdir(BUILD):   # earlier builds left aside, once nothing holds them any more
        if name.startswith(f'{variant}.old-'):
            shutil.rmtree(os.path.join(BUILD, name), ignore_errors=True)
    return final, meta

def pack(out, meta):
    os.makedirs(DIST, exist_ok=True)
    versions = meta['shell-version']
    name = f"{meta['uuid']}.gnome{versions[0]}-{versions[-1]}.shell-extension.zip"
    path = os.path.join(DIST, name)
    with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
        for base, _, files in os.walk(out):
            for f in sorted(files):
                # GNOME 44 on compiles the schemas as it installs an extension, and extensions.gnome.org turns down
                # packages for GNOME 45 on that ship them compiled; 42 and 43 only unzip, and need them
                if f == 'gschemas.compiled' and versions[0] != '42':
                    continue
                full = os.path.join(base, f)
                info = zipfile.ZipInfo.from_file(full, os.path.relpath(full, out))
                z.writestr(info, open(full, 'rb').read(), zipfile.ZIP_DEFLATED)
    return path

def main():
    for variant, versions in VARIANTS.items():
        out, meta = build(variant, versions)
        line = f'build/{variant}: GNOME {versions[0]}-{versions[-1]}'
        if '--no-zip' not in sys.argv:
            line += f'  ->  dist/{os.path.basename(pack(out, meta))}'
        print(line)

if __name__ == '__main__':
    main()
