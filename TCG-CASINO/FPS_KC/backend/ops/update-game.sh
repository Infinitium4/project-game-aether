#!/bin/sh
# Run as ckeenan on the dedicated VM. Serialize pushes and deploy the latest main.
set -eu
repository=/home/ckeenan/FPS_KC
mkdir -p /home/ckeenan/.cache
exec 9>/home/ckeenan/.cache/fps-kc-pull.lock
# A push during a build must wait, rather than silently lose its deployment.
flock 9
cd "$repository"
test "$(git branch --show-current)" = main
test -z "$(git status --porcelain)"

while :; do
    git pull --ff-only origin main
    revision=$(git rev-parse --short=12 HEAD)
    current=$(readlink -f /srv/fps-kc/current || true)
    if test "$current" = "/srv/fps-kc/releases/$revision"; then
        echo "Game already running $revision"
        exit 0
    fi
    previous=${current##*/}
    frontend_changed=true
    backend_changed=true
    if test -f "$current/frontend/index.html" && test -x "$current/fps-backend" \
        && git cat-file -e "$previous^{commit}" 2>/dev/null; then
        if git diff --quiet "$previous" HEAD -- frontend contracts; then frontend_changed=false; fi
        if git diff --quiet "$previous" HEAD -- backend/src backend/maps backend/migrations backend/Cargo.toml backend/Cargo.lock backend/build.rs contracts; then backend_changed=false; fi
    fi

    frontend_artifact="$current/frontend"
    backend_artifact="$current/fps-backend"
    if "$frontend_changed"; then
        # npm ci only when the installed dependency manifest has changed.
        dependency_hash=$(cat frontend/package.json frontend/package-lock.json | sha256sum | cut -d ' ' -f 1)
        dependency_stamp=frontend/node_modules/.fps-kc-dependencies
        if ! test -f "$dependency_stamp" || test "$(cat "$dependency_stamp")" != "$dependency_hash"; then
            (cd frontend && npm ci --no-audit --no-fund)
            printf '%s\n' "$dependency_hash" > "$dependency_stamp"
        fi
        (cd frontend && npm run build)
        frontend_artifact="$repository/frontend/dist"
    fi
    if "$backend_changed"; then
        (cd backend && /home/ckeenan/.cargo/bin/cargo build --release --locked -j 2)
        backend_artifact="$repository/backend/target/release/fps-backend"
    fi
    # Full suites remain available on demand; deploys validate builds and readiness.
    if test "${FPS_KC_DEPLOY_TESTS:-false}" = true; then
        (cd frontend && npm test)
        (cd backend && /home/ckeenan/.cargo/bin/cargo test --locked -j 2)
        if test -f /home/ckeenan/.config/fps-kc/test-database.url; then
            (cd backend && TEST_DATABASE_URL=$(cat /home/ckeenan/.config/fps-kc/test-database.url) \
                /home/ckeenan/.cargo/bin/cargo test --locked -j 2 --test persistence -- --ignored)
        fi
    fi
    sudo -n sh backend/ops/install-release.sh "$repository" "$revision" \
        'https://172.16.120.115,http://localhost:5180,http://127.0.0.1:5180' \
        "$backend_artifact" "$frontend_artifact"
    echo "Game deployed: $revision at $(date -u +%Y-%m-%dT%H:%M:%SZ)"
    # Catch a newer push that arrived while building, without waiting for a timer.
done
