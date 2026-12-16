// A stand-in for systemd-localed (org.freedesktop.locale1), which the tests' bus lacks: GNOME Shell 45 and 47
// crash at start without it (libgnome-desktop asks it for the keyboard layout). A US layout and an English locale.
// Run with gjs on the bus test/session.sh uses as the system bus.
const { Gio, GLib } = imports.gi;

const XML = `<node><interface name="org.freedesktop.locale1">
  <property name="Locale" type="as" access="read"/>
  <property name="VConsoleKeymap" type="s" access="read"/>
  <property name="VConsoleKeymapToggle" type="s" access="read"/>
  <property name="X11Layout" type="s" access="read"/>
  <property name="X11Model" type="s" access="read"/>
  <property name="X11Variant" type="s" access="read"/>
  <property name="X11Options" type="s" access="read"/>
</interface></node>`;

const service = {
    Locale: ['LANG=en_US.UTF-8'],
    VConsoleKeymap: 'us',
    VConsoleKeymapToggle: '',
    X11Layout: 'us',
    X11Model: 'pc105',
    X11Variant: '',
    X11Options: '',
};
const exported = Gio.DBusExportedObject.wrapJSObject(XML, service);
exported.export(Gio.DBus.session, '/org/freedesktop/locale1');
Gio.DBus.session.own_name('org.freedesktop.locale1', Gio.BusNameOwnerFlags.NONE, null, null);
new GLib.MainLoop(null, false).run();
