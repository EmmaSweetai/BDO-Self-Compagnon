#!/usr/bin/env python3
"""Build data/matsubs.json — "this material can be replaced by …" for the crafting cards.

Source: data/recipes.json — every material carries a `sub` list (build_data.py reads
BDOCodex's col 9: each ingredient id is followed by the ids that may replace it), plus the
previous data/matsubs.json is kept as a seed (the recipe list shrinks when build_data.py
dedupes rows, the older file has the fuller scrape).

Two passes:
 1. every material → the sub names exactly as scraped (this is the general table);
 2. the BLOOD groups: BDOCodex only prints the substitutes on some recipe rows, so the raw
    table was one-sided — "Pig Blood → Deer, Goat, Llama…" existed while "Sheep Blood" (one of
    those substitutes) had no list at all. Blood substitution is symmetric inside a group, so
    every blood name that touches another blood name is unioned into a family and EVERY member
    gets the full list of the other members. That yields the game's five blood groups:
      Wolf · Flamingo · Rhino · Cheetah Dragon
      Deer · Sheep · Pig · Waragon · Ox · Llama · Goat
      Fox · Marmot · Monkey · Raccoon · Scorpion · Weasel
      Bear · Dinosaur · Lion · Ogre · Troll · Yak
      Bat · Cobra · Kuku Bird · Lizard · Worm

Run:  python build_data.py && python build_matsubs.py
"""
import json, os, re, collections

HERE = os.path.dirname(os.path.abspath(__file__))
REC = os.path.join(HERE, 'data', 'recipes.json')
OUT = os.path.join(HERE, 'data', 'matsubs.json')

# "Wolf Blood", "Cheetah Dragon Blood", "Kuku Bird Blood" … — but not "Legendary Beast's Blood",
# "Sinner's Blood" … (apostrophe = special alchemy reagent, no substitutes in game) nor
# "Blood Ruby" / "Bloody Tree Knot" (not blood at all).
BLOOD = re.compile(r"^[A-Za-z]+(?: [A-Za-z]+)* Blood$")


def main():
    recs = json.load(open(REC, encoding='utf-8'))['recipes']

    # ── 1. everything already in data/matsubs.json stays exactly as it is ──
    try:
        prev = json.load(open(OUT, encoding='utf-8')).get('items') or {}
    except Exception:
        prev = {}
    items = {}
    nm = {}            # item id -> name
    id_of = {}         # name -> item id
    for pid, e in prev.items():
        if not e or not e.get('n'):
            continue
        pid = str(pid)
        items[pid] = {'n': e['n'], 'b': e.get('b') or e['n'],
                      'subs': [x for x in (e.get('subs') or []) if x != e['n']]}
        nm[pid] = e['n']
        id_of.setdefault(e['n'], pid)

    # names / ids seen in the recipes (so a blood that never had an entry can still get one)
    for r in recs:
        for m in r.get('m') or []:
            mid, n = str(m.get('id') or ''), m.get('n')
            if mid and n:
                nm.setdefault(mid, n)
                id_of.setdefault(n, mid)
        for o in r.get('o') or []:
            if o.get('id') and o.get('n'):
                nm.setdefault(str(o['id']), o['n'])
                id_of.setdefault(o['n'], str(o['id']))

    # ── 2. blood groups: close blood ↔ blood edges into families ──
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb

    def blood_edges(name, subs):
        if not BLOOD.match(name):
            return
        for s in subs:
            if BLOOD.match(s):
                union(name, s)

    for e in items.values():
        blood_edges(e['n'], e['subs'])
    for r in recs:
        for m in r.get('m') or []:
            blood_edges(m.get('n') or '', m.get('sub') or [])

    fam = collections.defaultdict(set)
    for x in list(parent):
        fam[find(x)].add(x)
    blood_subs = {}
    for group in fam.values():
        if len(group) < 2:
            continue
        for name in group:
            blood_subs[name] = sorted(x for x in group if x != name)

    # ── 3. write the blood entries (every member lists all the other members) ──
    for name, subs in blood_subs.items():
        mid = id_of.get(name)
        if not mid:
            continue
        e = items.get(mid)
        if e:
            e['subs'] = subs
        else:
            items[mid] = {'n': name, 'b': name, 'subs': subs}

    payload = {'source': 'data/recipes.json material.sub + symmetric blood groups '
                         '(every member of a blood group lists all other members)',
               'count': len(items), 'items': items}
    json.dump(payload, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('matsubs written: %d items' % len(items))
    for name in ('Wolf Blood', 'Sheep Blood', 'Lizard Blood', 'Troll Blood', 'Deer Blood', 'Corn Flour'):
        hit = next((items[i] for i in items if items[i]['n'] == name), None)
        print('  %-14s → %s' % (name, ', '.join(hit['subs']) if hit else '(no entry)'))
    print('  blood items with replacements: %d' % sum(1 for v in items.values() if BLOOD.match(v['n'])))


if __name__ == '__main__':
    main()
