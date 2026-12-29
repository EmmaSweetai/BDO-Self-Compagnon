"""Fetch market prices (buy / sell) from BDOCodex item pages -> data/grinditems.json

Catalog = every item used by the recipe library + grind-drop candidates
(black stones, caphras, scrolls, crystals, accessories, …).
Output: { "itemId": [name, grade, buyPrice, sellPrice], ... }
Resumable: ids already in the file are skipped.

Run:  python build_prices.py [workers]
"""
import json, os, re, sys, time, html as H, threading
from concurrent.futures import ThreadPoolExecutor, as_completed
import urllib.request, urllib.parse, http.cookiejar

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "data", "grinditems.json")
RAW = os.path.join(HERE, "data", "raw", "items.json")
DESC = os.path.join(HERE, "data", "descriptions.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120"
HOST = "bdocodex.com"

KEEP_KW = [
    "black stone", "caphras", "memory fragment", "spirit dust", "ancient relic", "relic crystal",
    "scroll", "crystal", "shard", "essence", "totem", "ominous", "time-filled", "tuvala",
    "ring", "earring", "necklace", "belt", "seal of", "emblem",
]
DROP_BAD = [
    "box", "bundle", "[event]", "coupon", "ticket", "certificate", "choose", "chest", "[title]",
    "title:", "pet", "mount", "outfit", "costume", "pack", "support", "set",
]

_tls = threading.local()
_jhash_cache = {}


def _fixed_enc(s):
    out = urllib.parse.quote(s, safe="-_.!~*'()")
    for ch in "!'()*":
        out = out.replace(ch, "%%%02X" % ord(ch))
    return out


def _get_jhash(b):
    if b in _jhash_cache:
        return _jhash_cache[b]
    x = 123456789
    k = 0
    for i in range(1677696):
        x = ((x + b) ^ (x + (x % 3) + (x % 17) + b) ^ i) % 16776960
        if x % 117 == 0:
            k = (k + 1) % 1111
    _jhash_cache[b] = k
    return k


def _opener():
    if not hasattr(_tls, "op"):
        cj = http.cookiejar.CookieJar()
        op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
        op.addheaders = [("User-Agent", UA), ("Referer", "https://bdocodex.com/us/items/")]
        _tls.op, _tls.cj = op, cj
    return _tls.op, _tls.cj


def _solve_challenge(cj):
    js_p = next((c.value for c in cj if c.name == "__js_p_"), "")
    if not js_p:
        return False
    code = int(js_p.split(",")[0])
    for name, val in (("__jhash_", str(_get_jhash(code))), ("__jua_", _fixed_enc(UA))):
        cj.set_cookie(http.cookiejar.Cookie(0, name, val, None, False, HOST, False, False, "/", True, False, None, False, None, None, {}))
    return True


def _num(s):
    if not s or s.strip() == "-":
        return 0
    return int(s.replace(",", "").strip() or 0)


def fetch_price(iid, tries=3):
    url = f"https://bdocodex.com/us/item/{iid}/"
    op, cj = _opener()
    for attempt in range(tries):
        try:
            html = op.open(url, timeout=30).read().decode("utf-8", "replace")
            if "__js_p_" in html or len(html) < 60000 and "Buy price" not in html:
                if _solve_challenge(cj):
                    html = op.open(url, timeout=30).read().decode("utf-8", "replace")
            b = re.search(r"Buy price:\s*(?:<[^>]+>)?\s*([\d,]+|-)", html)
            s = re.search(r"Sell price:\s*(?:<[^>]+>)?\s*([\d,]+|-)", html)
            if b or s:
                time.sleep(0.06)
                return [_num(b.group(1) if b else None), _num(s.group(1) if s else None)]
            time.sleep(0.35 * (attempt + 1))
        except Exception:
            time.sleep(0.7 * (attempt + 1))
    return None


def catalog():
    raw = json.load(open(RAW, encoding="utf-8"))["aaData"]
    desc_ids = set()
    if os.path.exists(DESC):
        try:
            desc_ids = set(json.load(open(DESC, encoding="utf-8")).keys())
        except Exception:
            desc_ids = set()
    out = {}
    for r in raw:
        try:
            iid = str(r[0])
            nm = H.unescape(re.sub(r"<[^>]+>", "", r[2] or "")).strip()
            grade = int(r[5]) if str(r[5]).lstrip("-").isdigit() else 0
        except Exception:
            continue
        if not nm or not re.search(r"[A-Za-z]{3,}", nm):
            continue
        low = nm.lower()
        if iid in desc_ids:
            out[iid] = (nm, grade)
        elif any(k in low for k in KEEP_KW) and not any(b in low for b in DROP_BAD):
            out[iid] = (nm, grade)
    return out


def save(out):
    tmp = OUT + ".part"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(out, f, separators=(",", ":"), ensure_ascii=False)
    os.replace(tmp, OUT)


def main():
    workers = int(sys.argv[1]) if len(sys.argv) > 1 else 8
    cat = catalog()
    out = {}
    if os.path.exists(OUT):
        try:
            out = json.load(open(OUT, encoding="utf-8"))
        except Exception:
            out = {}
    todo = [i for i in cat if i not in out or not out[i][2] and not out[i][3]]
    print("catalog:", len(cat), "| cached:", len(out), "| to fetch:", len(todo), "| workers:", workers, flush=True)
    if not todo:
        print("nothing to do", flush=True)
        return

    lock = threading.Lock()
    done = fails = 0
    t0 = time.time()
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = {ex.submit(fetch_price, i): i for i in todo}
        for f in as_completed(futs):
            i = futs[f]
            try:
                p = f.result()
            except Exception:
                p = None
            with lock:
                done += 1
                if p is None:
                    fails += 1
                else:
                    nm, grade = cat[i]
                    out[i] = [nm, grade, p[0], p[1]]
                if done % 200 == 0:
                    save(out)
                    el = time.time() - t0
                    print(f"{done}/{len(todo)} done | priced {len(out)} | failed {fails} | {el:.0f}s", flush=True)
    save(out)
    priced = sum(1 for v in out.values() if v[2] or v[3])
    print("written", OUT, f"{os.path.getsize(OUT)/1e6:.2f} MB | priced {priced} | failed {fails}", flush=True)


if __name__ == "__main__":
    main()
