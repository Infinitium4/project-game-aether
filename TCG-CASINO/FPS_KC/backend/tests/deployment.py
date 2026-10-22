"""Exercise incremental deploys with real local Git repositories and fake build tools.

Run on Linux: python3 backend/tests/deployment.py
No production paths, services, credentials or network connections are used.
"""
import os
from pathlib import Path
import subprocess
import tempfile


def run(*args, cwd=None, env=None, check=True):
    return subprocess.run(args, cwd=cwd, env=env, check=check, capture_output=True, text=True)


def write(path, content, executable=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content)
    if executable:
        path.chmod(0o755)


with tempfile.TemporaryDirectory(prefix='fps-deploy-test-') as directory:
    root = Path(directory)
    operator = root / 'operator'
    source = root / 'source'
    checkout = operator / 'FPS_KC'
    releases = root / 'srv/releases'
    log = root / 'build.log'
    fake_bin = root / 'bin'
    origin = root / 'origin.git'
    run('git', 'init', '--bare', str(origin))
    run('git', 'init', '-b', 'main', str(source))
    run('git', 'config', 'user.name', 'Deploy test', cwd=source)
    run('git', 'config', 'user.email', 'deploy-test@example.invalid', cwd=source)
    run('git', 'remote', 'add', 'origin', str(origin), cwd=source)
    for name, content in {
        '.gitignore': 'frontend/node_modules/\nfrontend/dist/\nbackend/target/\n',
        'frontend/package.json': '{}', 'frontend/package-lock.json': '{}',
        'frontend/src/app.txt': 'initial page', 'backend/src/main.rs': 'initial server',
        'backend/ops/install-release.sh': f'''#!/bin/sh
set -eu
release="{releases}/$2"
mkdir -p "$release/frontend"
cp -a "$5/." "$release/frontend/"
cp "$4" "$release/fps-backend"
ln -sfn "$release" "{root}/srv/current"
''',
    }.items():
        write(source / name, content)

    def push(name, content):
        write(source / name, content)
        run('git', 'add', '.', cwd=source)
        run('git', 'commit', '-m', name, cwd=source)
        run('git', 'push', 'origin', 'main', cwd=source)
        return run('git', 'rev-parse', '--short=12', 'HEAD', cwd=source).stdout.strip()

    initial = push('README.md', 'initial')
    run('git', 'clone', '-b', 'main', str(origin), str(checkout))
    release = releases / initial
    write(release / 'frontend/index.html', 'initial page')
    write(release / 'fps-backend', 'initial server', True)
    (root / 'srv/current').symlink_to(release)
    original = (Path(__file__).resolve().parents[1] / 'ops/update-game.sh').read_text()
    script = root / 'deploy.sh'
    write(script, original.replace('/home/ckeenan', str(operator)).replace('/srv/fps-kc', str(root / 'srv')))
    write(fake_bin / 'sudo', '#!/bin/sh\n[ "$1" = -n ] && shift\nexec "$@"\n', True)
    write(fake_bin / 'npm', '''#!/usr/bin/env python3
import os,pathlib,subprocess,sys
p=pathlib.Path.cwd()
with open(os.environ['BUILD_LOG'],'a') as log: log.write('npm '+' '.join(sys.argv[1:])+'\\n')
if sys.argv[1]=='ci': (p/'node_modules').mkdir(exist_ok=True)
if sys.argv[1:]==['run','build']:
 if os.environ.get('FAIL_BUILD'): raise SystemExit(1)
 (p/'dist').mkdir(exist_ok=True)
 (p/'dist/index.html').write_text((p/'src/app.txt').read_text())
 if os.environ.get('PUSH_DURING_BUILD'):
  source=pathlib.Path(os.environ['TEST_SOURCE'])
  marker=source/'backend/src/main.rs'
  if marker.read_text()!='concurrent server':
   marker.write_text('concurrent server')
   for args in [['git','add','.'],['git','commit','-m','concurrent push'],['git','push','origin','main']]: subprocess.run(args,cwd=source,check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
''', True)
    write(operator / '.cargo/bin/cargo', '''#!/usr/bin/env python3
import os,pathlib
p=pathlib.Path.cwd()
with open(os.environ['BUILD_LOG'],'a') as log: log.write('cargo build\\n')
binary=p/'target/release/fps-backend'
binary.parent.mkdir(parents=True,exist_ok=True)
binary.write_text((p/'src/main.rs').read_text())
binary.chmod(0o755)
''', True)
    env = dict(os.environ, PATH=str(fake_bin) + os.pathsep + os.environ['PATH'], BUILD_LOG=str(log), TEST_SOURCE=str(source))

    def deploy(**extra):
        log.write_text('')
        result = run('sh', str(script), env=dict(env, **extra), check=False)
        return result, log.read_text()

    first = push('frontend/src/app.txt', 'first page')
    result, builds = deploy()
    assert result.returncode == 0, result.stderr
    assert 'npm ci' in builds and 'npm run build' in builds and 'cargo' not in builds
    assert (root / 'srv/current/frontend/index.html').read_text() == 'first page'
    push('frontend/src/app.txt', 'second page')
    result, builds = deploy()
    assert result.returncode == 0 and builds == 'npm run build\n', (result.stderr, builds)
    push('frontend/package-lock.json', '{"lockfileVersion":3}')
    result, builds = deploy()
    assert result.returncode == 0 and 'npm ci' in builds and 'npm run build' in builds and 'cargo' not in builds
    push('backend/src/main.rs', 'second server')
    result, builds = deploy()
    assert result.returncode == 0 and builds == 'cargo build\n', (result.stderr, builds)
    assert (root / 'srv/current/frontend/index.html').read_text() == 'second page'
    assert (root / 'srv/current/fps-backend').read_text() == 'second server'
    push('backend/maps/test.json', '{"version":2}')
    result, builds = deploy()
    assert result.returncode == 0 and builds == 'cargo build\n', (result.stderr, builds)
    push('README.md', 'documentation update')
    result, builds = deploy()
    assert result.returncode == 0 and builds == '', (result.stderr, builds)
    previous = (root / 'srv/current').resolve()
    push('frontend/src/app.txt', 'failed page')
    result, builds = deploy(FAIL_BUILD='1')
    assert result.returncode != 0 and (root / 'srv/current').resolve() == previous
    result, builds = deploy(PUSH_DURING_BUILD='1')
    assert result.returncode == 0 and builds == 'npm run build\ncargo build\n', (result.stderr, builds)
    assert (root / 'srv/current/fps-backend').read_text() == 'concurrent server'
    assert (root / 'srv/current/frontend/index.html').read_text() == 'failed page'
    result, builds = deploy()
    assert result.returncode == 0 and builds == ''
    print('PASS: frontend-only, backend-only, dependency reuse, metadata-only, build failure rollback, concurrent push and up-to-date deploys.')
