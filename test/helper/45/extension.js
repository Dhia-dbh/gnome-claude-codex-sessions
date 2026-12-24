// Test helper (GNOME 45 on): runs the commands test/session.sh writes, from inside GNOME Shell, where taking a
// screenshot or opening a menu needs no special permission. Kept in step with ../42/extension.js.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

const DIR = '/tmp/helper';
const UUID = 'claude-sessions@dhia-dbh.github.io';

function write(name, text) {
    GLib.file_set_contents(`${DIR}/${name}`, text);
}

function indicator() {
    return Main.panel.statusArea['claude-sessions'];
}

const COMMANDS = {
    state() {
        const ext = Main.extensionManager.lookup(UUID);
        return JSON.stringify({ state: ext?.state ?? null, error: ext?.error ? String(ext.error) : null,
            indicator: Boolean(indicator()), shell: Main.layoutManager ? 'ok' : null });
    },
    overview() {
        Main.overview.hide();
        return 'ok';
    },
    menu() {
        indicator().menu.open(false);
        return 'ok';
    },
    // turn the extension off with one of its menus open (menu: left click, pages: right click), then on again
    async cycle(which) {
        const manager = Main.extensionManager;
        const settled = async state => {
            for (let i = 0; i < 40 && manager.lookup(UUID).state !== state; i++)
                await new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 50, () => (resolve(), GLib.SOURCE_REMOVE)));
            return manager.lookup(UUID).state === state;
        };
        const ours = manager.lookup(UUID).stateObj.indicator;
        (which === 'pages' ? ours.pages : ours.button.menu).open(false);
        await new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => (resolve(), GLib.SOURCE_REMOVE)));   // drawn
        const opened = Main.modalCount;
        manager.disableExtension(UUID);
        if (!await settled(2))
            return 'did not turn off';
        if (opened !== 1 || Main.modalCount !== 0 || indicator())
            return `left behind: grabs ${opened} -> ${Main.modalCount}, button ${Boolean(indicator())}`;
        manager.enableExtension(UUID);
        return await settled(1) && indicator() ? 'ok' : 'did not turn on again';
    },
    close() {
        indicator()?.menu.close(false);
        return 'ok';
    },
    shot(path) {
        return new Promise((resolve, reject) => {
            const stream = Gio.File.new_for_path(path).replace(null, false, Gio.FileCreateFlags.NONE, null);
            new Shell.Screenshot().screenshot(false, stream, (shooter, res) => {
                try {
                    shooter.screenshot_finish(res);
                    stream.close(null);
                    resolve('ok');
                } catch (e) {
                    reject(e);
                }
            });
        });
    },
};

export default class TestHelper extends Extension {
    enable() {
        GLib.mkdir_with_parents(DIR, 0o777);
        this.n = 1;
        this.busy = false;
        this.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this.poll();
            return GLib.SOURCE_CONTINUE;
        });
        write('ready', String(Date.now()));
    }

    async poll() {
        const file = `${DIR}/${this.n}.cmd`;
        if (this.busy || !GLib.file_test(file, GLib.FileTest.EXISTS))
            return;
        this.busy = true;
        const [, bytes] = GLib.file_get_contents(file);
        const [name, ...args] = new TextDecoder().decode(bytes).trim().split(' ');
        let out;
        try {
            out = await COMMANDS[name](...args);
        } catch (e) {
            out = `error: ${e}`;
        }
        write(`${this.n}.done`, String(out));
        this.n++;
        this.busy = false;
    }

    disable() {
        GLib.source_remove(this.timer);
    }
}
