"""Build the portable .exe and verify the packed app.asar carries the right version.

electron-builder occasionally packs the *previous* package.json right after a
version bump (exe name is correct, but app.getVersion() inside is one version
behind).  This wrapper checks the asar and rebuilds once if it is stale.

Usage:  python build_exe.py
"""
import hashlib, json, os, re, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PKG = os.path.join(HERE, "package.json")
ASAR = os.path.join(HERE, "dist", "win-unpacked", "resources", "app.asar")


def asar_version():
    if not os.path.exists(ASAR):
        return None
    data = open(ASAR, "rb").read()
    m = re.search(rb'"name": "bdo-crafting-overlay",\s*\r?\n\s*"version": "([0-9.]+)"', data)
    return m.group(1).decode() if m else None


def stamp_manifest(version, exe_path):
    """add the exe block (name + sha256 + size) to dist/release/update.json so packaged builds self-update"""
    man_path = os.path.join(HERE, "dist", "release", "update.json")
    if not os.path.exists(man_path) or not os.path.exists(exe_path):
        return
    man = json.load(open(man_path, encoding="utf-8"))
    if man.get("version") != version:
        print("manifest version %s != exe version %s — not stamping" % (man.get("version"), version))
        return
    h = hashlib.sha256()
    with open(exe_path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    man["exe"] = {"name": os.path.basename(exe_path), "sha256": h.hexdigest(), "size": os.path.getsize(exe_path)}
    open(man_path, "w", encoding="utf-8").write(json.dumps(man, indent=2) + "\n")
    print("manifest: exe block added (%s, %.1f MB, sha256 %s)" % (man["exe"]["name"], man["exe"]["size"] / 1e6, man["exe"]["sha256"][:16] + "…"))


def main():
    want = json.load(open(PKG, encoding="utf-8"))["version"]
    print("package.json version:", want)
    for attempt in (1, 2):
        r = subprocess.run("npm run dist:exe", cwd=HERE, shell=True)
        got = asar_version()
        print(f"attempt {attempt}: exit={r.returncode} asar={got}")
        if r.returncode == 0 and got == want:
            # electron-builder sometimes names the artifact with the previous
            # version it cached; the content is right, so fix the file name.
            dst = os.path.join(HERE, "dist", f"BDO-Self-Compagnon-{want}.exe")
            if not os.path.exists(dst):
                cands = [os.path.join(HERE, "dist", f) for f in os.listdir(os.path.join(HERE, "dist"))
                         if f.startswith("BDO-Self-Compagnon-") and f.endswith(".exe")]
                if cands:
                    src = max(cands, key=os.path.getmtime)
                    os.replace(src, dst)
                    print("renamed", os.path.basename(src), "->", os.path.basename(dst))
            print("OK: %s built with asar %s" % (os.path.basename(dst), got))
            stamp_manifest(want, dst)
            return 0
    print("FAILED: asar version does not match package.json after 2 builds")
    return 1


if __name__ == "__main__":
    sys.exit(main())
