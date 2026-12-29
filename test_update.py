"""Make this PC look like an older install so ⚙ → ⟳ Update has something to download.

Reads the release offered by the local host (dist/release/update.json), sets package.json's
version to just below it, and relaunches the overlay. Then click ⚙ → ⟳ Update in the overlay:
it should say "Downloading vX…", verify sha256, restart itself and come back on the new version.

Usage:  python test_update.py [--no-launch]
"""
import json
import os
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
MANIFEST = "http://127.0.0.1:8766/release/update.json"


def main():
    man = json.load(open(os.path.join(HERE, "dist", "release", "update.json"), encoding="utf-8"))
    offered = man["version"]
    parts = [int(x) for x in offered.split(".")]
    if parts[2] > 0:
        parts[2] -= 1
    elif parts[1] > 0:
        parts[1] -= 1
        parts[2] = 99
    else:
        parts[0] -= 1
        parts[1] = parts[2] = 99
    older = ".".join(map(str, parts))

    pkg_path = os.path.join(HERE, "package.json")
    pkg = json.loads(open(pkg_path, encoding="utf-8").read())
    cur = pkg.get("version")
    pkg["version"] = older
    open(pkg_path, "w", encoding="utf-8").write(json.dumps(pkg, indent=2) + "\n")
    print(f"version marker: {cur} -> {older}   (host offers {offered})")

    try:
        urllib.request.urlopen(MANIFEST, timeout=3).read()
    except Exception as e:
        print(f"!! update host is not answering at {MANIFEST} — run 'Host Updates.bat' first ({e})")
        if "--no-launch" not in sys.argv:
            input("Press Enter to exit…")
        return 1

    if "--no-launch" in sys.argv:
        return 0

    # close the running overlay (only the BDO_Overlay instance)
    ps = ("Get-CimInstance Win32_Process -Filter \"Name='electron.exe'\" | "
          "Where-Object { $_.CommandLine -like '*BDO_Overlay*' } | "
          "ForEach-Object { Stop-Process -Id $_.ProcessId -Force }")
    subprocess.run(["powershell", "-NoProfile", "-Command", ps], capture_output=True)
    time.sleep(1.5)
    subprocess.Popen(["cmd", "/c", os.path.join(HERE, "Start BDO Overlay.bat")],
                     creationflags=subprocess.CREATE_NEW_PROCESS_GROUP, close_fds=True)
    print(f"overlay relaunched reporting v{older} — now click ⚙ → ⟳ Update (should become v{offered})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
