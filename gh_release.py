"""Publish the current release to GitHub Releases (zip + update.json + exe).

Usage:  python gh_release.py            (uses the version in dist/release/update.json)
        python gh_release.py 2.9.0      (must match update.json)

Needs the GitHub CLI (`gh`, authenticated once with `gh auth login`) and a git remote
`origin` pointing at the repo.  Creates/updates the release v<version> with the three
assets and marks it as the latest release.  Update source for the app:

    https://github.com/<owner>/<repo>/releases/latest/download/update.json
"""
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))


def find_gh():
    for c in (os.environ.get("GH_BIN"), shutil.which("gh"),
              os.path.expanduser("~/bin/gh.exe"), os.path.expanduser("~/bin/gh")):
        if c and os.path.exists(c):
            return c
    return None


def sha256(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    gh = find_gh()
    if not gh:
        print("gh CLI not found — install it (winget install GitHub.cli) and run `gh auth login` once")
        return 1

    man_path = os.path.join(HERE, "dist", "release", "update.json")
    if not os.path.exists(man_path):
        print("no dist/release/update.json — run make_release.py first")
        return 1
    man = json.load(open(man_path, encoding="utf-8"))
    version = (sys.argv[1].lstrip("v") if len(sys.argv) > 1 else man.get("version", "")).strip()
    if not version or version != man.get("version"):
        print("version mismatch: argument %r vs update.json %r" % (version, man.get("version")))
        return 1

    files = [os.path.join(HERE, "dist", "release", man["zip"]), man_path]
    exe = man.get("exe")
    if exe:
        exe_path = os.path.join(HERE, "dist", exe["name"])
        if not os.path.exists(exe_path):
            print("manifest offers %s but %s is missing — run build_exe.py" % (exe["name"], exe_path))
            return 1
        got = sha256(exe_path)
        if exe.get("sha256") and got.lower() != exe["sha256"].lower():
            print("exe sha256 does not match the manifest — rebuild/re-stamp the manifest")
            return 1
        files.append(exe_path)
        print("exe     : %s (%.1f MB, sha256 ok)" % (exe["name"], os.path.getsize(exe_path) / 1e6))
        # extra asset with a stable name → https://github.com/<owner>/<repo>/releases/latest/download/BDO-Self-Compagnon.exe
        stable = os.path.join(tempfile.gettempdir(), "BDO-Self-Compagnon.exe")
        shutil.copyfile(exe_path, stable)
        files.append(stable)
    for f in files:
        if not os.path.exists(f):
            print("missing release file:", f)
            return 1

    tag = "v" + version
    body = (man.get("notes") or "").strip() + "\n\n" + \
           f"**Version** {version} · {man.get('date', '')}\n\n" + \
           f"- `{man['zip']}` — sha256 `{man.get('sha256', '')}` (folder / portable app, used by the built-in updater)\n" + \
           (f"- `{exe['name']}` — sha256 `{exe.get('sha256', '')}` (single-file exe, self-updates)\n" if exe else "") + \
           (f"- `BDO-Self-Compagnon.exe` — same file, stable name → **one-click install:** "
            f"https://github.com/EmmaSweetai/BDO-Self-Compagnon/releases/latest/download/BDO-Self-Compagnon.exe\n" if exe else "") + \
           f"- `update.json` — manifest read by the overlay (`releases/latest/download/update.json`)\n"

    exists = subprocess.run([gh, "release", "view", tag], cwd=HERE, capture_output=True, text=True).returncode == 0
    if exists:
        print("release %s exists — uploading/replacing assets" % tag)
        args = [gh, "release", "upload", tag, *files, "--clobber"]
        args += [gh, "release", "edit", tag, "--notes", body, "--latest"]
        for a in ([gh, "release", "upload", tag, *files, "--clobber"],
                  [gh, "release", "edit", tag, "--notes", body, "--latest"]):
            r = subprocess.run(a, cwd=HERE)
            if r.returncode != 0:
                return r.returncode
    else:
        r = subprocess.run([gh, "release", "create", tag, *files,
                            "--title", "BDO Self Compagnon " + tag,
                            "--notes", body, "--latest"], cwd=HERE)
        if r.returncode != 0:
            return r.returncode

    url = subprocess.run([gh, "release", "view", tag, "--json", "url", "-q", ".url"],
                         cwd=HERE, capture_output=True, text=True).stdout.strip()
    print("published:", url)
    print("manifest :", "https://github.com/<owner>/<repo>/releases/latest/download/update.json")
    return 0


if __name__ == "__main__":
    sys.exit(main())
