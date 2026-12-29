#!/usr/bin/env python3
"""Build KB_COMBOS (the ✨ Lightstone Effects list in index.html) from the official wiki table.

Source: https://www.naeu.playblackdesert.com/en-us/Wiki?wikiNo=246 — "[Adventurer's Guide] Lightstone
Combinations" (the same page the in-app "Wiki ↗" button opens on the Lightstone Effects page).
data/ls_wiki_raw.json is a snapshot of that page's table rows: [[effectCell, stonesCell], ...] exactly
as document.querySelectorAll('table tr') returns them (cell 1 = "[Name] stat lines", cell 2 = one
lightstone per line, "-" = empty slot), header row included.

Run:  python build_lightstone_combos.py
Writes the `const KB_COMBOS = [ ... ];` block in index.html (one JSON object per line, keys n/s/e)
so the app ships the complete, current list of lightstone combinations (combat + life skill) with no
runtime fetch. Previous hand-written 20-entry list was only a subset (missing e.g. Yawning Hedgehog,
Blink of an Eye and every other Flora combo).
"""
import json, re, sys, collections, io, os

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, 'data', 'ls_wiki_raw.json')
HTML = os.path.join(HERE, 'index.html')

SLOT_EMPTY = {'-', '–', '—', ''}

def clean_effect(s):
    s = re.sub(r'\s+', ' ', s or '').strip()
    # "Gathering Mastery+20" -> "Gathering Mastery +20"
    s = re.sub(r'([A-Za-z])\+', r'\1 +', s)
    s = re.sub(r':\s*\+', ' +', s)   # 'Extra AP Against Humans: +3' -> '... Humans +3'
    # the wiki sometimes puts two stats in one paragraph: "Matchlock Reload Speed +10% Hunting EXP +10%"
    s = re.sub(r'(?<=[%\d])\s+(?=[A-Z][a-z])', ' · ', s)
    return s.strip(' ·')

def parse_rows(raw):
    combos, skipped = [], 0
    for row in raw:
        if len(row) < 2:
            skipped += 1; continue
        c1, c2 = row[0], row[1]
        lines = [l.strip() for l in str(c1).split('\n') if l.strip()]
        m = re.match(r'^\[(.+?)\]\s*(.*)$', lines[0] if lines else '', re.S)
        if not m:
            skipped += 1; continue                      # header row: "Combination Effects | Lightstone Combinations"
        name = m.group(1).strip()
        eff_parts = ([m.group(2).strip()] if m.group(2).strip() else []) + lines[1:]
        effect = ' · '.join(x for x in (clean_effect(e) for e in eff_parts) if x)
        stones = [s.strip() for s in str(c2).split('\n') if s.strip()]
        cnt = collections.Counter(s for s in stones if s not in SLOT_EMPTY)
        order = []
        for s in stones:
            if s in SLOT_EMPTY or s in order: continue
            order.append(s)
        parts = []
        for s in order:
            nm = s if s.startswith('Lightstone of') or s.startswith('Iridescent') else 'Lightstone of ' + s
            parts.append(('%d× %s' % (cnt[s], nm)) if cnt[s] > 1 else nm)
        if not name or not parts:
            skipped += 1; continue
        combos.append({'n': name, 's': ' + '.join(parts), 'e': effect})
    return combos, skipped

def main():
    raw = json.load(open(RAW, encoding='utf-8'))
    combos, skipped = parse_rows(raw)
    # stable order: combat combos (no Flora stone) first, then the Flora / life-skill combos, as on the wiki
    names = [c['n'] for c in combos]
    dup = [n for n, k in collections.Counter(names).items() if k > 1]
    if dup:
        print('WARN duplicate names:', dup)
    body = ',\n'.join('  ' + json.dumps(c, ensure_ascii=False) for c in combos)
    block = 'const KB_COMBOS = [\n' + body + '\n];'
    html = open(HTML, encoding='utf-8').read()
    m = re.search(r'const KB_COMBOS = \[\n.*?\n\];', html, re.S)
    if not m:
        print('ERROR: KB_COMBOS block not found in index.html'); sys.exit(1)
    html = html[:m.start()] + block + html[m.end():]
    open(HTML, 'w', encoding='utf-8', newline='').write(html)
    life = sum(1 for c in combos if 'Flora' in c['s'])
    print('KB_COMBOS written: %d combinations (%d combat, %d life skill) · skipped rows %d'
          % (len(combos), len(combos) - life, life, skipped))
    print('sample:', json.dumps(combos[0], ensure_ascii=False))
    print('sample:', json.dumps([c for c in combos if c['n'] == 'Yawning Hedgehog'], ensure_ascii=False))

if __name__ == '__main__':
    main()
