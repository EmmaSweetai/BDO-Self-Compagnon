"""Build a release for online updates: app zip + update.json manifest.

Usage:
    python make_release.py 2.2.0 ["what changed in this release"]

Output (in dist/release/):
    BDO-Crafting-Overlay-<version>.zip   the app files an update replaces (no node_modules)
    update.json                          manifest the overlay reads: version + zip + sha256

Publish: upload BOTH files to any static host / GitHub release assets, keep them side by side,
then point the overlay at the manifest once:

    update-source.json  (next to the app, or in %APPDATA%\\bdo-crafting-overlay\\):
    { "manifest": "https://your-host.example/bdo/update.json" }

The overlay's ⚙ → ⟳ Update then downloads, checks the sha256, swaps the files and restarts.
"""
import hashlib
import json
import os
import re
import sys
import zipfile
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
APP_FILES = ["index.html", "main.js", "preload.js", "package.json", os.path.join("assets", "tray.png"), os.path.join("assets", "ocr.ps1"), os.path.join("data", "recipes.json"), os.path.join("data", "descriptions.json"), os.path.join("data", "grinditems.json"), os.path.join("data", "pvecombos.json"), os.path.join("data", "matsubs.json"), os.path.join("data", "buffs.json")]


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 1
    version = sys.argv[1].lstrip("v")
    notes = sys.argv[2] if len(sys.argv) > 2 else ""
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        print("version must look like 2.2.0")
        return 1

    # 1) bump package.json
    pkg_path = os.path.join(HERE, "package.json")
    pkg = json.loads(open(pkg_path, encoding="utf-8").read())
    old = pkg.get("version", "0.0.0")
    pkg["version"] = version
    open(pkg_path, "w", encoding="utf-8").write(json.dumps(pkg, indent=2) + "\n")

    # 2) keep the static fallback version in the HTML in sync (overwritten at runtime anyway)
    html_path = os.path.join(HERE, "index.html")
    html = open(html_path, encoding="utf-8").read()
    html = re.sub(r'(<span class="ver" id="ver"[^>]*>)v[\d.]+(</span>)', r"\g<1>v" + version + r"\g<2>", html)
    html = re.sub(r'(<b id="set-ver"[^>]*>)v[\d.]+(</b>)', r"\g<1>v" + version + r"\g<2>", html)
    open(html_path, "w", encoding="utf-8").write(html)

    # 3) zip the app files
    out_dir = os.path.join(HERE, "dist", "release")
    os.makedirs(out_dir, exist_ok=True)
    zip_name = f"BDO-Self-Compagnon-{version}.zip"
    zip_path = os.path.join(out_dir, zip_name)
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for rel in APP_FILES:
            full = os.path.join(HERE, rel)
            if os.path.exists(full):
                z.write(full, rel)

    # 4) manifest with sha256 (the updater verifies the download with it)
    sha = hashlib.sha256(open(zip_path, "rb").read()).hexdigest()
    manifest = {
        "version": version,
        "zip": zip_name,
        "sha256": sha,
        "size": os.path.getsize(zip_path),
        "notes": notes,
        "date": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }
    man_path = os.path.join(out_dir, "update.json")
    open(man_path, "w", encoding="utf-8").write(json.dumps(manifest, indent=2) + "\n")

    print(f"version: {old} -> {version}")
    print(f"zip    : {zip_path}  ({manifest['size'] / 1e6:.2f} MB)")
    print(f"sha256 : {sha}")
    print(f"manifest: {man_path}")
    print()
    print("Publish both files side by side, e.g.:")
    print(f"  https://<your-host>/bdo/update.json")
    print(f"  https://<your-host>/bdo/{zip_name}")
    print()
    print('Then create update-source.json next to the app (or in %APPDATA%\\bdo-crafting-overlay\\):')
    print('  { "manifest": "https://<your-host>/bdo/update.json" }')
    return 0


if __name__ == "__main__":
    sys.exit(main())
