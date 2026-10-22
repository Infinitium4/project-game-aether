"""Prepare an isolated, read-only GitHub deploy identity on the VM (run as operator)."""
import json
import os
import subprocess
from pathlib import Path
from urllib.request import Request, urlopen


if __name__ == "__main__":
    directory = Path.home() / ".ssh"
    directory.mkdir(mode=0o700, exist_ok=True)
    key = directory / "fps_kc_deploy"
    if not key.exists():
        subprocess.run(["ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-C", "fps-kc-vm-read-only", "-f", str(key)], check=True)
    os.chmod(key, 0o600)
    request = Request("https://api.github.com/meta", headers={"User-Agent": "FPS-KC-deployment"})
    with urlopen(request, timeout=15) as response:
        metadata = json.load(response)
    # Host keys come from GitHub's HTTPS API, rather than an unverified SSH scan.
    hosts = directory / "known_hosts_fps_kc"
    hosts.write_text("".join(f"[ssh.github.com]:443 {public_key}\n" for public_key in metadata["ssh_keys"]), encoding="utf-8")
    os.chmod(hosts, 0o600)
    print(key.with_suffix(".pub").read_text().strip())
