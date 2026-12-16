# GNOME Shell on Arch Linux (the newest GNOME), for the extension's tests (test/run.sh)
ARG BASE=archlinux:latest
FROM ${BASE}
RUN pacman -Syu --noconfirm --needed gnome-shell gnome-shell-extensions dbus dconf glib2 jq python procps-ng mesa \
      cantarell-fonts ttf-dejavu adwaita-icon-theme \
    && pacman -Scc --noconfirm
RUN useradd -m -u 1000 tester
USER tester
ENTRYPOINT ["bash", "/ext/test/in-container.sh"]
