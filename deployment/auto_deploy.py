#!/usr/bin/python3
"""Root-owned release controller. The checkout and its build always run separately."""
import argparse
import fcntl
import http.client
import json
import os
from pathlib import Path
import pwd
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import urllib.request

REPO = "Orthodox-Metrics-LLC/om-journey"
ORIGIN = "https://github.com/" + REPO + ".git"
ROOT = Path("/opt/om-journey-deploy")
RELEASES = ROOT / "releases"
LEGACY = Path("/var/www/om-journey")
STORE = Path("/var/lib/om-journey")
BACKUPS = Path("/var/backups/om-journey/auto")
APP = "om-journey.service"
BUILDER = "omjourney-build"
SHA = re.compile(r"[0-9a-f]{40}")


def run(*args, timeout=60):
    return subprocess.check_output(args, text=True, timeout=timeout).strip()


def main_sha():
    line = run("git", "ls-remote", "--exit-code", ORIGIN, "refs/heads/main", timeout=25)
    match = re.fullmatch(r"([0-9a-f]{40})\s+refs/heads/main", line)
    if not match:
        raise RuntimeError("Unexpected main ref")
    return match.group(1)


def merge_number(sha, rows):
    if not isinstance(sha, str) or not SHA.fullmatch(sha) or not isinstance(rows, list):
        return None
    for row in rows:
        if not isinstance(row, dict):
            continue
        base = row.get("base") or {}
        number = row.get("number")
        if (row.get("state") == "closed" and row.get("merged_at")
                and row.get("merge_commit_sha") == sha and base.get("ref") == "main"
                and (base.get("repo") or {}).get("full_name") == REPO
                and type(number) is int and number > 0):
            return number
    return None


def merged_pr(sha):
    req = urllib.request.Request(
        f"https://api.github.com/repos/{REPO}/commits/{sha}/pulls?per_page=100",
        headers={"Accept": "application/vnd.github+json", "User-Agent": "om-journey-lan"})
    with urllib.request.urlopen(req, timeout=20) as response:
        if response.geturl() != req.full_url:
            raise RuntimeError("Unexpected repository redirect")
        return merge_number(sha, json.load(response))


def checked(path):
    if path != LEGACY and (path.parent != RELEASES or not SHA.fullmatch(path.name)):
        raise RuntimeError("Unrecognized release path")
    if path.is_symlink() or not path.is_dir():
        raise RuntimeError(f"Missing release directory: {path}")
    return path


def link(name):
    return checked(Path(os.readlink(ROOT / name)))


def point(name, target):
    tmp = ROOT / (name + ".next")
    tmp.unlink(missing_ok=True)
    tmp.symlink_to(checked(target))
    tmp.replace(ROOT / name)


def write(path, value):
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(value + "\n")
    tmp.replace(path)


def legacy_sha():
    owner = pwd.getpwuid((LEGACY / ".git").stat().st_uid).pw_name
    def git(*args):
        return run("runuser", "-u", owner, "--", "git", "--no-optional-locks", "-C", LEGACY, *args)
    if git("status", "--porcelain") or git("branch", "--show-current") != "main":
        raise RuntimeError("Original Journey checkout must be clean and on main")
    url = git("remote", "get-url", "origin")
    if url.removesuffix(".git") not in (ORIGIN[:-4], "git@github.com:" + REPO):
        raise RuntimeError("Unexpected source repository on host")
    sha = git("rev-parse", "HEAD")
    if not SHA.fullmatch(sha):
        raise RuntimeError("Invalid original revision")
    return sha


def service(action):
    subprocess.run(["systemctl", action, APP], check=True, timeout=75)


def read_http(host, port, route):
    conn = http.client.HTTPConnection(host, port, timeout=4)
    try:
        conn.request("GET", route, headers={"Cache-Control": "no-cache"})
        result = conn.getresponse()
        if result.status != 200:
            raise RuntimeError(f"HTTP {result.status} on {route}")
        return result.read()
    finally:
        conn.close()


def probe(host, port, sha):
    health = json.loads(read_http(host, port, "/api/chms/health"))
    if (health.get("status") != "ok" or health.get("demo") is not True
            or "NOT PRODUCTION AUTHENTICATION" not in health.get("authentication", "")):
        raise RuntimeError("Unexpected Journey health response")
    state = json.loads(read_http(host, port, "/api/chms/state"))
    if state["state"]["tenantId"] != "1" or state["context"]["role"] != "parishioner":
        raise RuntimeError("Unexpected Journey storage or role")
    html = read_http(host, port, "/parish")
    if b"/assets/" not in html or b"/@vite/client" in html:
        raise RuntimeError("Built user interface unavailable")
    if sha and json.loads(read_http(host, port, "/journey-release.json"))["sha"] != sha:
        raise RuntimeError("Wrong release is serving traffic")


def check_store():
    # A missing store makes the demo seed a new one. Never send a state
    # request or stop the current writer until existing data is accounted for.
    path = STORE / "chms-demo.json"
    if STORE.is_symlink() or not stat.S_ISREG(path.lstat().st_mode):
        raise RuntimeError("Expected a regular Journey store")
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW), "rb") as stream:
        state = json.load(stream)
    if (state.get("schemaVersion") != 1 or state.get("tenantId") != "1"
            or state.get("settings", {}).get("demo") is not True
            or type(state.get("revision")) is not int or not isinstance(state.get("audit"), list)
            or not isinstance(state.get("receipts"), dict) or not isinstance(state.get("collections"), dict)):
        raise RuntimeError("Invalid Journey data. Existing state left untouched.")


def healthy(target):
    check_store()
    deadline = time.monotonic() + 35
    while True:
        try:
            service("is-active")
            for host, port in (("127.0.0.1", 5188), ("192.168.1.203", 80)):
                probe(host, port, None if target == LEGACY else target.name)
            return
        except (OSError, ValueError, KeyError, RuntimeError, http.client.HTTPException,
                subprocess.CalledProcessError):
            if time.monotonic() >= deadline:
                raise
            time.sleep(1)


def backup():
    # The old service is stopped. Never replace or restore the live JSON here.
    folder = Path(tempfile.mkdtemp(prefix=time.strftime("%Y%m%dT%H%M%SZ-", time.gmtime()), dir=BACKUPS))
    try:
        check_store()
        for suffix in ("", ".backup"):
            source = STORE / ("chms-demo.json" + suffix)
            if suffix and not source.exists():
                continue
            if not stat.S_ISREG(source.lstat().st_mode) or source.stat().st_size == 0:
                raise RuntimeError("Missing or invalid Journey store")
            shutil.copyfile(source, folder / source.name)
        write(folder / "previous-release", str(link("current")))
    except BaseException:
        shutil.rmtree(folder)
        raise
    print("Private pre-switch backup:", folder)
    # Only remove this controller's old snapshots. Manual backups are separate.
    backups = sorted(p for p in BACKUPS.iterdir()
                     if re.fullmatch(r"\d{8}T\d{6}Z-[a-z0-9_]{8}", p.name)
                     and (p / "previous-release").is_file())
    for folder in backups[:-7]:
        shutil.rmtree(folder)


def recover():
    pending = ROOT / "pending"
    if pending.exists():
        old = checked(Path(pending.read_text().strip()))
        print("Restoring prior code:", old)
        check_store()
        if link("current") != old:
            service("stop")
            point("current", old)
        # systemctl start is idempotent when the restored service is active.
        service("start")
        healthy(old)
        pending.unlink()


def switch(target):
    old = link("current")
    checked(target)
    if old == target:
        return
    check_store()
    write(ROOT / "pending", str(old))
    try:
        service("stop")
        backup()
        point("current", target)
        service("start")
        healthy(target)
        point("previous", old)
        (ROOT / "pending").unlink()
    except BaseException:
        recover()
        raise
    print("Journey verified on loopback and LAN:", target)


def build(sha, pr, old_sha):
    if not SHA.fullmatch(sha) or not SHA.fullmatch(old_sha):
        raise RuntimeError("Invalid revision")
    candidate = ROOT / "candidate"
    target = RELEASES / sha
    # Re-enabling after a manual rollback can select the exact sealed build again.
    if (ROOT / "previous").is_symlink() and link("previous") == target:
        if json.loads((target / "dist/journey-release.json").read_text()) != {"sha": sha, "pr": pr}:
            raise RuntimeError("Retained release metadata changed")
        return target
    if candidate.exists():
        for phase in ("prepare", "verify"):
            unit = f"om-journey-build-{phase}.service"
            if subprocess.run(["systemctl", "is-active", "--quiet", unit]).returncode == 0:
                raise RuntimeError("Another build is still running")
        shutil.rmtree(candidate)
    candidate.mkdir(mode=0o755)
    shutil.chown(candidate, user=BUILDER, group=BUILDER)
    # Each phase has a private cgroup. Stop all build children before sealing.
    for phase in ("prepare", "verify"):
        isolation = (["-p", "CacheDirectory=om-journey-build", "-p", "CacheDirectoryMode=0700",
                      "--setenv=HOME=/var/cache/om-journey-build"] if phase == "prepare" else
                     ["-p", "PrivateNetwork=yes", "-p", "InaccessiblePaths=/var/cache/om-journey-build",
                      "--setenv=HOME=/tmp"])
        subprocess.run([
            "systemd-run", "--wait", "--pipe", "--collect", "--service-type=exec",
            f"--unit=om-journey-build-{phase}", f"--uid={BUILDER}", f"--gid={BUILDER}",
            f"--working-directory={candidate}", "-p", "RuntimeMaxSec=15min",
            "-p", "NoNewPrivileges=yes", "-p", "ProtectSystem=strict",
            "-p", "ProtectHome=yes", "-p", "PrivateTmp=yes", "-p", "UMask=0022",
            "-p", f"ReadWritePaths={candidate}", *isolation,
            "/bin/bash", str(ROOT / "build.sh"), phase, sha, old_sha
        ], check=True, timeout=960)
    # Delete Git metadata and seal the tree. Never follow a checkout symlink as root.
    shutil.rmtree(candidate / ".git")
    for path in (candidate, candidate / "dist", candidate / "node_modules"):
        if not stat.S_ISDIR(path.lstat().st_mode):
            raise RuntimeError("Invalid release directory")
    for path in (candidate / "dist/index.html", candidate / "node_modules/vite/bin/vite.js"):
        if not path.resolve().is_relative_to(candidate) or not path.is_file():
            raise RuntimeError("Missing release file")
    subprocess.run(["chown", "-hR", "root:root", candidate], check=True)
    subprocess.run(["chmod", "-R", "go-w", candidate], check=True)
    candidate.chmod(0o755)
    cache = candidate / "node_modules/.vite-temp"
    if cache.exists():
        shutil.rmtree(cache)
    cache.mkdir()
    shutil.chown(cache, group="omjourney")
    cache.chmod(0o770)
    marker = candidate / "dist/journey-release.json"
    marker.unlink(missing_ok=True)
    marker.write_text(json.dumps({"sha": sha, "pr": pr}) + "\n")
    marker.chmod(0o644)
    if target.exists():
        if link("current") == target:
            raise RuntimeError("Refusing to replace a retained release")
        shutil.rmtree(target)
    candidate.rename(target)
    return target


def prune():
    keep = {link("current"), link("previous")}
    for item in RELEASES.iterdir():
        if SHA.fullmatch(item.name) and item not in keep and item.is_dir() and not item.is_symlink():
            shutil.rmtree(item)


def update():
    recover()
    current = link("current")
    old_sha = legacy_sha() if current == LEGACY else current.name
    sha = main_sha()
    if current != LEGACY and old_sha == sha:
        print("Already current:", sha)
        return
    failure = ROOT / "failed"
    if failure.exists() and failure.read_text().strip() == sha and time.time() - failure.stat().st_mtime < 1800:
        print("Backoff for failed revision:", sha)
        return
    pr = merged_pr(sha)
    if not pr:
        print("Waiting for a merged PR at main:", sha)
        return
    print(f"Preparing merged PR #{pr} at {sha}")
    healthy(current)
    try:
        target = build(sha, pr, old_sha)
        if main_sha() != sha:
            print("A newer main arrived during build. Skipping superseded release.")
            return
        if link("current") != current or (current == LEGACY and legacy_sha() != old_sha):
            raise RuntimeError("Current deployment changed during build")
        switch(target)
    except Exception:
        write(failure, sha)
        raise
    failure.unlink(missing_ok=True)
    prune()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--preflight", action="store_true")
    parser.add_argument("--rollback", action="store_true")
    parser.add_argument("--retry", action="store_true")
    args = parser.parse_args()
    os.umask(0o077)
    if args.preflight:
        checked(LEGACY)
        print("Original Journey checkout:", legacy_sha())
        healthy(LEGACY)
        sha = main_sha()
        print("GitHub main:", sha, "merged PR:", merged_pr(sha))
        return
    with (ROOT / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        if args.rollback:
            if subprocess.run(["systemctl", "is-active", "--quiet", "om-journey-update.timer"]).returncode == 0:
                sys.exit("Disable the update timer before manual rollback.")
            recover()
            switch(link("previous"))
        else:
            if args.retry:
                (ROOT / "failed").unlink(missing_ok=True)
            update()


if __name__ == "__main__":
    main()
