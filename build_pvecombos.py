#!/usr/bin/env python3
"""Build data/pvecombos.json from the class combo reference pages in C:/Users/peter/sites.

Source of truth = the "BDO Combo Benchmarks" pages in C:/Users/peter/sites (each folder is one
class's interactive AI PvE infinite-combo viewer). This script reads index.html (cards: spec,
title, subtitle, %/s range, credit) and each page's `DATA = {...}` blob, normalises the three
data shapes found there into ONE schema, and writes data/pvecombos.json for the overlay's Wiki.

Shapes handled
  A  { variantKey: {key,name,note,total,time,avg,combo,steps:[{input,skill,variant,group,tags,risk,dmg,t,dps}]} }   (seraph)
  B  { combos: [ {id,name,note,steps:[{n,inp,d:[nonBSR,BSR],f:[frames]}]} ] }                                       (wizard, witch)
     → avg/time/total parsed out of the note ("844,238.80% / 9.917 s / <b>85,133.32 %/s</b>")
  C  { skills:[{n,inp,…}], combos:{ key:{name,steps:[name,…],t,d,dps,note} } }                                      (drakania, agent, maegu)
     → each step string is matched to the skills table for its key combo (input)

Normalised variant: {k,n,no,avg,time,total,combo,steps:[{i,s,v,g,tg,t,d,p}]}
  i = key combo (input)   s = skill name   v = variant   g = group   tg = tags   t = seconds
  d = damage %            p = %/s

Usage:  python build_pvecombos.py [--sites C:/Users/peter/sites]
"""
import os, re, sys, json, html as htmlmod, datetime

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, 'data', 'pvecombos.json')
SITES = r'C:\Users\peter\sites'
# folder → (id, short label used when the index card is missing)
FOLDERS = [
    ('seraph-sacra',      'seraph-sacra',      'Seraph · Sacra'),
    ('maegu-succession',  'maegu-succession',  'Maegu · Succession'),
    ('drakania-awakening','drakania-awakening','Drakania · Awakening'),
    ('agent-awakening',   'agent-awakening',   'Agent · Awakening'),
    ('wizard-succession', 'wizard-succession', 'Wizard · Succession'),
    ('witch-succession',  'witch-succession',  'Witch · Succession'),
]


def strip_tags(s):
    return re.sub(r'\s+', ' ', htmlmod.unescape(re.sub(r'<[^>]+>', ' ', str(s or '')))).strip()


def extract_data(html):
    """Return the parsed DATA object of a combo viewer page (brace-balanced JS object literal)."""
    i = html.find('DATA = ')
    if i < 0:
        return None
    j = html.index('{', i)
    depth, k, in_str, esc = 0, j, False, False
    while k < len(html):
        c = html[k]
        if in_str:
            if esc: esc = False
            elif c == chr(92): esc = True
            elif c == '"': in_str = False
        else:
            if c == '"': in_str = True
            elif c == '{': depth += 1
            elif c == '}':
                depth -= 1
                if depth == 0: break
        k += 1
    blob = html[j:k + 1]
    try:
        return json.loads(blob)
    except Exception:
        fixed = re.sub(r',(\s*[}\]])', r'\1', blob)
        fixed = re.sub(r'([{,]\s*)([A-Za-z_]\w*)(\s*:)', r'\1"\2"\3', fixed)
        return json.loads(fixed)


def parse_index(html):
    """Cards of the BDO Combo Benchmarks index → {folder: {spec,title,sub,lo,hi,src}}."""
    cards = {}
    for m in re.finditer(r'<a class="card" href="([a-z0-9-]+)/index\.html"[^>]*>(.*?)</a>', html, re.S):
        folder, body = m.group(1), m.group(2)

        def grab(cls):
            mm = re.search(r'<span class="%s">(.*?)</span>' % cls, body, re.S)
            return strip_tags(mm.group(1)) if mm else ''
        big = re.search(r'<span class="big">(.*?)<small>', body, re.S)
        nums = re.findall(r'[\d,]+', big.group(1)) if big else []
        cards[folder] = {
            'spec': grab('tag'), 'title': grab('h2'), 'sub': grab('sub'), 'src': grab('src'),
            'lo': float(nums[0].replace(',', '')) if len(nums) > 0 else None,
            'hi': float(nums[1].replace(',', '')) if len(nums) > 1 else None,
        }
    return cards


def num(x, n=1):
    try: return round(float(x), n)
    except Exception: return None


def step(i='', s='', v='', g='', tg=None, r='', t=None, d=None, p=None, sa=False):
    return {'i': str(i or ''), 's': str(s or ''), 'v': str(v or ''), 'g': str(g or ''), 'tg': list(tg or []),
            'r': str(r or ''), 't': num(t, 3), 'd': num(d, 0), 'p': num(p, 0), 'sa': bool(sa)}


def norm_shape_a(d):
    """seraph: {key: {name,note,total,time,avg,combo,steps:[…]}}"""
    out = []
    for k, v in d.items():
        if not isinstance(v, dict) or 'steps' not in v: continue
        out.append({'k': k, 'n': v.get('name') or '', 'no': strip_tags(v.get('note')),
                    'avg': num(v.get('avg'), 1), 'time': num(v.get('time'), 3), 'total': num(v.get('total'), 0),
                    'combo': v.get('combo') or '',
                    'steps': [step(st.get('input'), st.get('skill'), st.get('variant'), st.get('group'),
                                   st.get('tags'), st.get('risk'), st.get('t'), st.get('dmg'), st.get('dps'), st.get('sacra'))
                              for st in v.get('steps') or []]})
    return out


def norm_shape_b(d):
    """wizard / witch: {combos: [{id,name,note,steps:[{n,inp,d:[nonBSR,BSR],f:[…]}]}]}"""
    out = []
    for c in d.get('combos') or []:
        note = c.get('note') or ''
        txt = strip_tags(note)
        mt = re.search(r'([\d,]+(?:\.\d+)?)\s*%\s*/\s*([\d.]+)\s*s\s*/\s*([\d,]+(?:\.\d+)?)\s*%/s', txt)
        steps = []
        for st in c.get('steps') or []:
            dd = st.get('d') if isinstance(st.get('d'), list) else [st.get('d'), st.get('d')]
            frames = st.get('f') if isinstance(st.get('f'), list) else [None, None]
            steps.append(step(st.get('inp'), st.get('n'), '', '', [], '', (frames[0] / 60.0) if isinstance(frames[0], (int, float)) else None,
                              dd[0] if dd else None, None))
        out.append({'k': c.get('id') or '', 'n': c.get('name') or '', 'no': txt,
                    'avg': float(mt.group(3).replace(',', '')) if mt else None,
                    'time': float(mt.group(2)) if mt else None,
                    'total': float(mt.group(1).replace(',', '')) if mt else None,
                    'combo': ' → '.join(s['s'] for s in steps if s['s']), 'steps': steps})
    return out


def find_skill(name, skills):
    t = name.strip().lower()
    for s in skills:
        if (s.get('n') or '').strip().lower() == t: return s
    for s in skills:
        n = (s.get('n') or '').strip().lower()
        if n and (t.startswith(n) or n.startswith(t)): return s
    for s in skills:
        n = (s.get('n') or '').strip().lower()
        if n and (n in t or t in n): return s
    base = re.sub(r'\s*[\(\[].*$', '', t)
    for s in skills:
        n = (s.get('n') or '').strip().lower()
        if base and len(base) > 4 and (base in n or n in base): return s
    return None


def norm_shape_c(d):
    """drakania / agent / maegu: {skills:[…], combos:{key:{name,steps:[str|{n,inp}],t,d,dps,note}}}"""
    skills = d.get('skills') or []
    out = []
    combos = d.get('combos') or {}
    if isinstance(combos, list):
        combos = {c.get('id', str(i)): c for i, c in enumerate(combos)}
    for k, c in combos.items():
        if not isinstance(c, dict): continue
        steps = []
        for st in c.get('steps') or []:
            if isinstance(st, dict):
                sk = st
                name = st.get('n') or st.get('name') or ''
            else:
                name = str(st)
                sk = find_skill(name, skills) or {}
            dd = sk.get('d')
            d0 = dd[0] if isinstance(dd, list) else dd
            ff = sk.get('f')
            f0 = ff[0] if isinstance(ff, list) else ff
            steps.append(step(sk.get('inp'), name, '', '', [], '', (f0 / 60.0) if isinstance(f0, (int, float)) else None,
                              d0, None, False))
        avg = num(c.get('dps'), 1)
        out.append({'k': k, 'n': c.get('name') or '', 'no': strip_tags(c.get('note')),
                    'avg': avg, 'time': num(c.get('t'), 3), 'total': num(c.get('d'), 0),
                    'combo': ' → '.join(s['s'] for s in steps if s['s']), 'steps': steps})
    return out


def norm_any(d):
    if isinstance(d, dict) and isinstance(d.get('combos'), list):
        return norm_shape_b(d)
    if isinstance(d, dict) and 'combos' in d:
        return norm_shape_c(d)
    if isinstance(d, dict):
        return norm_shape_a(d)
    return []


def main():
    sites = SITES
    if '--sites' in sys.argv:
        sites = sys.argv[sys.argv.index('--sites') + 1]
    index_html = ''
    ip = os.path.join(sites, 'index.html')
    if os.path.exists(ip):
        index_html = open(ip, encoding='utf-8').read()
    cards = parse_index(index_html)
    out = {'source': sites, 'updated': datetime.datetime.now().strftime('%Y-%m-%d'), 'classes': []}
    for folder, cid, label in FOLDERS:
        p = os.path.join(sites, folder, 'index.html')
        if not os.path.exists(p):
            print('  ! missing', p); continue
        html = open(p, encoding='utf-8').read()
        data = extract_data(html)
        if not data:
            print('  ! no DATA in', folder); continue
        variants = norm_any(data)
        card = cards.get(folder) or {}
        avgs = [v['avg'] for v in variants if v.get('avg')]
        lo = card.get('lo') or (min(avgs) if avgs else None)
        hi = card.get('hi') or (max(avgs) if avgs else None)
        out['classes'].append({
            'id': cid, 'folder': folder, 'title': card.get('title') or label,
            'spec': card.get('spec') or '', 'sub': card.get('sub') or '', 'src': card.get('src') or '',
            'lo': lo, 'hi': hi, 'variants': variants,
        })
        print(f'  {folder:20s} {len(variants):2d} variants  {lo:,.0f}–{hi:,.0f} %/s' if (lo and hi) else f'  {folder} {len(variants)} variants')
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    steps = sum(len(v['steps']) for c in out['classes'] for v in c['variants'])
    print(f'wrote {OUT} — {len(out["classes"])} classes, {steps} steps, {os.path.getsize(OUT)/1024:.1f} KB')


if __name__ == '__main__':
    main()
