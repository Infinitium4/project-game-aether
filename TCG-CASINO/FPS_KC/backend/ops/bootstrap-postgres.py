"""Run with sudo on the dedicated Debian VM; credentials never go to stdout."""
import os
import pwd
import secrets
import subprocess
from pathlib import Path


def sql(statement):
    result = subprocess.run(
        ["runuser", "-u", "postgres", "--", "psql", "-X", "-v", "ON_ERROR_STOP=1", "-At"],
        input=statement, capture_output=True, text=True,
    )
    if result.returncode:
        raise SystemExit("PostgreSQL provisioning failed; inspect the server locally")
    return result.stdout.strip()


if __name__ == "__main__":
    if os.geteuid() != 0:
        raise SystemExit("Run as root")
    if sql("SELECT 1 FROM pg_roles WHERE rolname='fps-kc'") != "1":
        sql('CREATE ROLE "fps-kc" LOGIN')
    if sql("SELECT 1 FROM pg_database WHERE datname='fps_kc'") != "1":
        sql('CREATE DATABASE fps_kc OWNER "fps-kc"')

    operator = pwd.getpwnam("ckeenan")
    directory = Path(operator.pw_dir) / ".config" / "fps-kc"
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chown(directory, operator.pw_uid, operator.pw_gid)
    credentials = directory / "test-database.url"
    if not credentials.exists():
        secret = secrets.token_hex(32)
        if sql("SELECT 1 FROM pg_roles WHERE rolname='fps_test'") != "1":
            sql(f"CREATE ROLE fps_test LOGIN PASSWORD '{secret}'")
        else:
            raise SystemExit("fps_test exists without its credential file; refusing to replace credentials")
        credentials.write_text(f"postgresql://fps_test:{secret}@127.0.0.1:5432/fps_kc_test", encoding="utf-8")
        os.chmod(credentials, 0o600)
        os.chown(credentials, operator.pw_uid, operator.pw_gid)
    if sql("SELECT 1 FROM pg_database WHERE datname='fps_kc_test'") != "1":
        sql("CREATE DATABASE fps_kc_test OWNER fps_test")
    config = Path('/etc/fps-kc')
    config.mkdir(mode=0o755, parents=True, exist_ok=True)
    database_env = config / 'database.env'
    if not database_env.exists():
        database_env.write_text('DATABASE_URL=postgresql://fps-kc@localhost/fps_kc?host=/var/run/postgresql\n', encoding='utf-8')
        os.chmod(database_env, 0o600)
    print("Production peer role/database and isolated test database: ready")
