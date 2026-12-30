"""Zip dist/win-unpacked → dist/BDO-Self-Compagnon-portable.zip (the unzip-and-run portable build).

Run after build_exe.py (win-unpacked only exists right after electron-builder; prune_dist.py deletes it).
"""
import os, sys, zipfile

HERE = os.path.dirname(os.path.abspath(__file__)) if '__file__' in dir() else os.getcwd()
ROOT = r'C:\Users\peter\BDO_Overlay'
SRC = os.path.join(ROOT, 'dist', 'win-unpacked')
DST = os.path.join(ROOT, 'dist', 'BDO-Self-Compagnon-portable.zip')

def main():
    if not os.path.isdir(SRC):
        print('no dist/win-unpacked — run build_exe.py first'); return 1
    if os.path.exists(DST): os.remove(DST)
    n = 0
    with zipfile.ZipFile(DST, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for base, dirs, files in os.walk(SRC):
            for f in files:
                full = os.path.join(base, f)
                rel = os.path.relpath(full, SRC)
                z.write(full, rel); n += 1
    bad = zipfile.ZipFile(DST).testzip()
    print('portable zip %.1f MB, %d entries, bad=%s' % (os.path.getsize(DST) / 1e6, n, bad))
    return 0

if __name__ == '__main__':
    sys.exit(main())
