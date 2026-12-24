/* Claude & Codex Sessions: top-bar status of every Claude Code and Codex session on this computer, across accounts.
 *
 * Reads the status files that ~/.local/bin/claude-status-hook (bin/ in this repo) writes from Claude Code and
 * Codex hooks (~/.cache/claude-status/<session_id>.json: agent claude | codex (missing = claude), account,
 * state idle | working | waiting | limited | done, project (the name of root, its folder), cwd, pid + pidstart of the claude / codex process,
 * host + hoststart of the Codex daemon for a Codex thread it runs). The directory is watched, so a hook's write shows at once; a
 * slower sweep (refresh-interval) catches what no hook reports: a session whose process is gone (or whose thread
 * the Codex daemon no longer has loaded) is dropped
 * and its file deleted, and a done or idle Claude session still running a Monitor script or a background Bash is
 * shown as 'monitor' or 'shell' instead. The top bar shows, for each agent with live sessions, its mark and
 * one light per account, coloured by the account's most urgent unmuted session; clicking a session in the menu
 * raises its terminal (for a background Claude session, a terminal attached to it, opening one if there is
 * none); the menu lists sessions by agent, then by account, each with an eye toggle that
 * mutes it (muted = kept out of the top-bar light; stored as ~/.cache/claude-status/muted/<session_id>).
 * 'limited' is a session whose turn stopped on a usage limit (StopFailure hook): its account's light turns red.
 * Settings (prefs.js, schemas/) choose which states are shown at all, how the top bar looks, and the
 * accounts' display names and order (account-names, account-order; keyed by accountKey(): the hook's account
 * id for Claude, codex:<id> for Codex).
 * Usage limits: limits/<agent>-<account>.json (bin/claude-status-line, Claude's status line, while its sessions
 * run; bin/codex-limits, run here every limits-interval seconds for the Codex accounts with a working session,
 * once more when they stop, and for accounts with no limits yet) give each account's windows (5h, weekly, …)
 * as % used, shown for the accounts with sessions: a bar per window that empties as it is used, in the menu and
 * (show-limits) in the top bar, where the shortest and the longest window (5h, weekly) are stacked. They are also
 * asked for on demand (bin/claude-limits, bin/codex-limits): by an account's refresh button in the menu, and with
 * limits-auto-check (the menu's switch) every limits-check-minutes for every account with a session.
 * Resuming: a session stopped by its usage limit can carry on once it resets. Its resume is planned in
 * resume/<session_id>.json by bin/claude-resume (for every limited session with auto-resume, by hand with the
 * alarm button of a session in an account out of its limit); a limited Claude session's own StopFailure hook
 * (bin/claude-resume again) wakes it, and the extension types `continue` in the terminal of any other.
 * The menu fits in half the screen: each account's sessions scroll within an equal share of it, the whole list
 * scrolls past that, and the footer stays put. A right click on the indicator opens the settings window's pages.
 * GNOME Shell 42 to 49 and later. Written as an ES module (GNOME 45 on); tools/build.py makes the build for 42-44
 * from it, swapping the block between the compat markers for legacy imports and adding init(). What changed in
 * between is kept to a few helpers below (vbox, setScrollChild, inputBackend) and ensureVisible.
 */

// @compat-begin: tools/build.py replaces this block for GNOME 42-44
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import { ensureActorVisibleInScrollView as ensureVisible } from 'resource:///org/gnome/shell/misc/animationUtils.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
// @compat-end

let extension = null;   // this extension while it is enabled: its path, settings and preferences

const STALE = 12 * 3600;   // sessions whose process could not be found: hidden after this long
const DIR = GLib.build_filenamev([GLib.get_user_cache_dir(), 'claude-status']);
const MUTED = GLib.build_filenamev([DIR, 'muted']);
const LIMITS = GLib.build_filenamev([DIR, 'limits']);
const RESUME = GLib.build_filenamev([DIR, 'resume']);
const STALE_LIMITS = 15 * 60;   // limits older than this say how old they are (Claude's stop updating with its sessions)
const BAR = 140;                // width of a limit's bar in the menu
const PANEL_BAR = 32;           // and in the top bar
const WEEK = 7 * 1440;          // minutes of the weekly window, whose bar in the menu is marked into weekly-sections shares
const BAR_HEIGHT = 6;           // height of a limit's bar (stylesheet.css)
const TICK = [2, 3];            // width and height of those marks: half as tall as the bar, so they don't cut it in two
const PLAN_GRACE = 30;          // seconds a limited session's own hook (bin/claude-resume) has to plan its resume, before the extension does
const WAKE_GRACE = 60;          // and to wake it once the time comes, before the extension types `continue` instead
const MIN_ROWS = 2;             // sessions an account always has room for in the menu; past that, the whole list scrolls
const MODIFIERS = Clutter.ModifierType.SHIFT_MASK | Clutter.ModifierType.CONTROL_MASK | Clutter.ModifierType.MOD1_MASK |
    Clutter.ModifierType.SUPER_MASK | Clutter.ModifierType.MOD4_MASK;
// the settings window's pages (prefs.js), in the right-click menu
const PAGES = [['Settings…', 'general'], ['Colours…', 'colours'], ['About…', 'about']];
// most urgent first: the top bar shows the first state any unmuted session of the account is in
const ORDER = ['limited', 'waiting', 'working', 'monitor', 'shell', 'done', 'idle'];
const STATES = {
    limited: { text: 'hit its usage limit' },
    waiting: { text: 'needs you' },
    working: { text: 'working' },
    monitor: { text: 'monitoring a script' },
    shell: { text: 'waiting on a shell' },
    done: { text: 'done' },
    idle: { text: 'idle' },
};
// in top-bar and menu order
const AGENTS = {
    claude: { name: 'Claude Code', mark: '✳' },
    codex: { name: 'Codex', mark: '>_' },
};

// the key an account's display name and position are saved under; Claude's are the bare ids from before Codex
function accountKey(agent, account) {
    return agent === 'claude' ? account : `${agent}:${account}`;
}

function readText(path) {
    try {
        const [ok, bytes] = GLib.file_get_contents(path);
        return ok ? new TextDecoder().decode(bytes) : null;
    } catch (e) {
        return null;
    }
}

// A process is the one the hook saw if it exists and started at the same time (pids get reused).
function running(pid, start) {
    const stat = readText(`/proc/${pid}/stat`);
    if (!stat)
        return false;
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');   // fields from #3 on
    return Number(fields[22 - 3]) === start;
}

// A session is alive while its process runs. A Codex thread run by the Codex daemon (host: `codex app-server
// --managed-daemon`, which outlives the terminals) is alive while the daemon has it loaded, with its transcript or writer lock open,
// and while its terminal's codex runs, when the hook could tell which one that is. The daemon unloads a thread a
// minute after its last terminal closes. Status files from before the hook recorded a host have the daemon as
// their pid. `opened` keeps each daemon's open files for one sweep.
function alive(s, opened) {
    let { pid, pidstart, host, hoststart } = s;
    if (!host && s.agent === 'codex' && pid && (readText(`/proc/${pid}/cmdline`) || '').includes('\0--managed-daemon\0'))
        [host, hoststart, pid] = [pid, pidstart, 0];
    if (host) {
        if (!running(host, hoststart))
            return false;
        if (!opened.has(host))
            opened.set(host, listDir(`/proc/${host}/fd`).map(fd => readLink(`/proc/${host}/fd/${fd}`)));
        return opened.get(host).some(path => path.includes(s.session)) && (!pid || running(pid, pidstart));
    }
    if (!pid)
        return GLib.get_real_time() / 1e6 - s.updated < STALE;
    return running(pid, pidstart);
}

function readLink(path) {
    try {
        return GLib.file_read_link(path);
    } catch (e) {
        return '';
    }
}

function listDir(path) {
    const names = [];
    try {
        const enumerator = Gio.File.new_for_path(path).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        let info;
        while ((info = enumerator.next_file(null)) !== null)
            names.push(info.get_name());
        enumerator.close(null);
    } catch (e) {
    }
    return names;
}

// Claude Code runs every Bash command and every Monitor script as a direct child
// `<shell> -c source …/shell-snapshots/snapshot-…`. A Monitor's stdout is a socket Claude reads its events
// from; a Bash command's stdout is its task output file. 'monitor' wins over 'shell'; null when neither runs.
function backgroundWork(pid) {
    let work = null;
    for (const task of listDir(`/proc/${pid}/task`)) {
        const children = (readText(`/proc/${pid}/task/${task}/children`) || '').split(' ').filter(Boolean);
        for (const child of children) {
            if (!(readText(`/proc/${child}/cmdline`) || '').includes('/shell-snapshots/snapshot-'))
                continue;
            if (readLink(`/proc/${child}/fd/1`).startsWith('socket:'))
                return 'monitor';
            work = 'shell';
        }
    }
    return work;
}

function readSessions() {
    const sessions = [];
    let enumerator;
    try {
        enumerator = Gio.File.new_for_path(DIR).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
    } catch (e) {
        return sessions;   // no session has run a hook yet
    }
    const opened = new Map();
    let info;
    while ((info = enumerator.next_file(null)) !== null) {
        const name = info.get_name();
        if (!name.endsWith('.json'))
            continue;
        const path = GLib.build_filenamev([DIR, name]);
        let s;
        try {
            s = JSON.parse(readText(path));
        } catch (e) {
            continue;   // file mid-write: read it on the next refresh
        }
        if (!s?.state)
            continue;
        if (!alive(s, opened)) {
            GLib.unlink(path);
            GLib.unlink(GLib.build_filenamev([MUTED, s.session]));
            GLib.unlink(planPath(s.session));
            continue;
        }
        s.agent = AGENTS[s.agent] ? s.agent : 'claude';
        const work = s.agent === 'claude' && (s.state === 'done' || s.state === 'idle') && s.pid && backgroundWork(s.pid);
        if (work)
            s.state = work;
        s.account = s.account || 'default';
        s.muted = GLib.file_test(GLib.build_filenamev([MUTED, s.session]), GLib.FileTest.EXISTS);
        sessions.push(s);
    }
    enumerator.close(null);
    return sessions.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || b.updated - a.updated);
}

// Map `<agent>/<account>` -> { updated, windows: [{ minutes, left (0..1), resets_at }] }, shortest window first.
// A window whose reset time has passed starts again with nothing used.
function readLimits() {
    const limits = new Map();
    const now = GLib.get_real_time() / 1e6;
    for (const name of listDir(LIMITS)) {
        if (!name.endsWith('.json'))
            continue;
        let l;
        try {
            l = JSON.parse(readText(GLib.build_filenamev([LIMITS, name])));
        } catch (e) {
            continue;
        }
        if (!AGENTS[l?.agent] || !Array.isArray(l.windows))
            continue;
        const windows = l.windows.filter(w => w.minutes > 0 && typeof w.used === 'number').map(w => {
            const reset = w.resets_at && w.resets_at <= now;
            return { minutes: w.minutes, resets_at: reset ? 0 : w.resets_at, left: reset ? 1 : Math.min(1, Math.max(0, 1 - w.used / 100)) };
        }).sort((a, b) => a.minutes - b.minutes);
        if (windows.length)
            limits.set(`${l.agent}/${l.account || 'default'}`, { updated: l.updated || 0, windows });
    }
    return limits;
}

function windowName(minutes) {
    const names = { 300: '5h', 1440: 'Daily', 10080: 'Weekly', 43200: 'Monthly' };
    return names[minutes] || (minutes % 1440 ? `${Math.round(minutes / 60)}h` : `${minutes / 1440}d`);
}

function level(left) {
    return left <= 0 ? 'out' : left <= 0.2 ? 'low' : 'ok';
}

function planPath(session) {
    return GLib.build_filenamev([RESUME, `${session}.json`]);
}

// Map session -> its resume plan (bin/claude-resume): { at (0: cancelled), made, auto }
function readPlans() {
    const plans = new Map();
    for (const name of listDir(RESUME)) {
        if (!name.endsWith('.json'))
            continue;
        try {
            const p = JSON.parse(readText(GLib.build_filenamev([RESUME, name])));
            if (typeof p?.at === 'number')
                plans.set(name.slice(0, -'.json'.length), p);
        } catch (e) {
        }
    }
    return plans;
}

// cancelled rather than removed, so auto-resume leaves the session be until its next limit
function cancelPlan(session) {
    GLib.file_set_contents(planPath(session), JSON.stringify({ at: 0, made: Math.floor(GLib.get_real_time() / 1e6) }));
}

function script(name) {
    return GLib.build_filenamev([extension.path, 'bin', name]);
}

// An account's config dir: the one its sessions run with (CLAUDE_CONFIG_DIR, CODEX_HOME), else ~/.<agent>-<id>
// (~/.<agent> for default), the names the hook takes account ids from
function accountDir(agent, account, sessions) {
    const variable = agent === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME';
    for (const s of sessions) {
        const pid = s.pid || s.host;
        const dir = s.agent === agent && s.account === account && pid && environ(pid)[variable];
        if (dir)
            return dir;
    }
    return GLib.build_filenamev([GLib.get_home_dir(), account === 'default' ? `.${agent}` : `.${agent}-${account}`]);
}

// whether bin/claude-resume, the hook that wakes a limited session, waits under its process (or a shell of it)
function hookWaits(pid) {
    const children = p => listDir(`/proc/${p}/task`)
        .flatMap(t => (readText(`/proc/${p}/task/${t}/children`) || '').split(' ').filter(Boolean));
    return children(pid).some(c => [c, ...children(c)].some(d => (readText(`/proc/${d}/cmdline`) || '').includes('claude-resume')));
}

// nothing else has the keyboard: no menu, dialog, overview or lock screen open (they are modal), no modifier held
function keyboardFree() {
    const [, , mods] = global.get_pointer();
    return Main.modalCount === 0 && !(mods & MODIFIERS);
}

function run(argv) {
    return new Promise((resolve, reject) => {
        const proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
        proc.wait_check_async(null, (p, res) => {
            try {
                p.wait_check_finish(res);
                resolve();
            } catch (e) {
                reject(e);
            }
        });
    });
}

// the settings window (prefs.js), on one of its pages
function openPrefs(settings, page) {
    settings.set_string('prefs-page', page);
    extension.openPreferences();
}

function setMuted(session, muted) {
    const path = GLib.build_filenamev([MUTED, session]);
    if (muted) {
        GLib.mkdir_with_parents(MUTED, 0o755);
        GLib.file_set_contents(path, '');
    } else {
        GLib.unlink(path);
    }
}

function parentPid(pid) {
    const stat = readText(`/proc/${pid}/stat`);
    return stat ? Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]) : 0;
}

function environ(pid) {
    const env = {};
    for (const entry of (readText(`/proc/${pid}/environ`) || '').split('\0')) {
        const eq = entry.indexOf('=');
        if (eq > 0)
            env[entry.slice(0, eq)] = entry.slice(eq + 1);
    }
    return env;
}

// The terminal window a process runs in: a window of its nearest ancestor that has any. A terminal with
// several windows in one process (alacritty msg create-window) sets WINDOWID for its children, and
// get_description() of an X11 window starts with its id in hex.
function terminalWindow(pid) {
    const windows = global.get_window_actors().map(a => a.meta_window)
        .filter(w => w.get_window_type() === Meta.WindowType.NORMAL);
    for (let p = pid; p > 1; p = parentPid(p)) {
        const owned = windows.filter(w => w.get_pid() === p);
        if (owned.length > 1) {
            const xid = Number(environ(pid).WINDOWID);
            return owned.find(w => parseInt(w.get_description()) === xid) || owned[0];
        }
        if (owned.length)
            return owned[0];
    }
    return null;
}

// `claude attach <id or part of the name>` processes, which show a background session in a terminal
function attachClients() {
    const clients = [];
    for (const name of listDir('/proc')) {
        if (!/^\d+$/.test(name) || (readText(`/proc/${name}/comm`) || '').trim() !== 'claude')
            continue;
        const args = (readText(`/proc/${name}/cmdline`) || '').split('\0');
        if (args[1] === 'attach' && args[2])
            clients.push({ pid: Number(name), arg: args[2] });
    }
    return clients;
}

function spawn(argv, config, cwd) {
    const launcher = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE });
    launcher.setenv('CLAUDE_CONFIG_DIR', config, true);
    if (cwd && GLib.file_test(cwd, GLib.FileTest.IS_DIR))
        launcher.set_cwd(cwd);
    return launcher.spawnv(argv);
}

// Raise the terminal of a session. A background Claude session (claude --bg, run by the claude daemon) has none of
// its own: its job id comes from `claude agents --json` of its account, then a terminal already attached to
// it is raised, or a new one opened on `claude attach <id>`.
function focusSession(s) {
    const own = s.pid && terminalWindow(s.pid);
    if (own) {
        Main.activateWindow(own);
        return;
    }
    const fail = why => Main.notifyError('Claude & Codex Sessions', `Can’t show ${s.project}: ${why}`);
    if (s.agent !== 'claude') {   // Codex has no background sessions to attach to
        fail('its terminal window was not found');
        return;
    }
    const config = accountDir('claude', s.account, [s]);
    let proc;
    try {
        proc = spawn(['claude', 'agents', '--json'], config);
    } catch (e) {
        fail(e.message);
        return;
    }
    proc.communicate_utf8_async(null, null, (p, res) => {
        let job;
        try {
            job = JSON.parse(p.communicate_utf8_finish(res)[1]).find(j => j.sessionId === s.session);
        } catch (e) {
            fail(`claude agents --json failed (${e.message})`);
            return;
        }
        if (!job?.id) {
            fail('its terminal window was not found');
            return;
        }
        const client = attachClients().find(c => c.arg === job.id || (job.name || '').includes(c.arg));
        const attached = client && terminalWindow(client.pid);
        if (attached) {
            Main.activateWindow(attached);
            return;
        }
        const terminal = GLib.find_program_in_path('alacritty') ? 'alacritty' : 'x-terminal-emulator';
        try {
            spawn([terminal, '-e', 'claude', 'attach', job.id], config, s.cwd);
        } catch (e) {
            fail(e.message);
        }
    });
}

// The account's light: its most urgent unmuted session, or 'muted' when every session is muted.
function accountState(sessions) {
    const shown = sessions.filter(s => !s.muted);
    if (!shown.length)
        return 'muted';
    return ORDER.find(st => shown.some(s => s.state === st)) || 'idle';
}

function age(seconds) {
    if (seconds < 60)
        return `${Math.round(seconds)} s`;
    if (seconds < 3600)
        return `${Math.round(seconds / 60)} min`;
    if (seconds < 2 * 86400) {
        const minutes = Math.round(seconds / 60);
        return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}min`;
    }
    return `${Math.round(seconds / 86400)} days`;
}

// a moment as a 24h clock time, with its weekday once it is a day or more away
function clock(seconds, now) {
    const time = GLib.DateTime.new_from_unix_local(Math.round(seconds));
    return time.format(seconds - now < 86400 ? '%H:%M' : '%a %H:%M');
}

function esc(text) {
    return GLib.markup_escape_text(text || '', -1);
}

// A vertical box: St.BoxLayout's `vertical` gave way to `orientation` in GNOME 48
function vbox(params) {
    const box = new St.BoxLayout(params);
    if (box.orientation !== undefined)
        box.orientation = Clutter.Orientation.VERTICAL;
    else
        box.vertical = true;
    return box;
}

// a scroll view's content: added as an actor up to GNOME 45, its child from 46 (Clutter.Container is gone)
function setScrollChild(view, child) {
    if (typeof view.add_actor === 'function')
        view.add_actor(child);
    else
        view.set_child(child);
}

// the backend to make a virtual keyboard on: the stage's context's from GNOME 47 (Clutter.get_default_backend is
// deprecated there), the default one before
function inputBackend() {
    return global.stage.context?.get_backend?.() ?? Clutter.get_default_backend();
}

function light(state) {
    return new St.Widget({ style_class: `claude-light claude-${state}`, y_align: Clutter.ActorAlign.CENTER });
}

// A limit as a bar that empties as it is used (its colour: level()); width in logical pixels. With sections > 1,
// small marks rise from its bottom edge at each equal share: dark over the fill, light over the empty track.
function bar(left, width, sections = 1) {
    const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
    const track = new St.Widget({ style_class: 'claude-bar', width: width * scale, y_align: Clutter.ActorAlign.CENTER });
    track.add_child(new St.Widget({ style_class: `claude-bar-fill claude-fill-${level(left)}`, width: Math.round(width * scale * left) }));
    for (let k = 1; k < sections; k++) {
        const at = k / sections;
        track.add_child(new St.Widget({
            style_class: `claude-tick ${at < left ? 'claude-tick-fill' : 'claude-tick-track'}`,
            x: Math.round(width * scale * at - TICK[0] * scale / 2), y: (BAR_HEIGHT - TICK[1]) * scale, width: TICK[0] * scale, height: TICK[1] * scale,
        }));
    }
    return track;
}

function mark(agent, extraClass) {
    return new St.Label({
        text: AGENTS[agent].mark, style_class: `claude-mark claude-mark-${agent} ${extraClass || ''}`,
        y_align: Clutter.ActorAlign.CENTER,
    });
}

// a round icon button in a menu row: clicking it doesn't activate the row
function iconButton(iconName, accessibleName, onClick) {
    const button = new St.Button({
        child: new St.Icon({ icon_name: iconName, style_class: 'popup-menu-icon' }),
        style_class: 'claude-button', can_focus: true, y_align: Clutter.ActorAlign.CENTER, accessible_name: accessibleName,
    });
    button.connect('clicked', onClick);
    return button;
}

// A hovered row keeps the key focus once the pointer leaves it (for a row that can't take it, or out of the
// menu), and with it its highlight: the menu takes the focus back then (as when it opens), so only the row under
// the pointer is lit and the arrow keys still start from the top.
function unhighlightOnLeave(menu) {
    menu.actor.connect('leave-event', (actor, event) => {
        const focus = global.stage.get_key_focus();
        const to = event.get_related();
        if (focus && focus !== actor && actor.contains(focus) && !(to && focus.contains(to)))
            actor.grab_key_focus();
        return Clutter.EVENT_PROPAGATE;
    });
}

// shown while what it asked for is under way
function dim(button) {
    button.reactive = false;
    button.opacity = 100;
}

// A menu section that scrolls once it is given less height than it needs (a style max-height, from fit())
class ScrollSection extends PopupMenu.PopupMenuSection {
    constructor() {
        super();
        this.actor = new St.ScrollView({ hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.NEVER });
        setScrollChild(this.actor, this.box);
        this.actor._delegate = this;
    }

    // max: the height it may take (physical pixels). One that scrolls is held at that height: a scroll view around
    // it lays its content out at its minimum height, which for a scroll view is next to nothing.
    limit(max) {
        const scroll = max < this.box.get_preferred_height(-1)[1];
        const height = Math.floor(max / St.ThemeContext.get_for_stage(global.stage).scale_factor);
        this.actor.style = scroll ? `min-height: ${height}px; max-height: ${height}px;` : null;
        // a scroll view takes the wheel even when it has nothing to scroll, which would keep it from the list around it
        this.actor.vscrollbar_policy = scroll ? St.PolicyType.AUTOMATIC : St.PolicyType.NEVER;
        this.actor.enable_mouse_scrolling = scroll;
    }
}

class Indicator {
    constructor(settings) {
        this.settings = settings;
        this.button = new PanelMenu.Button(0.0, 'Claude & Codex Sessions', false);
        this.box = new St.BoxLayout({ style_class: 'panel-status-menu-box claude-panel' });
        this.button.add_child(this.box);
        // the sessions scroll within half the screen (fit()); the footer under them stays in reach
        this.section = new ScrollSection();
        this.button.menu.addMenuItem(this.section);
        this.button.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
        this.checkItem = new PopupMenu.PopupSwitchMenuItem('', false);
        this.checkId = this.checkItem.connect('toggled', (item, on) => settings.set_boolean('limits-auto-check', on));
        this.button.menu.addMenuItem(this.checkItem);
        this.button.menu.addAction('Settings…', () => openPrefs(settings, 'general'));
        this.button.menu.box.add_style_class_name('claude-menu');
        unhighlightOnLeave(this.button.menu);
        this.openId = this.button.menu.connect('open-state-changed', (menu, open) => {
            if (!open)
                return;
            this.refresh(true);
            if (GLib.get_monotonic_time() / 1e6 - this.polled > 60)
                this.pollLimits(this.unknownLimits());
        });
        // a right click opens the settings window's pages instead (the panel's manager would swap the two menus
        // on hover, as they share their button)
        this.pages = new PopupMenu.PopupMenu(this.button, 0.0, St.Side.TOP);
        this.pages.actor.add_style_class_name('panel-menu');
        for (const [label, page] of PAGES)
            this.pages.addAction(label, () => openPrefs(settings, page));
        unhighlightOnLeave(this.pages);
        Main.uiGroup.add_child(this.pages.actor);
        this.pages.actor.hide();
        // while one of the two is open it holds the pointer, and a click on the button would only close it: the
        // other button opens the other menu instead. Ahead of the managers' handlers, which close on any click.
        const swap = (from, to, button) => from.actor.connect('captured-event', (actor, event) => {
            if (event.type() !== Clutter.EventType.BUTTON_PRESS || event.get_button() !== button ||
                !this.button.contains(global.stage.get_event_actor(event)))
                return Clutter.EVENT_PROPAGATE;
            from.close();
            to.open();
            return Clutter.EVENT_STOP;
        });
        swap(this.button.menu, this.pages, Clutter.BUTTON_SECONDARY);
        swap(this.pages, this.button.menu, Clutter.BUTTON_PRIMARY);
        this.pagesManager = new PopupMenu.PopupMenuManager(this.button);
        this.pagesManager.addMenu(this.pages);
        this.clickId = this.button.connect('event', (actor, event) => {
            if (event.type() !== Clutter.EventType.BUTTON_PRESS || event.get_button() !== Clutter.BUTTON_SECONDARY)
                return Clutter.EVENT_PROPAGATE;
            this.button.menu.close();
            this.pages.toggle();
            return Clutter.EVENT_STOP;
        });
        Main.panel.addToStatusArea('claude-sessions', this.button, 0, settings.get_string('panel-box'));
        this.panelKey = null;
        this.menuKey = null;
        this.timer = null;
        this.limitsTimer = null;
        this.checkTimer = 0;
        this.polled = -Infinity;
        this.sessions = [];             // at the last refresh
        this.checking = new Map();      // agent -> the accounts (`<agent>/<account>`) its limits check asks for
        this.wanted = new Set();        // accounts to ask for their limits next
        this.told = new Set();          // of those, the ones whose refresh button was pressed
        this.working = new Set();       // Codex accounts with a working session at the last refresh
        this.open = new Set();          // accounts with any session
        this.planning = new Set();      // sessions whose resume bin/claude-resume is planning
        this.autoPlanned = new Map();   // session -> the limit (its `updated`) auto-resume planned for, once
        this.waking = false;
        this.timeouts = new Set();
        this.pending = 0;
        this.forced = false;
        this.blocks = [];
        GLib.mkdir_with_parents(LIMITS, 0o755);
        GLib.mkdir_with_parents(RESUME, 0o755);
        this.watch = Gio.File.new_for_path(DIR).monitor_directory(Gio.FileMonitorFlags.NONE, null);
        this.watchId = this.watch.connect('changed', () => this.queueRefresh());
        this.limitsWatch = Gio.File.new_for_path(LIMITS).monitor_directory(Gio.FileMonitorFlags.NONE, null);
        this.limitsWatchId = this.limitsWatch.connect('changed', () => this.queueRefresh());
        this.resumeWatch = Gio.File.new_for_path(RESUME).monitor_directory(Gio.FileMonitorFlags.NONE, null);
        this.resumeWatchId = this.resumeWatch.connect('changed', () => this.queueRefresh());
        this.settingsId = settings.connect('changed', (_, key) => {
            if (key === 'prefs-page')   // only a note for prefs.js
                return;
            if (key === 'refresh-interval')
                this.startTimer();
            if (key === 'limits-interval')
                this.startLimitsTimer();
            if (key === 'limits-auto-check' || key === 'limits-check-minutes')
                this.startCheckTimer();
            if (key === 'limits-auto-check' && settings.get_boolean(key))
                this.pollLimits([...this.open]);
            if (key === 'auto-resume' && !settings.get_boolean(key)) {
                for (const [session, p] of readPlans()) {
                    if (p.auto)
                        GLib.unlink(planPath(session));
                }
            }
            this.panelKey = null;   // redraw both with the new settings
            this.refresh(true);
        });
        this.refresh(true);
        this.startTimer();
        this.startLimitsTimer();
        this.startCheckTimer();
    }

    startLimitsTimer() {
        if (this.limitsTimer)
            GLib.source_remove(this.limitsTimer);
        this.limitsTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, this.settings.get_int('limits-interval'), () => {
            this.pollLimits([...this.working]);
            return GLib.SOURCE_CONTINUE;
        });
    }

    // the timed check of every account's limits (limits-auto-check), and the menu's switch for it
    startCheckTimer() {
        if (this.checkTimer)
            GLib.source_remove(this.checkTimer);
        this.checkTimer = 0;
        const on = this.settings.get_boolean('limits-auto-check');
        const minutes = this.settings.get_int('limits-check-minutes');
        this.checkItem.label.text = `Check usage limits every ${minutes} min`;
        this.checkItem.setToggleState(on);
        if (!on)
            return;
        this.checkTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, minutes * 60, () => {
            this.pollLimits([...this.open]);
            return GLib.SOURCE_CONTINUE;
        });
    }

    // the accounts with open sessions and no limits known yet
    unknownLimits() {
        const limits = readLimits();
        return [...this.open].filter(k => !limits.has(k));
    }

    // whether an account's limits are being asked for, or are about to be
    isChecking(key) {
        return this.wanted.has(key) || [...this.checking.values()].some(keys => keys.includes(key));
    }

    // Ask for the limits of the accounts given (`<agent>/<account>` keys): bin/claude-limits and bin/codex-limits
    // write them to LIMITS, which is watched. As tasks run, Claude's status line records them and the Codex accounts
    // with a working session are asked; the rest is asked for here only by a refresh button (told: those accounts,
    // whose menu is redrawn when their check ends and whose failure is told) or the timed check. Accounts asked for
    // while their agent's check runs wait for the next one.
    pollLimits(keys, told = []) {
        keys.forEach(k => this.wanted.add(k));
        told.forEach(k => {
            this.wanted.add(k);
            this.told.add(k);
        });
        for (const agent of Object.keys(AGENTS)) {
            const asked = [...this.wanted].filter(k => k.startsWith(`${agent}/`));
            if (this.checking.has(agent) || !asked.length)
                continue;
            asked.forEach(k => this.wanted.delete(k));
            const tell = asked.filter(k => this.told.delete(k));
            const accounts = asked.map(k => k.slice(agent.length + 1));
            let proc;
            try {
                // through bash: a release zip or a checkout on a drive without file modes may not keep the x bit
                proc = Gio.Subprocess.new(['bash', script(`${agent}-limits`), ...accounts.map(a => accountDir(agent, a, this.sessions))],
                    Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_PIPE);
            } catch (e) {
                continue;
            }
            this.polled = GLib.get_monotonic_time() / 1e6;
            this.checking.set(agent, asked);
            proc.communicate_utf8_async(null, null, (p, res) => {
                let errors = '';
                try {
                    errors = p.communicate_utf8_finish(res)[2] || '';
                } catch (e) {
                }
                if (this.destroyed)
                    return;
                this.checking.delete(agent);
                for (const key of tell) {
                    const account = key.slice(agent.length + 1);
                    const why = errors.split('\n').find(line => line.startsWith(`${account}: `));
                    if (why)
                        Main.notifyError('Claude & Codex Sessions', `Can’t check the usage limits of ${this.accountName(agent, account)}: ${why.slice(account.length + 2)}`);
                }
                if (tell.length)
                    this.queueRefresh(true);
                this.pollLimits([]);
            });
        }
    }

    // Resume plans: drop those of sessions that are gone or did something else since; plan a limited session's
    // when auto-resume is on and its own hook hasn't (once per limit); and type `continue` in the sessions whose
    // time came that no hook is waking. Returns the plans left.
    resume(sessions) {
        const plans = readPlans();
        const now = GLib.get_real_time() / 1e6;
        for (const [session, p] of plans) {
            const s = sessions.find(x => x.session === session);
            if (!s || (p.made < s.updated && s.state !== 'limited')) {
                GLib.unlink(planPath(session));
                plans.delete(session);
            }
        }
        const auto = this.settings.get_boolean('auto-resume');
        for (const s of sessions) {
            const p = plans.get(s.session);
            if (auto && s.state === 'limited' && (!p || p.made < s.updated)) {
                if (now - s.updated >= PLAN_GRACE && this.autoPlanned.get(s.session) !== s.updated) {
                    this.autoPlanned.set(s.session, s.updated);
                    this.plan(s, true);
                }
            } else if (p?.at > 0 && p.at <= now && s.state !== 'working' && s.state !== 'waiting' &&
                       (!hookWaits(s.pid) || now - p.at > WAKE_GRACE)) {
                this.wake(s);
            }
        }
        return plans;
    }

    // Plan a session's resume for when its account's limit resets (bin/claude-resume plan, with fresh limits)
    plan(s, auto) {
        if (this.planning.has(s.session))
            return;
        let proc;
        try {
            proc = Gio.Subprocess.new(['bash', script('claude-resume'), 'plan', s.session, s.agent,
                accountDir(s.agent, s.account, this.sessions), ...(auto ? ['auto'] : [])],
            Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
        } catch (e) {
            return;
        }
        this.planning.add(s.session);
        proc.wait_async(null, () => {
            this.planning.delete(s.session);
            if (!this.destroyed)
                this.queueRefresh(true);
        });
    }

    // Type `continue` and Enter in the terminal of a session whose resume time came, and say so. Nothing is typed
    // while something else has the keyboard: the next sweep tries again.
    async wake(s) {
        if (this.waking)
            return;
        this.waking = true;
        let why;
        try {
            why = await this.typeContinue(s);
        } catch (e) {
            why = e.message;
        }
        this.waking = false;
        if (this.destroyed || why === 'busy')
            return;
        GLib.unlink(planPath(s.session));
        if (why)
            Main.notifyError('Claude & Codex Sessions', `Can’t resume ${s.project}: ${why}`);
        else
            Main.notify('Claude & Codex Sessions', `Resumed ${s.project}: its usage limit has reset, so “continue” was typed in its terminal`);
    }

    // Through tmux when the session runs in tmux; else into its window, focused for the moment (the focus is then
    // given back) and typed on a virtual keyboard. The text and Enter go apart, or Enter could be taken as part of
    // a paste. Resolves to null once typed, 'busy' to try again later, or why it can't be.
    async typeContinue(s) {
        const env = s.pid ? environ(s.pid) : {};
        if (env.TMUX && env.TMUX_PANE) {
            const tmux = ['tmux', '-S', env.TMUX.split(',')[0], 'send-keys', '-t', env.TMUX_PANE];
            await run([...tmux, '-l', 'continue']);
            await this.wait(200);
            await run([...tmux, 'Enter']);
            return null;
        }
        const win = s.pid && terminalWindow(s.pid);
        if (!win)
            return 'its terminal window was not found';
        if (!keyboardFree())
            return 'busy';
        const previous = global.display.focus_window;
        const giveBack = () => {
            if (previous && previous !== win && previous.get_compositor_private() && global.display.focus_window === win)
                Main.activateWindow(previous, global.display.get_current_time_roundtrip());
        };
        Main.activateWindow(win, global.display.get_current_time_roundtrip());
        for (let i = 0; i < 20 && global.display.focus_window !== win; i++)   // X11 focus takes a moment
            await this.wait(100);
        if (global.display.focus_window !== win)
            return 'its terminal window could not be focused';
        if (!keyboardFree()) {
            giveBack();
            return 'busy';
        }
        const keyboard = inputBackend().get_default_seat().create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        const press = keyval => {
            const time = GLib.get_monotonic_time();
            keyboard.notify_keyval(time, keyval, Clutter.KeyState.PRESSED);
            keyboard.notify_keyval(time, keyval, Clutter.KeyState.RELEASED);
        };
        [...'continue'].forEach(c => press(Clutter.unicode_to_keysym(c.charCodeAt(0))));
        await this.wait(200);
        if (global.display.focus_window !== win)
            return 'the focus moved before Enter could be pressed; “continue” waits in its prompt';
        press(Clutter.KEY_Return);
        await this.wait(300);
        giveBack();
        return null;
    }

    // a promise of `ms` milliseconds, never kept once the indicator is gone
    wait(ms) {
        return new Promise(resolve => {
            if (this.destroyed)
                return;
            const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
                this.timeouts.delete(id);
                resolve();
                return GLib.SOURCE_REMOVE;
            });
            this.timeouts.add(id);
        });
    }

    // A hook writes <session>.json.tmp and renames it over <session>.json: one refresh for the burst of events.
    // force: rebuild the menu even if it is open (for what a click in it asked).
    queueRefresh(force) {
        this.forced ||= force;
        if (this.pending)
            return;
        this.pending = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            this.pending = 0;
            const forced = this.forced;
            this.forced = false;
            this.refresh(forced);
            return GLib.SOURCE_REMOVE;
        });
    }

    // the sweep for what no hook reports: dead processes, Monitor scripts and background shells
    startTimer() {
        if (this.timer)
            GLib.source_remove(this.timer);
        this.timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, this.settings.get_int('refresh-interval'), () => {
            this.refresh(false);
            return GLib.SOURCE_CONTINUE;
        });
    }

    // the states the settings leave out of the top bar and the menu
    hiddenStates() {
        const hidden = new Set();
        if (!this.settings.get_boolean('show-idle'))
            hidden.add('idle');
        if (!this.settings.get_boolean('show-done'))
            hidden.add('done');
        return hidden;
    }

    // [agent, [[account, sessions], ...]] for each agent with sessions, in AGENTS order
    groups(sessions) {
        // the account order set in Settings, then any account it doesn't list yet alphabetically
        const order = this.settings.get_strv('account-order');
        const rank = key => order.includes(key) ? order.indexOf(key) : order.length;
        const groups = [];
        for (const agent of Object.keys(AGENTS)) {
            const byAccount = new Map();
            for (const s of sessions.filter(s => s.agent === agent)) {
                if (!byAccount.has(s.account))
                    byAccount.set(s.account, []);
                byAccount.get(s.account).push(s);
            }
            if (byAccount.size) {
                groups.push([agent, [...byAccount.entries()].sort((a, b) =>
                    rank(accountKey(agent, a[0])) - rank(accountKey(agent, b[0])) || a[0].localeCompare(b[0]))]);
            }
        }
        return groups;
    }

    accountName(agent, account) {
        return this.settings.get_value('account-names').deep_unpack()[accountKey(agent, account)] || account;
    }

    // force: rebuild the menu even when nothing changed (so the ages are fresh when it opens)
    refresh(force) {
        const all = readSessions();
        this.sessions = all;
        const key = s => `${s.agent}/${s.account}`;
        // a Codex account's limits move only while it works: asked for on the limits timer then, and once more
        // when it stops, for what its last turn used (Claude's status line does the same for Claude's)
        const working = new Set(all.filter(s => s.agent === 'codex' && s.state === 'working').map(key));
        const open = new Set(all.map(key));
        const opened = [...open].filter(k => !this.open.has(k));
        this.open = open;
        const stopped = [...this.working].filter(k => !working.has(k));
        this.working = working;
        if (stopped.length)
            this.pollLimits(stopped);
        // an account just opened: ask once if nothing is known of it, so its bars show (always, with timed checks)
        if (opened.length) {
            const known = readLimits();
            this.pollLimits(this.settings.get_boolean('limits-auto-check') ? opened : opened.filter(k => !known.has(k)));
        }
        const plans = this.resume(all);
        const hiddenStates = this.hiddenStates();
        const sessions = all.filter(s => !hiddenStates.has(s.state));
        const hidden = all.length - sessions.length;
        const groups = this.groups(sessions);
        const limits = readLimits();
        const showLimits = this.settings.get_boolean('show-limits');
        const limitsKey = (agent, account) => (limits.get(`${agent}/${account}`)?.windows || []).map(w => Math.round(w.left * 100)).join('/');

        this.button.visible = groups.length > 0 || !this.settings.get_boolean('hide-when-empty');

        const panelKey = groups.map(([agent, accounts]) =>
            `${agent}=` + accounts.map(([a, ss]) => `${a}:${accountState(ss)}:${showLimits ? limitsKey(agent, a) : ''}`).join(',')).join(';');
        if (panelKey !== this.panelKey) {
            this.panelKey = panelKey;
            this.box.destroy_all_children();
            // keep the mark when there is nothing else, so the indicator stays clickable
            if (!groups.length)
                this.box.add_child(mark('claude', 'claude-none'));
            // with sessions of more than one agent, the marks are what tells their lights apart
            const marks = this.settings.get_boolean('show-mark') || groups.length > 1;
            const labels = this.settings.get_boolean('show-account-labels');
            const pulse = this.settings.get_boolean('pulse-waiting');
            for (const [agent, accounts] of groups) {
                const box = new St.BoxLayout({ style_class: 'claude-agent' });
                this.box.add_child(box);
                if (marks)
                    box.add_child(mark(agent));
                for (const [account, ss] of accounts) {
                    const state = accountState(ss);
                    const dot = light(state);
                    box.add_child(dot);
                    if (pulse && state === 'waiting')
                        dot.ease({ opacity: 70, duration: 700, mode: Clutter.AnimationMode.EASE_IN_OUT_SINE, repeatCount: -1, autoReverse: true });
                    if (labels)
                        box.add_child(new St.Label({ text: this.accountName(agent, account), style_class: 'claude-account', y_align: Clutter.ActorAlign.CENTER }));
                    // the shortest and the longest window, stacked: 5h over weekly
                    const windows = limits.get(`${agent}/${account}`)?.windows || [];
                    if (showLimits && windows.length) {
                        const bars = vbox({ style_class: 'claude-bars', y_align: Clutter.ActorAlign.CENTER });
                        for (const w of windows.length > 1 ? [windows[0], windows[windows.length - 1]] : windows)
                            bars.add_child(bar(w.left, PANEL_BAR));
                        box.add_child(bars);
                    }
                }
            }
        }

        const menuKey = `${hidden};` + sessions.map(s => `${s.session}:${s.state}:${s.muted}:${s.message}`).join(',') +
            ';' + [...limits.keys()].map(k => `${k}:${limitsKey(...k.split('/'))}`).join(',') +
            ';' + [...plans].map(([session, p]) => `${session}:${p.at}`).join(',');
        if (force || (menuKey !== this.menuKey && !this.button.menu.isOpen))
            this.buildMenu(groups, hidden, limits, plans);
        this.menuKey = menuKey;
    }

    buildMenu(groups, hidden, limits, plans) {
        // the menus around a hovered session keep hold of it, and would reach for it once destroyed: let it go first
        for (const { list } of this.blocks)
            list._getMenuItems().forEach(item => (item.active = false));
        this.section.removeAll();
        this.blocks = [];   // each account's rows that don't scroll, and its sessions that do, for fit()
        if (!groups.length)
            this.section.addMenuItem(new PopupMenu.PopupMenuItem('No sessions to show', { reactive: false }));
        if (hidden) {
            const note = new PopupMenu.PopupMenuItem(`${hidden} hidden session${hidden === 1 ? '' : 's'} (see Settings)`, { reactive: false });
            note.label.add_style_class_name('claude-hidden-note');
            this.section.addMenuItem(note);
        }
        const now = GLib.get_real_time() / 1e6;
        groups.forEach(([agent, accounts], i) => {
            if (i)
                this.section.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
            const heading = new PopupMenu.PopupBaseMenuItem({ reactive: false, style_class: 'claude-agent-header' });
            heading.add_child(mark(agent));
            heading.add_child(new St.Label({ text: AGENTS[agent].name, style_class: 'claude-agent-label', y_align: Clutter.ActorAlign.CENTER }));
            this.section.addMenuItem(heading);
            for (const [account, ss] of accounts) {
                const key = `${agent}/${account}`;
                const header = new PopupMenu.PopupBaseMenuItem({ reactive: false, style_class: 'claude-header' });
                header.add_child(light(accountState(ss)));
                header.add_child(new St.Label({ text: this.accountName(agent, account), style_class: 'claude-header-label', x_expand: true, y_align: Clutter.ActorAlign.CENTER }));
                header.add_child(this.refreshButton(key));
                this.section.addMenuItem(header);
                const fixed = [header];
                const l = limits.get(key);
                for (const w of l?.windows || [])
                    fixed.push(this.limitItem(w, now));
                if (l && now - l.updated > STALE_LIMITS) {
                    const note = new PopupMenu.PopupMenuItem(`limits as of ${age(now - l.updated)} ago`, { reactive: false, style_class: 'claude-limit' });
                    note.label.add_style_class_name('claude-hidden-note');
                    fixed.push(note);
                }
                fixed.slice(1).forEach(item => this.section.addMenuItem(item));
                const out = (l?.windows || []).some(w => w.left <= 0);
                const list = new ScrollSection();
                this.section.addMenuItem(list);
                for (const s of ss) {
                    const item = this.sessionItem(s, now, plans.get(s.session), out);
                    list.addMenuItem(item);
                    // keyboard focus brings a session into view, in its account's list and in the whole menu
                    item.connect('key-focus-in', () => {
                        ensureVisible(list.actor, item);
                        ensureVisible(this.section.actor, item);
                    });
                }
                this.blocks.push({ fixed, list });
            }
        });
        this.fit();
    }

    // Fit the menu in half the screen. Each account gets an equal share of the height its sessions' list has (what
    // the footer, headings and notes leave), and an account that needs less leaves the rest to the others; its
    // sessions scroll within it. An account always has room for MIN_ROWS sessions: past that, the whole list scrolls.
    fit() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        const height = actor => actor.get_preferred_height(-1)[1];
        const pointer = this.button.menu.actor.get_theme_node();   // the menu's border and arrow
        const room = Math.floor(monitor.height / 2) - pointer.get_length('-arrow-rise') - 2 * pointer.get_length('-arrow-border-width') -
            (height(this.button.menu.box) - height(this.section.actor));
        const blocks = this.blocks.map(({ fixed, list }) => {
            const first = list.box.get_first_child();
            return {
                list, shown: height(list.actor),
                fixed: fixed.reduce((sum, item) => sum + height(item.actor), 0),
                need: height(list.box), row: first ? height(first) : 0,
            };
        });
        let left = room - (height(this.section.box) - blocks.reduce((sum, b) => sum + b.fixed + b.shown, 0));
        let count = blocks.length;
        for (const b of blocks.sort((x, y) => (x.fixed + x.need) - (y.fixed + y.need))) {
            const share = Math.max(left / count, b.fixed + Math.min(b.need, MIN_ROWS * b.row));
            const sessions = Math.min(b.need, share - b.fixed);
            b.list.limit(sessions);
            left -= b.fixed + sessions;
            count--;
        }
        this.section.limit(room);
    }

    // an account's refresh button: asks for its limits now
    refreshButton(key) {
        const button = iconButton('view-refresh-symbolic', 'Check the usage limits now', () => {
            dim(button);
            this.pollLimits([], [key]);
        });
        if (this.isChecking(key))
            dim(button);
        return button;
    }

    // a session's alarm: resume it when its account's limit resets; pressed again (lit), cancelled
    resumeButton(s, planned) {
        const button = iconButton('alarm-symbolic', planned ? 'Cancel the resume' : 'Resume when the usage limit resets', () => {
            dim(button);
            if (planned) {
                cancelPlan(s.session);
                this.queueRefresh(true);
            } else {
                this.plan(s, false);
            }
        });
        if (planned)
            button.add_style_class_name('claude-button-on');
        if (this.planning.has(s.session))
            dim(button);
        return button;
    }

    // the equal shares a window's bar is marked into: weekly-sections for the weekly window, none for the others
    sections(w) {
        return w.minutes === WEEK ? this.settings.get_int('weekly-sections') : 1;
    }

    // a limit window: its name, a bar that empties as it is used, and what is left until when
    limitItem(w, now) {
        const item = new PopupMenu.PopupBaseMenuItem({ reactive: false, style_class: 'claude-limit' });
        item.add_child(new St.Label({ text: windowName(w.minutes), style_class: 'claude-limit-name', y_align: Clutter.ActorAlign.CENTER }));
        item.add_child(bar(w.left, BAR, this.sections(w)));
        const left = `${Math.round(w.left * 100)}% left`;
        if (!w.resets_at) {
            item.add_child(new St.Label({ text: left, style_class: 'claude-limit-text', y_align: Clutter.ActorAlign.CENTER }));
            return item;
        }
        // how long until it resets and the time it resets at, one shown and the other on hover (reset-clock picks
        // which). The two are stacked, the one not shown see-through, so the row keeps the width of the wider and
        // the menu doesn't change shape.
        const stack = new St.Widget({ layout_manager: new Clutter.BinLayout(), reactive: true, track_hover: true, y_align: Clutter.ActorAlign.CENTER });
        const until = new St.Label({ text: `${left}, resets in ${age(w.resets_at - now)}`, style_class: 'claude-limit-text', x_align: Clutter.ActorAlign.START });
        const at = new St.Label({ text: `${left}, resets at ${clock(w.resets_at, now)}`, style_class: 'claude-limit-text', x_align: Clutter.ActorAlign.START });
        stack.add_child(until);
        stack.add_child(at);
        const [shown, hovered] = this.settings.get_boolean('reset-clock') ? [at, until] : [until, at];
        const show = () => {
            shown.opacity = stack.hover ? 0 : 255;
            hovered.opacity = stack.hover ? 255 : 0;
        };
        stack.connect('notify::hover', show);
        show();
        item.add_child(stack);
        return item;
    }

    // plan: its resume plan, if any; out: its account has a window used up
    sessionItem(s, now, plan, out) {
        const item = new PopupMenu.PopupBaseMenuItem({ style_class: 'claude-session' });
        // the menu closes first (itemActivated(), as it would after this handler): Pop Shell ignores a focus change
        // while a menu is open, and would leave the window without its outline
        item.connect('activate', () => {
            this.button.menu.itemActivated();
            focusSession(s);
        });
        const st = STATES[s.state] || STATES.idle;
        item.add_child(light(s.state));
        const detail = s.state === 'waiting' && s.message && this.settings.get_boolean('show-messages') ? `\n<small>${esc(s.message)}</small>` : '';
        const planned = plan?.at > 0;
        const resumes = planned ? `, resumes ${plan.at > now ? `in ${age(plan.at - now)}` : 'now'}` : '';
        const label = new St.Label({ x_expand: true, y_align: Clutter.ActorAlign.CENTER });
        label.clutter_text.set_markup(`<b>${esc(s.project)}</b>  ${st.text}, ${age(now - s.updated)} ago${resumes}${detail}`);
        item.add_child(label);
        item.label_actor = label;

        // the alarm for a session stopped by its limit, or one not busy in an account out of it
        if (planned || s.state === 'limited' || (out && s.state !== 'working' && s.state !== 'waiting'))
            item.add_child(this.resumeButton(s, planned));

        const icon = new St.Icon({ style_class: 'popup-menu-icon' });
        const toggle = new St.Button({ child: icon, style_class: 'claude-button', can_focus: true, y_align: Clutter.ActorAlign.CENTER });
        const show = muted => {
            icon.icon_name = muted ? 'view-conceal-symbolic' : 'view-reveal-symbolic';
            label.opacity = muted ? 110 : 255;
            toggle.accessible_name = muted ? 'Unmute: show this session in the top bar' : 'Mute: hide this session from the top bar';
        };
        show(s.muted);
        toggle.connect('clicked', () => {
            s.muted = !s.muted;
            setMuted(s.session, s.muted);
            show(s.muted);
            this.refresh(false);
        });
        item.add_child(toggle);
        return item;
    }

    destroy() {
        this.destroyed = true;   // for the checks, plans and typing still under way
        this.settings.disconnect(this.settingsId);
        this.settings = null;
        this.watch.disconnect(this.watchId);
        this.watch.cancel();
        this.watch = null;
        this.limitsWatch.disconnect(this.limitsWatchId);
        this.limitsWatch.cancel();
        this.limitsWatch = null;
        this.resumeWatch.disconnect(this.resumeWatchId);
        this.resumeWatch.cancel();
        this.resumeWatch = null;
        if (this.limitsTimer)
            GLib.source_remove(this.limitsTimer);
        this.limitsTimer = null;
        if (this.checkTimer)
            GLib.source_remove(this.checkTimer);
        this.checkTimer = null;
        if (this.pending)
            GLib.source_remove(this.pending);
        this.pending = null;
        if (this.timer)
            GLib.source_remove(this.timer);
        this.timer = null;
        this.timeouts.forEach(id => GLib.source_remove(id));
        this.timeouts.clear();
        this.wanted.clear();   // a check still running asks for nothing more
        this.blocks = [];
        this.sessions = [];

        this.button.menu.disconnect(this.openId);
        this.button.menu.close();
        this.pages.close();
        this.pagesManager.removeMenu(this.pages);
        this.pagesManager = null;
        this.pages.destroy();
        this.pages = null;
        this.button.disconnect(this.clickId);
        this.checkItem.disconnect(this.checkId);
        this.checkItem.destroy();
        this.checkItem = null;
        this.section.destroy();
        this.section = null;
        this.box.destroy();
        this.box = null;
        this.button.destroy();
        this.button = null;
    }
}

export default class ClaudeSessionsExtension extends Extension {
    enable() {
        extension = this;
        this.settings = this.getSettings();
        this.indicator = new Indicator(this.settings);
        // moving to another part of the top bar means re-adding the button there
        this.boxId = this.settings.connect('changed::panel-box', () => {
            this.indicator.destroy();
            this.indicator = new Indicator(this.settings);
        });
    }

    disable() {
        this.settings?.disconnect(this.boxId);
        this.indicator?.destroy();
        this.indicator = null;
        this.settings = null;
        extension = null;
    }
}
