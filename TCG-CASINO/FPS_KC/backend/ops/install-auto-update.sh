#!/bin/sh
# Existing operator owns the checkout and has sudo on this dedicated VM.
set -eu
cd /home/ckeenan/FPS_KC
test -z "$(git status --porcelain)"
sudo -n install -d -m 755 /usr/local/libexec
sudo -n install -m 755 backend/ops/update-game.sh /usr/local/libexec/fps-kc-update-game
sudo -n install -m 644 backend/ops/fps-kc-update.service /etc/systemd/system/fps-kc-update.service
sudo -n install -m 644 backend/ops/fps-kc-update.timer /etc/systemd/system/fps-kc-update.timer
sudo -n systemctl daemon-reload
sudo -n systemctl enable --now fps-kc-update.timer
sudo -n systemctl start --no-block fps-kc-update.service
systemctl list-timers fps-kc-update.timer --no-pager
