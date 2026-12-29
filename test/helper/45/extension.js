// Test helper (GNOME 45 on): runs the commands test/session.sh writes, from inside GNOME Shell, where taking a
// screenshot or opening a menu needs no special permission. Kept in step with ../42/extension.js.
import Clutter from 'gi://Clutter';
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
    // many refreshes and limits checks asked for at once: one of each runs at a time, and those waiting share the next
    async single() {
        const ours = Main.extensionManager.lookup(UUID).stateObj.indicator;
        const count = { sweep: [0, 0, 0], runScript: [0, 0, 0] };   // running, most at once, in all
        for (const name of Object.keys(count)) {
            const real = ours[name];
            ours[name] = async function (...args) {
                const c = count[name];
                c[1] = Math.max(c[1], ++c[0]);
                c[2]++;
                try {
                    return await real.apply(this, args);
                } finally {
                    c[0]--;
                }
            };
        }
        for (let i = 0; i < 50; i++) {
            ours.refresh();
            ours.pollLimits(['claude/work', 'codex/default']);
        }
        const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => (resolve(), GLib.SOURCE_REMOVE)));
        for (let i = 0; i < 100 && (i < 10 || count.sweep[0] || count.runScript[0] || ours.checking.size); i++)
            await wait(50);
        for (const name of Object.keys(count))
            delete ours[name];
        const { sweep, runScript } = count;
        const good = sweep[1] === 1 && runScript[1] === 1 && sweep[2] >= 1 && sweep[2] <= 10 && runScript[2] >= 2 && runScript[2] <= 4 &&
            !sweep[0] && !runScript[0];
        return good ? 'ok' : `sweeps ${sweep}, scripts ${runScript}`;
    },
    // turned off at each stage of a sweep: no session's file may be deleted, and nothing goes on afterwards
    async midsweep() {
        const manager = Main.extensionManager;
        const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => (resolve(), GLib.SOURCE_REMOVE)));
        for (const ms of [0, 1, 2, 4, 8]) {
            const ours = manager.lookup(UUID).stateObj.indicator;
            ours.refresh(true);
            if (ms)
                await wait(ms);
            manager.disableExtension(UUID);
            await wait(300);
            if (indicator())
                return `after ${ms} ms: still there`;
            manager.enableExtension(UUID);
            await wait(500);
            const seen = manager.lookup(UUID).stateObj.indicator?.sessions.length;
            if (seen !== 5)
                return `after ${ms} ms: ${seen} sessions of 5`;
        }
        return 'ok';
    },
    // the sessions listed now, for the test that ends one's process
    sessions() {
        return Main.extensionManager.lookup(UUID).stateObj.indicator.sessions.map(s => s.session).sort().join(' ');
    },
    refresh() {
        Main.extensionManager.lookup(UUID).stateObj.indicator.refresh();
        return 'ok';
    },
    // click the session `raiseme`, whose process is test/window.js: its window, minimized, must come back focused;
    // then have `continue` typed in it
    async raise(pid) {
        const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => (resolve(), GLib.SOURCE_REMOVE)));
        const ours = Main.extensionManager.lookup(UUID).stateObj.indicator;
        const win = global.get_window_actors().map(a => a.meta_window).find(w => w.get_pid() === Number(pid));
        if (!win)
            return `no window of ${pid}`;
        // a container has no keyboard, and a window only listens to one once it is there: a computer's always is
        const backend = global.stage.context?.get_backend?.() ?? Clutter.get_default_backend();
        this.keyboard = backend.get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        for (const pressed of [Clutter.KeyState.PRESSED, Clutter.KeyState.RELEASED])
            this.keyboard.notify_keyval(GLib.get_monotonic_time(), Clutter.KEY_Shift_L, pressed);
        win.minimize();
        await wait(300);
        if (!win.minimized)
            return 'could not be minimized';
        ours.button.menu.open(false);
        await wait(500);
        const item = ours.blocks.flatMap(b => b.list._getMenuItems()).find(i => i.label_actor.text.includes('raiseme'));
        if (!item)
            return 'not in the menu';
        item.activate(null);
        await wait(1000);
        if (win.minimized || global.display.focus_window !== win)
            return 'not raised';
        const why = await ours.typeContinue({ pid: Number(pid) });
        return why === null ? 'ok' : `not typed: ${why}`;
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
