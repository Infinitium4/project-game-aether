#!/bin/sh
# Run as the operator after registering ~/.ssh/fps_kc_deploy.pub as a read-only deploy key.
set -eu
repository=/home/ckeenan/FPS_KC
ssh_command='/usr/bin/ssh -i /home/ckeenan/.ssh/fps_kc_deploy -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/home/ckeenan/.ssh/known_hosts_fps_kc'
remote=ssh://git@ssh.github.com:443/PignoufCoco/FPS_KC.git
if test -e "$repository" && ! test -d "$repository/.git"; then
    echo 'Target exists and is not a Git repository; preserving it' >&2; exit 1
fi
if ! test -d "$repository/.git"; then
    git -c "core.sshCommand=$ssh_command" clone --branch main "$remote" "$repository"
fi
test "$(git -C "$repository" branch --show-current)" = main
test -z "$(git -C "$repository" status --porcelain)"
git -C "$repository" config --local core.sshCommand "$ssh_command"
git -C "$repository" remote set-url origin "$remote"
git -C "$repository" pull --ff-only origin main
mkdir -p /home/ckeenan/.cache
sudo -n install -m 644 "$repository/backend/ops/fps-kc-pull.service" /etc/systemd/system/fps-kc-pull.service
sudo -n install -m 644 "$repository/backend/ops/fps-kc-pull.timer" /etc/systemd/system/fps-kc-pull.timer
sudo -n systemctl daemon-reload
sudo -n systemctl enable --now fps-kc-pull.timer
sudo -n systemctl start fps-kc-pull.service
systemctl list-timers fps-kc-pull.timer --no-pager
