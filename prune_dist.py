#!/usr/bin/env python3
"""Prune dist/ but ALWAYS KEEP the current version + the 3 previous releases.

Standing rule (Stahlee, 2026-12-29): "always keep the 3 previous release".

Keeps, per kept version v:
  dist/BDO-Self-Compagnon-<v>.exe            (one-click build for that version)
  dist/release/BDO-Self-Compagnon-<v>.zip    (app patch zip)
  dist/release/update-<v>.json               (that version's manifest; current one also update.json)
plus dist/BDO-Self-Compagnon-portable.zip and dist/release/update.json for the current version.

Missing kept releases are re-downloaded from GitHub (tag v<v>) and checked against their manifest
sha256/size. Everything older is removed by explicit pattern (old exes/zips, win-unpacked/,
builder-debug.yml, %TEMP%/bdo-overlay-*.zip, scratch updtest/), never a blind keep-set rmtree.

Usage:  python prune_dist.py            # restore + prune
        python prune_dist.py --dry      # show the plan only
"""
import os, re, sys, json, glob, time, shutil, hashlib, subprocess, urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
DIST = os.path.join(ROOT, 'dist')
REL = os.path.join(DIST, 'release')
PFX = 'BDO-Self-Compagnon-'
REPO = 'EmmaSweetai/BDO-Self-Compagnon'
KEEP_PREV = 3
GH = os.path.expanduser('~/bin/gh.exe')
DRY = '--dry' in sys.argv


def vkey(v):
    return tuple(int(x) for x in re.findall(r'\d+', v))[:3]


def current_version():
    with open(os.path.join(ROOT, 'package.json'), encoding='utf-8') as f:
        return json.load(f)['version']


def gh_tags():
    for exe in (GH, 'gh'):
        try:
            out = subprocess.check_output([exe, 'api', f'repos/{REPO}/releases?per_page=30', '--jq', '.[].tag_name'],
                                          text=True, timeout=60, stderr=subprocess.DEVNULL)
            return [t.strip().lstrip('v') for t in out.split() if t.strip()]
        except Exception:
            continue
    return []


def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def fetch(url, dest):
    tmp = dest + '.part'
    req = urllib.request.Request(url, headers={'User-Agent': 'prune_dist'})
    with urllib.request.urlopen(req, timeout=600) as r, open(tmp, 'wb') as f:
        shutil.copyfileobj(r, f)
    os.replace(tmp, dest)


def ensure_release(v, cur):
    """Make sure exe + zip + manifest for version v exist locally and match its manifest."""
    man_path = os.path.join(REL, 'update.json' if v == cur else f'update-{v}.json')
    base = f'https://github.com/{REPO}/releases/download/v{v}/'
    if not os.path.exists(man_path):
        print(f'  fetch manifest v{v}')
        if not DRY:
            try: fetch(base + 'update.json', man_path)
            except Exception as e: print('   ! manifest fetch failed:', e); return
    try:
        man = json.load(open(man_path, encoding='utf-8'))
    except Exception as e:
        print(f'  ! manifest unreadable for v{v}: {e}'); return
    # zip
    zpath = os.path.join(REL, man.get('zip') or f'{PFX}{v}.zip')
    if not os.path.exists(zpath) or (man.get('sha256') and sha256(zpath) != man['sha256']):
        print(f'  fetch zip v{v}')
        if not DRY:
            try: fetch(base + (man.get('zip') or f'{PFX}{v}.zip'), zpath)
            except Exception as e: print('   ! zip fetch failed:', e)
    # exe
    ex = man.get('exe') or {}
    epath = os.path.join(DIST, ex.get('name') or f'{PFX}{v}.exe')
    if not os.path.exists(epath) or (ex.get('sha256') and sha256(epath) != ex['sha256']):
        print(f'  fetch exe v{v}')
        if not DRY:
            try: fetch(base + (ex.get('name') or f'{PFX}{v}.exe'), epath)
            except Exception as e: print('   ! exe fetch failed:', e)
    # verify what we have now
    ok = os.path.exists(zpath) and os.path.exists(epath)
    if ok and man.get('sha256'): ok = sha256(zpath) == man['sha256']
    if ok and ex.get('sha256'): ok = sha256(epath) == ex['sha256']
    print(f'  v{v}: zip={"ok" if os.path.exists(zpath) else "MISSING"} exe={"ok" if os.path.exists(epath) else "MISSING"} manifest={os.path.basename(man_path)} sha={"match" if ok else "MISMATCH"}')


def main():
    cur = current_version()
    online = gh_tags()
    local = []
    for pat in (os.path.join(DIST, PFX + '*.exe'), os.path.join(REL, PFX + '*.zip')):
        for p in glob.glob(pat):
            m = re.search(re.escape(PFX) + r'(\d+\.\d+\.\d+)', os.path.basename(p))
            if m: local.append(m.group(1))
    versions = sorted(set(online + local + [cur]), key=vkey, reverse=True)
    keep = ([cur] + [v for v in versions if v != cur and vkey(v) < vkey(cur)])[:1 + KEEP_PREV]
    keep = sorted(set(keep), key=vkey, reverse=True)
    print('current:', cur, '| keep (current + %d previous):' % KEEP_PREV, ', '.join(keep), '| dry' if DRY else '')

    if not os.path.isdir(REL):
        os.makedirs(REL, exist_ok=True)
    for v in keep:
        ensure_release(v, cur)

    keep_exe = {f'{PFX}{v}.exe' for v in keep}
    keep_zip = {f'{PFX}{v}.zip' for v in keep}
    keep_man = {'update.json'} | {f'update-{v}.json' for v in keep}

    # --- explicit deletes ---
    for f in sorted(os.listdir(DIST)):
        p = os.path.join(DIST, f)
        if f in ('release', 'BDO-Self-Compagnon-portable.zip') or f in keep_exe:
            continue
        if os.path.isdir(p):
            if f == 'win-unpacked':
                print('rmtree', f)
                if not DRY: shutil.rmtree(p, ignore_errors=True)
            continue
        print('rm', f)
        if not DRY:
            for _ in range(10):
                try: os.remove(p); break
                except Exception: time.sleep(2)
    for f in sorted(os.listdir(REL)):
        p = os.path.join(REL, f)
        if f in keep_zip or f in keep_man:
            continue
        print('rm release/' + f)
        if not DRY:
            try: os.remove(p)
            except Exception as e: print('  ! locked', e)
    for p in glob.glob(os.path.join(os.environ.get('TEMP', r'C:\Users\peter\AppData\Local\Temp'), 'bdo-overlay-*.zip')):
        print('rm temp', os.path.basename(p))
        if not DRY:
            try: os.remove(p)
            except Exception: pass
    upd = os.path.join(os.path.dirname(ROOT), r'AppData\Local\hermes\cache\scratch\updtest')
    if os.path.isdir(upd):
        print('rmtree scratch updtest')
        if not DRY: shutil.rmtree(upd, ignore_errors=True)

    if not DRY:
        print('dist:', sorted(os.listdir(DIST)))
        print('release:', sorted(os.listdir(REL)))


if __name__ == '__main__':
    main()
