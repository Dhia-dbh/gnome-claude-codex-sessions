# GNOME Shell on Fedora, for the extension's tests (test/run.sh). Releases past their end of life come from
# Fedora's archive.
ARG BASE
FROM ${BASE}
RUN pkgs="gnome-shell gnome-extensions-app dbus-daemon dbus-tools dconf glib2 jq python3 procps-ng mesa-dri-drivers \
      abattis-cantarell-fonts dejavu-sans-fonts adwaita-icon-theme"; \
    dnf -y install --setopt=install_weak_deps=False $pkgs || { \
      sed -i -e 's|^metalink=|#metalink=|' \
        -e 's|^#baseurl=http://download.example/pub/fedora/linux|baseurl=https://dl.fedoraproject.org/pub/archive/fedora/linux|' \
        /etc/yum.repos.d/*.repo && \
      dnf -y install --setopt=install_weak_deps=False $pkgs; } \
    && dnf clean all
# without a session bus for it, IBus makes the headless GNOME Shell 45 and 47 crash at start; no input methods needed
RUN rm -f /usr/bin/ibus-daemon
RUN useradd -m -u 1000 tester
USER tester
ENTRYPOINT ["bash", "/ext/test/in-container.sh"]
