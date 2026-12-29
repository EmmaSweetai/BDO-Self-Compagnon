#!/usr/bin/env python3
"""Build KB_AMPLIFIED (the ⚡ Amplified Lightstones page in index.html) from the official wiki table.

Source: https://www.naeu.playblackdesert.com/en-us/Wiki?wikiNo=250 — "[Adventurer's Guide] Artifacts &
Lightstones", section "Amplified Lightstone Effects": | Item | Amplified Lightstone Effects | Base
Lightstone Effects |.  data/ls_amplified_raw.json is a snapshot of those rows exactly as the page
returns them (header row included).

Run:  python build_amplified.py
Writes the `const KB_AMPLIFIED = [ ... ];` block right after KB_COMBOS in index.html, one object per
line: {"n": "Fire: Rage", "e": "All AP +4", "b": "All AP +2"} (n = base-stone key, e = amplified
effect, b = base effect).
"""
import json, re, sys, os

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'data', 'ls_amplified_raw.json')
HTML = os.path.join(HERE, 'index.html')


def norm(s):
    s = re.sub(r'\s+', ' ', s or '').strip()
    s = re.sub(r'([A-Za-z])\+', r'\1 +', s)
    return s


def parse_rows(raw):
    rows = []
    for r in raw:
        if len(r) < 3:
            continue
        name, amp, base = (norm(x) for x in r[:3])
        if not name.lower().startswith('amplified lightstone of'):
            continue                      # header row
        key = re.sub(r'^Amplified\s+Lightstone of\s+', '', name).strip()   # "Fire: Rage"
        rows.append({'n': key, 'e': amp, 'b': base})
    return rows


def main():
    raw = json.load(open(RAW, encoding='utf-8'))
    rows = parse_rows(raw)
    if not rows:
        print('ERROR: no amplified lightstone rows found'); sys.exit(1)
    body = ',\n'.join('  ' + json.dumps(x, ensure_ascii=False) for x in rows)
    block = 'const KB_AMPLIFIED = [\n' + body + '\n];'
    html = open(HTML, encoding='utf-8').read()
    m = re.search(r'const KB_AMPLIFIED = \[\n.*?\n\];', html, re.S)
    if m:
        html = html[:m.start()] + block + html[m.end():]
    else:
        cm = re.search(r'const KB_COMBOS = \[\n.*?\n\];', html, re.S)
        if not cm:
            print('ERROR: KB_COMBOS block not found in index.html'); sys.exit(1)
        html = html[:cm.end()] + '\n// ⚡ Amplified Lightstones (wikiNo=250 table: base stone → amplified effect)\n' + block + html[cm.end():]
    open(HTML, 'w', encoding='utf-8', newline='').write(html)
    by = {}
    for x in rows:
        by[x['n'].split(':')[0]] = by.get(x['n'].split(':')[0], 0) + 1
    print('KB_AMPLIFIED written: %d amplified lightstones %s' % (len(rows), by))
    print('sample:', json.dumps(rows[0], ensure_ascii=False))


if __name__ == '__main__':
    main()
