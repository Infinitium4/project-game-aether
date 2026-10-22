#!/bin/sh
# Run from backend/ with a compiled server, frontend dependencies and Playwright.
set -eu
python3 - <<'PY'
import os
from urllib.parse import urlsplit
assert urlsplit(os.environ['TEST_DATABASE_URL']).path.endswith('_test'), 'Use an isolated *_test database'
PY
KC_E2E_USERNAME=$(python3 -c 'import secrets; print("sess_" + secrets.token_hex(8))')
KC_E2E_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')
export KC_E2E_USERNAME KC_E2E_PASSWORD
# Seed a fixture through the domain API: login restoration does not exercise captcha.
cargo run --locked --example seed_browser_test_account
KC_E2E_USERNAME_TWO=$(python3 -c 'import secrets; print("lobby_" + secrets.token_hex(8))')
KC_E2E_PASSWORD_TWO=$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')
export KC_E2E_USERNAME_TWO KC_E2E_PASSWORD_TWO
KC_E2E_USERNAME="$KC_E2E_USERNAME_TWO" KC_E2E_PASSWORD="$KC_E2E_PASSWORD_TWO" cargo run --locked --example seed_browser_test_account
KC_E2E_ADMIN_USERNAME=$(python3 -c 'import secrets; print("admin_" + secrets.token_hex(8))')
KC_E2E_ADMIN_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')
export KC_E2E_ADMIN_USERNAME KC_E2E_ADMIN_PASSWORD
KC_E2E_ADMIN=1 KC_E2E_USERNAME="$KC_E2E_ADMIN_USERNAME" KC_E2E_PASSWORD="$KC_E2E_ADMIN_PASSWORD" cargo run --locked --example seed_browser_test_account
cargo build --locked --bin fps-backend
server_log=$(mktemp)
frontend_log=$(mktemp)
server_pid=
frontend_pid=
cleanup() {
    if test -n "$server_pid"; then kill "$server_pid" 2>/dev/null || true; fi
    if test -n "$frontend_pid"; then kill "$frontend_pid" 2>/dev/null || true; fi
    rm -f "$server_log" "$frontend_log"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
DATABASE_URL="$TEST_DATABASE_URL" AUTH_ALLOW_INSECURE_HTTP=true REQUIRE_AUTH_FOR_V2=true \
    target/debug/fps-backend > "$server_log" 2>&1 &
server_pid=$!
(cd ../frontend && exec node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort) > "$frontend_log" 2>&1 &
frontend_pid=$!
ready=false
for attempt in $(seq 1 30); do
    if curl --fail --silent http://127.0.0.1:3000/health/ready >/dev/null \
        && curl --fail --silent http://127.0.0.1:5173 >/dev/null; then
        ready=true
        break
    fi
    sleep 1
done
if test "$ready" != true; then cat "$server_log" "$frontend_log"; exit 1; fi
node tests/browser-session.cjs
mkdir -p .tools/lobby .tools/economy .tools/performance .tools/admin
node tests/browser-economy.cjs
node tests/browser-performance.cjs
KC_E2E_EXPECT_SKIN=phantom node tests/browser-lobby.cjs
node tests/browser-admin.cjs
