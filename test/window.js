// A window that stands in for a session's terminal: writes the line entered in it to the file given.
imports.gi.versions.Gtk = '4.0';
const { Gio, GLib, Gtk } = imports.gi;

const app = new Gtk.Application({ application_id: 'local.test.window', flags: Gio.ApplicationFlags.NON_UNIQUE });
app.connect('activate', () => {
    const entry = new Gtk.Entry();
    entry.connect('activate', () => GLib.file_set_contents(ARGV[0], entry.text));
    const window = new Gtk.ApplicationWindow({ application: app, title: 'raiseme', child: entry });
    entry.grab_focus();
    window.present();
});
app.run([]);
