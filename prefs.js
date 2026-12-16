/* Claude & Codex Sessions: settings window (GNOME 42 to 49 and later, GTK 4 + libadwaita; an ES module, built for 42-44 by tools/build.py), in three pages: Settings, Colours (what
 * the lights, marks, bars and buttons mean) and About. It opens on the page the extension's menu asks for in
 * prefs-page. Every setting row is bound straight to its GSettings key, so changes apply to the top bar as soon as
 * they are made. Accounts are the config dirs found in ~ (~/.claude -> default, ~/.claude-<id> -> <id>, and the
 * same for ~/.codex, as bin/claude-status-hook names them) plus any account a status file or the saved order
 * mentions. They are saved under extension.js's accountKey(): the bare id for Claude, codex:<id> for Codex. */

// @compat-begin: tools/build.py replaces this block for GNOME 42-44
import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
// @compat-end

function switchRow(settings, key, title, subtitle) {
    const row = new Adw.ActionRow({ title, subtitle: subtitle || '' });
    const toggle = new Gtk.Switch({ valign: Gtk.Align.CENTER });
    settings.bind(key, toggle, 'active', Gio.SettingsBindFlags.DEFAULT);
    row.add_suffix(toggle);
    row.activatable_widget = toggle;
    return row;
}

const AGENTS = { claude: 'Claude Code', codex: 'Codex' };

function accountKey(agent, account) {
    return agent === 'claude' ? account : `${agent}:${account}`;
}

// [agent, account id] of a saved key
function parseKey(key) {
    const colon = key.indexOf(':');
    return colon > 0 && AGENTS[key.slice(0, colon)] ? [key.slice(0, colon), key.slice(colon + 1)] : ['claude', key];
}

// the account key the hook gives a config dir name, or null for anything else in ~
function dirKey(name) {
    const m = /^\.(claude|codex)(?:-(.+))?$/.exec(name);
    return m ? accountKey(m[1], m[2] || 'default') : null;
}

function knownAccounts(settings) {
    const found = new Set(settings.get_strv('account-order'));
    const home = GLib.get_home_dir();
    const status = GLib.build_filenamev([GLib.get_user_cache_dir(), 'claude-status']);
    for (const [dir, fromName] of [[home, true], [status, false]]) {
        try {
            const children = Gio.File.new_for_path(dir).enumerate_children('standard::name,standard::type', Gio.FileQueryInfoFlags.NONE, null);
            let info;
            while ((info = children.next_file(null)) !== null) {
                const name = info.get_name();
                if (fromName) {
                    const key = info.get_file_type() === Gio.FileType.DIRECTORY && dirKey(name);
                    if (key)
                        found.add(key);
                } else if (name.endsWith('.json')) {
                    try {
                        const [, bytes] = GLib.file_get_contents(GLib.build_filenamev([dir, name]));
                        const s = JSON.parse(new TextDecoder().decode(bytes));
                        if (s.account)
                            found.add(accountKey(AGENTS[s.agent] ? s.agent : 'claude', s.account));
                    } catch (e) {
                    }
                }
            }
            children.close(null);
        } catch (e) {
        }
    }
    const order = settings.get_strv('account-order');
    const rank = a => order.includes(a) ? order.indexOf(a) : order.length;
    return [...found].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

// one group per agent, one row per account: a name entry (empty = the id) and up/down buttons that move
// it within its agent; any change saves the full order. An agent with no accounts has its group hidden.
function accountsGroups(settings) {
    const groups = {};
    for (const [agent, name] of Object.entries(AGENTS)) {
        groups[agent] = new Adw.PreferencesGroup({
            title: `${name} accounts`,
            description: 'Name shown for each account, and their order in the top bar and the menu',
        });
    }
    let rows = [];
    const fill = () => {
        rows.forEach(([group, row]) => group.remove(row));
        rows = [];
        const keys = knownAccounts(settings);
        const byAgent = Object.fromEntries(Object.keys(AGENTS).map(agent => [agent, keys.filter(k => parseKey(k)[0] === agent)]));
        for (const [agent, accounts] of Object.entries(byAgent)) {
            const group = groups[agent];
            group.visible = accounts.length > 0;
            accounts.forEach((key, i) => {
                const account = parseKey(key)[1];
                const path = account === 'default' ? `~/.${agent}` : `~/.${agent}-${account}`;
                const row = new Adw.ActionRow({ title: account, subtitle: path });
                const entry = new Gtk.Entry({ valign: Gtk.Align.CENTER, placeholder_text: account, width_chars: 14 });
                entry.text = settings.get_value('account-names').deep_unpack()[key] || '';
                entry.connect('changed', () => {
                    const names = settings.get_value('account-names').deep_unpack();
                    if (entry.text.trim())
                        names[key] = entry.text.trim();
                    else
                        delete names[key];
                    settings.set_value('account-names', new GLib.Variant('a{ss}', names));
                });
                row.add_suffix(entry);
                const move = (icon, to, tooltip) => {
                    const button = new Gtk.Button({ icon_name: icon, valign: Gtk.Align.CENTER, sensitive: to >= 0 && to < accounts.length, tooltip_text: tooltip });
                    button.add_css_class('flat');
                    button.connect('clicked', () => {
                        const order = [...accounts];
                        [order[i], order[to]] = [order[to], order[i]];
                        byAgent[agent] = order;
                        settings.set_strv('account-order', Object.values(byAgent).flat());
                        fill();
                    });
                    row.add_suffix(button);
                };
                move('go-up-symbolic', i - 1, 'Move up');
                move('go-down-symbolic', i + 1, 'Move down');
                group.add(row);
                rows.push([group, row]);
            });
        }
    };
    fill();
    return Object.values(groups);
}

function generalPage(settings) {
    const page = new Adw.PreferencesPage({ name: 'general', title: 'Settings', icon_name: 'preferences-system-symbolic' });

    const sessions = new Adw.PreferencesGroup({ title: 'Sessions', description: 'Which sessions appear in the top bar and the menu' });
    sessions.add(switchRow(settings, 'show-idle', 'Show idle sessions', 'Sessions not doing anything since they started'));
    sessions.add(switchRow(settings, 'show-done', 'Show finished sessions', 'Sessions whose last turn has ended'));
    page.add(sessions);

    const bar = new Adw.PreferencesGroup({ title: 'Top bar' });
    bar.add(switchRow(settings, 'show-mark', 'Show the agent marks', '✳ for Claude Code, >_ for Codex. Always shown when both have sessions'));
    bar.add(switchRow(settings, 'show-account-labels', 'Show account names', 'Next to each account’s light'));
    bar.add(switchRow(settings, 'pulse-waiting', 'Pulse when a session needs you'));
    bar.add(switchRow(settings, 'show-limits', 'Show usage limits in the top bar', 'The 5h and weekly bars after each account’s light, as in the menu'));
    bar.add(switchRow(settings, 'hide-when-empty', 'Hide when there are no sessions to show'));

    const boxes = ['left', 'center', 'right'];
    const position = new Adw.ActionRow({ title: 'Position' });
    const dropdown = Gtk.DropDown.new_from_strings(['Left', 'Center', 'Right']);
    dropdown.valign = Gtk.Align.CENTER;
    dropdown.selected = Math.max(0, boxes.indexOf(settings.get_string('panel-box')));
    dropdown.connect('notify::selected', () => settings.set_string('panel-box', boxes[dropdown.selected]));
    position.add_suffix(dropdown);
    bar.add(position);
    page.add(bar);

    const menu = new Adw.PreferencesGroup({ title: 'Menu' });
    menu.add(switchRow(settings, 'show-messages', 'Show what a waiting session is asking'));
    menu.add(switchRow(settings, 'reset-clock', 'Show when limits reset as a time of day', 'Such as “resets at 19:55”, with the time left on hover. Off, the time left, with the time of day on hover'));
    page.add(menu);

    const limits = new Adw.PreferencesGroup({
        title: 'Usage limits',
        description: 'As sessions work, their limits are updated: Claude Code tells its status line, and Codex is asked. Each account in the menu also has a button to check them now',
    });
    const sections = new Adw.ActionRow({
        title: 'Sections on the weekly bar',
        subtitle: 'Small marks split the weekly bar in the menu into this many equal shares, such as 7 for a day each, to see when a day uses more than its share. 1 for none',
    });
    const sectionsSpin = Gtk.SpinButton.new_with_range(1, 7, 1);
    sectionsSpin.valign = Gtk.Align.CENTER;
    settings.bind('weekly-sections', sectionsSpin, 'value', Gio.SettingsBindFlags.DEFAULT);
    sections.add_suffix(sectionsSpin);
    limits.add(sections);
    limits.add(switchRow(settings, 'limits-auto-check', 'Check them on a timer', 'For every account with a session, even an idle one. Also switched from the menu'));
    const every = new Adw.ActionRow({ title: 'Minutes between checks' });
    const minutes = Gtk.SpinButton.new_with_range(5, 1440, 5);
    minutes.valign = Gtk.Align.CENTER;
    settings.bind('limits-check-minutes', minutes, 'value', Gio.SettingsBindFlags.DEFAULT);
    settings.bind('limits-auto-check', every, 'sensitive', Gio.SettingsBindFlags.GET);
    every.add_suffix(minutes);
    limits.add(every);
    limits.add(switchRow(settings, 'auto-resume', 'Resume sessions when their limit resets',
        'A session stopped by its usage limit carries on once the limit resets: its hook wakes it, or “continue” is typed in its terminal. The alarm button in the menu does it for one session'));
    page.add(limits);

    accountsGroups(settings).forEach(group => page.add(group));

    const advanced = new Adw.PreferencesGroup({ title: 'Advanced' });
    const refresh = new Adw.ActionRow({ title: 'Background check interval', subtitle: 'Seconds between checks for crashed sessions, monitors and background shells. Hook updates show at once.' });
    const spin = Gtk.SpinButton.new_with_range(1, 300, 1);
    spin.valign = Gtk.Align.CENTER;
    settings.bind('refresh-interval', spin, 'value', Gio.SettingsBindFlags.DEFAULT);
    refresh.add_suffix(spin);
    advanced.add(refresh);
    const codex = new Adw.ActionRow({ title: 'Codex limits check interval', subtitle: 'Seconds between asks for the usage limits of Codex accounts with a working session. Idle accounts are not asked. Claude’s come from its sessions.' });
    const limitsSpin = Gtk.SpinButton.new_with_range(60, 3600, 30);
    limitsSpin.valign = Gtk.Align.CENTER;
    settings.bind('limits-interval', limitsSpin, 'value', Gio.SettingsBindFlags.DEFAULT);
    codex.add_suffix(limitsSpin);
    advanced.add(codex);
    page.add(advanced);
    return page;
}

// The lights, marks and bars as extension.js and stylesheet.css draw them (keep the colours alike), on a dark chip
// like the top bar's and the menu's, whatever the window's theme
const CSS = `
.claude-chip { background-color: #242424; border-radius: 8px; padding: 5px 9px; min-width: 22px; }
.claude-light { min-width: 10px; min-height: 10px; border-radius: 99px; }
.claude-limited { background-color: #c01c28; border: 2px solid #ff7b63; min-width: 7px; min-height: 7px; }
.claude-waiting { background-color: #e01b24; box-shadow: 0 0 5px rgba(224, 27, 36, 0.8); }
.claude-working { background-color: #e5a50a; }
.claude-monitor { background-color: #9141ac; }
.claude-shell { background-color: #3584e4; }
.claude-done { background-color: #2ec27e; }
.claude-idle { background-color: #9a9996; }
.claude-muted { border: 2px solid #9a9996; min-width: 6px; min-height: 6px; }
@keyframes claude-pulse { to { opacity: 0.27; } }
.claude-pulse { animation: claude-pulse 700ms ease-in-out infinite alternate; }
.claude-mark { color: #d97757; font-weight: bold; }
.claude-mark-codex { color: #f6f5f4; font-family: monospace; }
.claude-bar { min-height: 6px; border-radius: 3px; background-color: rgba(255, 255, 255, 0.15); }
.claude-bar-fill { min-height: 6px; border-radius: 3px; }
.claude-fill-ok { background-color: #f6f5f4; }
.claude-fill-low { background-color: #e5a50a; }
.claude-tick-fill { background-color: rgba(0, 0, 0, 0.6); }
.claude-tick-track { background-color: rgba(255, 255, 255, 0.6); }
.claude-icon { color: #f6f5f4; }
.claude-icon-on { color: #e5a50a; }
`;

const LIGHTS = [
    ['limited', 'Hit its usage limit', 'Its turn stopped on a usage limit. Clears on its next prompt'],
    ['waiting', 'Needs you', 'A permission prompt or a question. Pulses (Settings → Pulse when a session needs you)'],
    ['working', 'Working', 'Running a turn'],
    ['monitor', 'Monitoring a script', 'Its turn has ended, and a Monitor script it started still runs'],
    ['shell', 'Waiting on a shell', 'Its turn has ended, and a background Bash command still runs'],
    ['done', 'Done', 'Its last turn has ended'],
    ['idle', 'Idle', 'No turn since it started (shown with Settings → Show idle sessions)'],
    ['muted', 'Muted', 'Every session of the account is muted, so its top-bar light is only a ring'],
];

function chip(...children) {
    const box = new Gtk.Box({ css_classes: ['claude-chip'], valign: Gtk.Align.CENTER, halign: Gtk.Align.CENTER, spacing: 6 });
    children.forEach(child => box.append(child));
    return box;
}

function lightWidget(state) {
    return new Gtk.Box({ css_classes: ['claude-light', `claude-${state}`], valign: Gtk.Align.CENTER, halign: Gtk.Align.CENTER });
}

// left: what is left of the window (0..1); sections: equal shares marked on it, as extension.js's bar() does
function barWidget(left, level, sections = 1) {
    const track = new Gtk.Box({ css_classes: ['claude-bar'], valign: Gtk.Align.CENTER, width_request: 48 });
    track.append(new Gtk.Box({ css_classes: ['claude-bar-fill', `claude-fill-${level}`], width_request: Math.round(48 * left), halign: Gtk.Align.START }));
    if (sections < 2)
        return track;
    const overlay = new Gtk.Overlay({ child: track, valign: Gtk.Align.CENTER });
    for (let k = 1; k < sections; k++) {
        overlay.add_overlay(new Gtk.Box({
            css_classes: [k / sections < left ? 'claude-tick-fill' : 'claude-tick-track'],
            halign: Gtk.Align.START, valign: Gtk.Align.END, margin_start: Math.round(48 * k / sections) - 1, width_request: 2, height_request: 3,
        }));
    }
    return overlay;
}

function iconWidget(name, on) {
    return new Gtk.Image({ icon_name: name, css_classes: [on ? 'claude-icon-on' : 'claude-icon'] });
}

function legendRow(widget, title, subtitle) {
    const row = new Adw.ActionRow({ title, subtitle: subtitle || '' });
    row.add_prefix(chip(widget));
    return row;
}

function coloursPage(settings) {
    const page = new Adw.PreferencesPage({ name: 'colours', title: 'Colours', icon_name: 'preferences-color-symbolic' });

    const lights = new Adw.PreferencesGroup({
        title: 'Lights',
        description: 'Each session in the menu has one. In the top bar, each account has the light of its most urgent unmuted session, in this order',
    });
    for (const [state, title, subtitle] of LIGHTS) {
        const light = lightWidget(state);
        lights.add(legendRow(light, title, subtitle));
        if (state === 'waiting') {
            const pulse = () => {
                if (settings.get_boolean('pulse-waiting'))
                    light.add_css_class('claude-pulse');
                else
                    light.remove_css_class('claude-pulse');
            };
            pulse();
            const id = settings.connect('changed::pulse-waiting', pulse);
            light.connect('destroy', () => settings.disconnect(id));
        }
    }
    page.add(lights);

    const marks = new Adw.PreferencesGroup({ title: 'Agents', description: 'In the top bar, each agent’s mark comes before its accounts’ lights' });
    marks.add(legendRow(new Gtk.Label({ label: '✳', css_classes: ['claude-mark'] }), 'Claude Code'));
    marks.add(legendRow(new Gtk.Label({ label: '>_', css_classes: ['claude-mark', 'claude-mark-codex'] }), 'Codex'));
    page.add(marks);

    const limits = new Adw.PreferencesGroup({
        title: 'Usage limits',
        description: 'A bar per window (5h, weekly…) under each account in the menu, and the 5h one over the weekly one after its light in the top bar. A bar empties as the window is used',
    });
    limits.add(legendRow(barWidget(0.7, 'ok'), 'Plenty left', 'More than 20 % of the window left'));
    limits.add(legendRow(barWidget(0.15, 'low'), 'Running low', '20 % or less left'));
    limits.add(legendRow(barWidget(0, 'out'), 'None left', 'Its sessions stop until the window resets'));
    limits.add(legendRow(barWidget(0.55, 'ok', 7), 'Weekly sections',
        'Marks splitting the weekly bar into equal shares in the menu (Settings → Sections on the weekly bar). With 7, a day’s use should take the fill back by one mark at most'));
    page.add(limits);

    const buttons = new Adw.PreferencesGroup({ title: 'Menu buttons' });
    buttons.add(legendRow(iconWidget('view-reveal-symbolic'), 'Mute', 'Keeps a session out of its account’s top-bar light; the crossed eye shows it is muted'));
    buttons.add(legendRow(iconWidget('view-refresh-symbolic'), 'Check the usage limits', 'Asks for an account’s limits and reset times now'));
    buttons.add(legendRow(iconWidget('alarm-symbolic'), 'Resume when the limit resets',
        'On a session stopped by its limit, or one in an account out of it: it carries on once the limit resets'));
    buttons.add(legendRow(iconWidget('alarm-symbolic', true), 'Resume planned', 'The session says when; press again to cancel'));
    page.add(buttons);
    return page;
}

function linkRow(window, title, subtitle, uri) {
    const row = new Adw.ActionRow({ title, subtitle, activatable: true, tooltip_text: uri });
    row.add_suffix(new Gtk.Image({ icon_name: 'web-browser-symbolic' }));
    row.connect('activated', () => openUri(window, uri));
    return row;
}

// Gtk.UriLauncher from GTK 4.10 on (Gtk.show_uri is deprecated there), Gtk.show_uri before
function openUri(window, uri) {
    if (Gtk.UriLauncher)
        new Gtk.UriLauncher({ uri }).launch(window, null, null);
    else
        Gtk.show_uri(window, uri, Gdk.CURRENT_TIME);
}

// CSS from a string: load_from_string from GTK 4.12, load_from_data(text, length) from 4.10, load_from_data(text)
// before
function loadCss(provider, css) {
    if (provider.load_from_string)
        provider.load_from_string(css);
    else if (Gtk.get_major_version() > 4 || Gtk.get_minor_version() >= 10)
        provider.load_from_data(css, -1);
    else
        provider.load_from_data(css);
}

function aboutPage(window, meta) {
    const page = new Adw.PreferencesPage({ name: 'about', title: 'About', icon_name: 'help-about-symbolic' });

    const intro = new Adw.PreferencesGroup();
    const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6, margin_top: 12, margin_bottom: 6 });
    box.append(chip(new Gtk.Label({ label: '✳', css_classes: ['claude-mark'] }), new Gtk.Label({ label: '>_', css_classes: ['claude-mark', 'claude-mark-codex'] })));
    box.append(new Gtk.Label({ label: meta.name, css_classes: ['title-1'], margin_top: 6 }));
    box.append(new Gtk.Label({ label: `Version ${meta['version-name']}`, css_classes: ['dim-label'] }));
    box.append(new Gtk.Label({
        label: 'Lights in the top bar for every Claude Code and Codex session on this computer, across accounts',
        wrap: true, justify: Gtk.Justification.CENTER, max_width_chars: 48, margin_top: 6,
    }));
    intro.add(box);
    page.add(intro);

    const author = new Adw.PreferencesGroup({ title: 'Made by Dhia Ben Hamouda' });
    author.add(linkRow(window, 'GitHub', 'github.com/Dhia-dbh', 'https://github.com/Dhia-dbh'));
    author.add(linkRow(window, 'LinkedIn', 'linkedin.com/in/dhiabenhamouda', 'https://www.linkedin.com/in/dhiabenhamouda/'));
    page.add(author);

    const project = new Adw.PreferencesGroup({ title: 'Project', description: 'Not affiliated with Anthropic or OpenAI' });
    project.add(linkRow(window, 'Source code', meta.url.replace(/^https:\/\//, ''), meta.url));
    project.add(linkRow(window, 'Report an issue', 'Bugs and ideas are welcome', `${meta.url}/issues`));
    project.add(linkRow(window, 'License', 'MIT', `${meta.url}/blob/main/LICENSE`));
    page.add(project);
    return page;
}

export default class ClaudeSessionsPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const provider = new Gtk.CssProvider();
        loadCss(provider, CSS);
        Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION);
        const pages = { general: generalPage(settings), colours: coloursPage(settings), about: aboutPage(window, this.metadata) };
        Object.values(pages).forEach(page => window.add(page));
        // the page the extension's menu asks for: now, and again while the window stays open
        const show = () => {
            const page = pages[settings.get_string('prefs-page')];
            if (!page)
                return;
            window.visible_page = page;
            settings.reset('prefs-page');
        };
        show();
        const id = settings.connect('changed::prefs-page', show);
        window.connect('close-request', () => settings.disconnect(id));
        window.set_default_size(520, 680);
    }
}
