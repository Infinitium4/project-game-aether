#!/bin/sh
# Run as root on the dedicated Debian VM, after npm build and cargo build --release.
set -eu
umask 077
source_dir=$(realpath "${1:?absolute source directory required}")
release_id=${2:?git commit required}
allowed_origins=${3:?comma-separated browser origins required}
backend_artifact=${4:-$source_dir/backend/target/release/fps-backend}
frontend_artifact=${5:-$source_dir/frontend/dist}
case "$release_id" in *[!a-f0-9]*|'') echo 'Invalid release ID' >&2; exit 1;; esac
test "$(printf '%s' "$release_id" | wc -c)" -ge 7
test -f "$frontend_artifact/index.html"
test -x "$backend_artifact"
release_dir="/srv/fps-kc/releases/$release_id"
previous_release=$(readlink -f /srv/fps-kc/current || true)
if test -e /srv/fps-kc/current && ! test -L /srv/fps-kc/current; then
    echo '/srv/fps-kc/current must be absent or a symbolic link' >&2; exit 1
fi
if ! id fps-kc >/dev/null 2>&1; then
    useradd --system --no-create-home --shell /usr/sbin/nologin fps-kc
fi
install -d -m 755 "$release_dir/frontend" /etc/fps-kc
# Keep the previous transport/auth configuration with the previous binary on failure.
backup_dir=$(mktemp -d /etc/fps-kc/.deploy-XXXXXX)
test ! -f /etc/fps-kc/backend.env || cp -p /etc/fps-kc/backend.env "$backup_dir/backend.env"
cp -p /etc/caddy/Caddyfile "$backup_dir/Caddyfile"
cleanup() {
    result=$?
    trap - EXIT
    if test "$result" -ne 0 && test -n "$previous_release" && test -d "$previous_release"; then
        set +e
        test ! -f "$backup_dir/backend.env" || cp -p "$backup_dir/backend.env" /etc/fps-kc/backend.env
        cp -p "$backup_dir/Caddyfile" /etc/caddy/Caddyfile
        ln -sfn "$previous_release" /srv/fps-kc/.current-next
        mv -Tf /srv/fps-kc/.current-next /srv/fps-kc/current
        systemctl restart fps-kc
        systemctl reload caddy
        echo 'Deployment failed; restored the previous release and configuration' >&2
    fi
    rm -f "$backup_dir/backend.env" "$backup_dir/Caddyfile"
    rmdir "$backup_dir"
    exit "$result"
}
trap cleanup EXIT
cp -a "$frontend_artifact/." "$release_dir/frontend/"
install -m 755 "$backend_artifact" "$release_dir/fps-backend"
restart_backend=false
reload_caddy=false
reload_units=false
if ! cmp -s "$release_dir/fps-backend" "$previous_release/fps-backend"; then restart_backend=true; fi
if ! systemctl is-active --quiet fps-kc; then restart_backend=true; fi
# Accounts require HTTPS (or the authenticated loopback SSH listener) and v2 login.
printf 'BIND_ADDR=127.0.0.1:3000\nALLOWED_ORIGINS=%s\nAUTH_ALLOW_INSECURE_HTTP=false\nREQUIRE_AUTH_FOR_V2=true\nRUST_LOG=fps_backend=info,tower_http=info\n' "$allowed_origins" > /etc/fps-kc/backend.env.next
# Individual administrator hashes are operator configuration and survive deployments.
if test -f /etc/fps-kc/backend.env; then
    sed -n '/^ADMIN_ACCOUNTS=/p' /etc/fps-kc/backend.env >> /etc/fps-kc/backend.env.next
fi
if ! cmp -s /etc/fps-kc/backend.env.next /etc/fps-kc/backend.env; then
    install -m 600 /etc/fps-kc/backend.env.next /etc/fps-kc/backend.env
    restart_backend=true
fi
chmod 600 /etc/fps-kc/backend.env
rm -f /etc/fps-kc/backend.env.next
if ! cmp -s "$source_dir/backend/ops/fps-kc.service" /etc/systemd/system/fps-kc.service; then
    install -m 644 "$source_dir/backend/ops/fps-kc.service" /etc/systemd/system/fps-kc.service
    reload_units=true
    restart_backend=true
fi
if ! cmp -s "$source_dir/backend/ops/fps-kc-update.service" /etc/systemd/system/fps-kc-update.service; then
    install -m 644 "$source_dir/backend/ops/fps-kc-update.service" /etc/systemd/system/fps-kc-update.service
    reload_units=true
fi
if ! cmp -s "$source_dir/backend/ops/update-game.sh" /usr/local/libexec/fps-kc-update-game; then
    install -d -m 755 /usr/local/libexec
    install -m 755 "$source_dir/backend/ops/update-game.sh" /usr/local/libexec/fps-kc-update-game.next
    mv -f /usr/local/libexec/fps-kc-update-game.next /usr/local/libexec/fps-kc-update-game
fi
if ! test -e /etc/caddy/Caddyfile.pre-fps-kc; then
    cp -a /etc/caddy/Caddyfile /etc/caddy/Caddyfile.pre-fps-kc
fi
if ! cmp -s "$source_dir/backend/ops/Caddyfile.lan" /etc/caddy/Caddyfile; then
    caddy validate --config "$source_dir/backend/ops/Caddyfile.lan" --adapter caddyfile
    install -m 644 "$source_dir/backend/ops/Caddyfile.lan" /etc/caddy/Caddyfile
    reload_caddy=true
fi
ln -sfn "$release_dir" /srv/fps-kc/.current-next
mv -Tf /srv/fps-kc/.current-next /srv/fps-kc/current
if "$reload_units"; then systemctl daemon-reload; fi
if ! systemctl is-enabled --quiet fps-kc caddy; then systemctl enable fps-kc caddy; fi
if "$restart_backend"; then systemctl restart fps-kc; fi
if ! systemctl is-active --quiet caddy; then systemctl start caddy
elif "$reload_caddy"; then systemctl reload caddy; fi
curl --max-time 3 --fail --retry 10 --retry-delay 1 --retry-connrefused --silent http://127.0.0.1:3000/health/ready
# Export only the public root, never the CA private key, for clients and TLS probes.
root_cert=/var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt
for attempt in $(seq 1 20); do
    if test -s "$root_cert"; then break; fi
    sleep 1
done
install -m 644 "$root_cert" /etc/fps-kc/lan-root.crt
curl --max-time 3 --fail --retry 10 --retry-delay 1 --retry-connrefused --silent \
    --cacert /etc/fps-kc/lan-root.crt \
    https://172.16.120.115/health/ready
