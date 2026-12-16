# GNOME Shell on Debian or Ubuntu, for the extension's tests (test/run.sh)
ARG BASE
FROM ${BASE}
ENV DEBIAN_FRONTEND=noninteractive
RUN echo "Acquire::Retries \"5\";" > /etc/apt/apt.conf.d/80retries \
    && apt-get update && apt-get install -y --no-install-recommends \
      gnome-shell gnome-shell-extension-prefs dbus dbus-x11 dconf-gsettings-backend dconf-service \
      gsettings-desktop-schemas libglib2.0-bin jq python3 procps libgl1-mesa-dri fonts-cantarell fonts-dejavu-core \
      adwaita-icon-theme \
    && rm -rf /var/lib/apt/lists/*
RUN useradd -m -u 1000 tester 2>/dev/null || (userdel -r ubuntu 2>/dev/null; useradd -m -u 1000 tester)
USER tester
ENTRYPOINT ["bash", "/ext/test/in-container.sh"]
