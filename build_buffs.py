#!/usr/bin/env python3
"""Build data/buffs.json — the 💪 Buff checklist catalogue.

Real data straight from the recipe library: every recipe output whose BDOCodex description
(data/descriptions.json) carries both a "- Effects:" block and a "- Duration:" line is a buff
you can hold up. Effects and duration are parsed from that text, the kind is read from the name
(Elixir / Draught / Perfume / Meal / Food / Misc).

Cost is NOT stored here — it is the live Central Market price fetched at runtime through
market:prices (arsha.io), cached in localStorage by the overlay.

Run:  python build_buffs.py       (after build_data.py + build_descriptions.py)
"""
import json, os, re, collections

HERE = os.path.dirname(os.path.abspath(__file__))
REC = os.path.join(HERE, 'data', 'recipes.json')
DESC = os.path.join(HERE, 'data', 'descriptions.json')
OUT = os.path.join(HERE, 'data', 'buffs.json')

SKIP = re.compile(r'\[Event\]|Lavientia|\bRing\b|Bonfire Tool|Marking Reagent|Secret Book of Florin')


def kind_of(name):
    n = name.lower()
    if 'elixir' in n: return 'Elixir'
    if 'draught' in n: return 'Draught'
    if 'perfume' in n: return 'Perfume'
    if 'meal' in n or 'lunchbox' in n or 'specialty' in n: return 'Meal'
    if re.search(r'scroll|whale tendon|mercenary|spirit essence|breath of', n): return 'Misc'
    return 'Food'


def parse_effects(text):
    m = re.search(r'- Effects:?[ \t]*(.*?)(?=\n[ \t]*\n|\n[ \t]*- |\n[ \t]*※|\Z)', text, re.S)
    if not m:
        return ''
    body = m.group(1)
    lines = [re.sub(r'\s+', ' ', ln).strip(' -•\t') for ln in body.split('\n')]
    lines = [ln for ln in lines if ln]
    # drop flavour tails inside the block
    lines = [re.sub(r'\s*※.*$', '', ln) for ln in lines]
    return ' · '.join(lines)[:300]


def main():
    recs = json.load(open(REC, encoding='utf-8'))['recipes']
    desc = json.load(open(DESC, encoding='utf-8'))
    outs = collections.OrderedDict()
    for r in recs:
        for o in r.get('o') or []:
            if o.get('id') and o.get('n'):
                outs.setdefault(str(o['id']), o['n'])

    items, dropped = [], 0
    for i, name in outs.items():
        t = desc.get(i)
        if not t:
            continue
        dur = re.search(r'- Duration:\s*([^\n]+)', t)
        if not dur or '- Effects' not in t:
            continue
        if SKIP.search(name):
            dropped += 1
            continue
        e = parse_effects(t)
        if not e:
            continue
        items.append({'id': i, 'n': name, 'k': kind_of(name),
                      'dur': re.sub(r'\s+', ' ', dur.group(1)).strip(),
                      'e': e})
    items.sort(key=lambda x: (x['k'], x['n']))
    json.dump({'count': len(items),
               'source': 'data/descriptions.json — recipe outputs with "- Effects:" + "- Duration:"',
               'items': items},
              open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    ks = collections.Counter(x['k'] for x in items)
    print('buffs written: %d (skipped %d: event/ring/tool)' % (len(items), dropped), dict(ks))
    for k in ('Elixir', 'Draught', 'Perfume', 'Meal', 'Food', 'Misc'):
        ex = next((x for x in items if x['k'] == k), None)
        if ex:
            print('  %-8s %s (%s) — %s' % (k, ex['n'], ex['dur'], ex['e'][:120]))


if __name__ == '__main__':
    main()
