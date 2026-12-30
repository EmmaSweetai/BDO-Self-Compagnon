#!/usr/bin/env python3
"""Build data/matsubs.json — "this material can be replaced by …" for the crafting cards.

Source: data/recipes.json — every material carries a `sub` list (build_data.py reads
BDOCodex's col 9: each ingredient id is followed by the ids that may replace it).
This aggregates those per-material lists over every recipe into
itemId → [substitute names] (data/matsubs.json), which the overlay shows as the 🔁 chip
on the material row and inside the item description.

Run:  python build_data.py && python build_matsubs.py
"""
import json, os, collections

HERE = os.path.dirname(os.path.abspath(__file__))
REC = os.path.join(HERE, 'data', 'recipes.json')
OUT = os.path.join(HERE, 'data', 'matsubs.json')


def main():
    recs = json.load(open(REC, encoding='utf-8'))['recipes']
    agg = collections.defaultdict(set)     # material item id -> substitute names
    nm = {}                                # material item id -> its name
    for r in recs:
        for m in r['m']:
            mid = m.get('id')
            for s in (m.get('sub') or []):
                if not mid or s == m['n']:
                    continue
                agg[mid].add(s)
                nm[mid] = m['n']
    items = {i: {'n': nm[i], 'subs': sorted(s)} for i, s in agg.items() if s}
    payload = {'source': 'data/recipes.json material.sub (BDOCodex: each material id is followed by its substitute ids)',
               'count': len(items), 'items': items}
    json.dump(payload, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    print('matsubs written: %d items' % len(items))
    for i in ('7105', '5403', '8210'):
        print('  %-14s → %s' % (items[i]['n'], ', '.join(items[i]['subs'][:5]) + (' …' if len(items[i]['subs']) > 5 else '')))


if __name__ == '__main__':
    main()
