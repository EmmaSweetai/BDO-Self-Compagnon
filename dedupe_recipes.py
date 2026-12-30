#!/usr/bin/env python3
"""Remove duplicate recipes from data/recipes.json (the crafting table).

BDOCodex lists the same recipe several times: the "real" entry (with substitute lists and
output ranges) plus one copy per substitute material (Wheat Flour instead of Corn Flour,
Mineral Water instead of Purified Water, Rhino Hide instead of Ox Hide …), and some rows are
simply repeated.  The overlay merged them into one card with "N ways", so the same recipe
showed up as 2-5 "ways".

This script collapses them:
  1. build the substitution families from the recipes' own `sub` lists (union-find on material names)
  2. key every recipe by (name, [(family, qty) …]) — so a copy written with a substitute material
     lands in the same group as the original
  3. keep the richest copy of each group (most substitute lists, widest output range, xp/lv/weight …
     never a "Simple …" duplicate when a real one exists) and merge the substitute lists of the
     dropped copies into it; drop the rest

Usage:  python dedupe_recipes.py            # rewrite data/recipes.json
        python dedupe_recipes.py --dry      # report only
"""
import collections
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PATH = os.path.join(HERE, 'data', 'recipes.json')
REPORT = os.path.join(HERE, 'data', 'dupes_removed.json')


def dedupe(recipes):
    """Return (kept_recipes, removed_recipes) — kept preserves the original order."""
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

    for r in recipes:
        for m in r.get('m') or []:
            for s in (m.get('sub') or []):
                if s and s != m['n']:
                    union(m['n'], s)

    def key(r):
        return (r['n'].strip().lower(),
                tuple(sorted((find(m['n']), int(m.get('q') or 1)) for m in (r.get('m') or []))))

    def qr(x):
        x = str(x if x not in (None, '') else '1').strip()
        m = re.match(r'^(\d+)\s*~\s*(\d+)$', x)
        if m:
            return int(m.group(1)), int(m.group(2))
        if x.isdigit():
            return int(x), int(x)
        return None

    def outs(r):
        return tuple((o.get('n', ''), o.get('qr') if o.get('qr') not in (None, '') else o.get('q', '1')) for o in (r.get('o') or []))

    def out_compat(a, b):
        """same products, and each amount matches or overlaps (1 vs 1~4 ok · 25 vs 165 not)"""
        oa, ob = outs(a), outs(b)
        if len(oa) != len(ob):
            return False
        for (na, qa), (nb, qb) in zip(oa, ob):
            if na != nb:
                return False
            if str(qa) == str(qb):
                continue
            ra, rb = qr(qa), qr(qb)
            if not ra or not rb:
                return False
            if ra[1] < rb[0] or rb[1] < ra[0]:
                return False
        return True

    buckets = collections.defaultdict(list)
    for i, r in enumerate(recipes):
        buckets[key(r)].append(i)
    # inside one (name, materials) bucket: only copies whose products match are the same recipe
    groups = []
    for idxs in buckets.values():
        clusters = []
        for i in idxs:
            for cl in clusters:
                if out_compat(recipes[cl[0]], recipes[i]):
                    cl.append(i)
                    break
            else:
                clusters.append([i])
        groups.extend(clusters)
    groups = {g[0]: g for g in groups}

    def score(r):
        subs = sum(len(m.get('sub') or []) for m in (r.get('m') or []))
        ranges = sum(1 for o in (r.get('o') or []) if '~' in str(o.get('qr', '')))
        try:
            w = float(r.get('w') or 0)
        except (TypeError, ValueError):
            w = 0.0
        simple = 0 if str(r.get('t', '')).lower().startswith('simple') else 1
        return (subs, ranges, len(r.get('o') or []), int(r.get('xp') or 0), len(str(r.get('lv') or '')), simple, w)

    keep_idx = set()
    removed = []
    groups_collapsed = 0
    for idxs in groups.values():
        if len(idxs) == 1:
            keep_idx.add(idxs[0])
            continue
        groups_collapsed += 1
        best = max(idxs, key=lambda i: (score(recipes[i]), -i))
        keep = recipes[best]
        # merge the substitute lists of the dropped copies into the kept one
        for i in idxs:
            if i == best:
                continue
            for om in (recipes[i].get('m') or []):
                for m in keep['m']:
                    if find(om['n']) == find(m['n']) and int(om.get('q') or 1) == int(m.get('q') or 1):
                        add = [s for s in (om.get('sub') or []) if s != m['n'] and s not in (m.get('sub') or [])]
                        if add:
                            m['sub'] = sorted(set((m.get('sub') or []) + add))
        keep_idx.add(best)
        removed.extend(recipes[i] for i in idxs if i != best)
    kept = [recipes[i] for i in range(len(recipes)) if i in keep_idx]
    return kept, removed, groups_collapsed


def main():
    dry = '--dry' in sys.argv
    payload = json.load(open(PATH, encoding='utf-8'))
    recipes = payload['recipes']
    kept, removed, groups = dedupe(recipes)
    print('recipes: %d → %d  (%d duplicate groups, %d rows removed)' % (len(recipes), len(kept), groups, len(removed)))
    by_type = collections.Counter(r['t'] for r in removed)
    print('removed by type:', dict(by_type))
    # a few visible examples
    names = collections.Counter(r['n'] for r in removed)
    print('top collapsed names:', names.most_common(8))
    for n in ('Beer', 'Oatmeal', 'Honeycomb Cookie', '[Guild] Parchment'):
        was = sum(1 for r in recipes if r['n'] == n)
        now = sum(1 for r in kept if r['n'] == n)
        print('  %-18s %d → %d' % (n, was, now))
    if dry:
        return
    payload['recipes'] = kept
    payload['count'] = len(kept)
    payload['deduped'] = {'groups': groups, 'rows_removed': len(removed), 'rows_before': len(recipes)}
    with open(PATH, 'w', encoding='utf-8') as f:
        json.dump(payload, f, ensure_ascii=False, separators=(',', ':'))
    json.dump([{'n': r['n'], 't': r['t'], 'id': r['id']} for r in removed],
              open(REPORT, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
    print('written:', PATH, round(os.path.getsize(PATH) / 1e6, 2), 'MB  · report:', REPORT)


if __name__ == '__main__':
    main()
