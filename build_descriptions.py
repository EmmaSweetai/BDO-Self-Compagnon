"""Fetch item descriptions from BDOCodex item pages -> data/descriptions.json

Only the items referenced by the recipe library (materials + outputs) are fetched
(~5,200).  Resumable: items already in data/descriptions.json are skipped.

Run:  python build_descriptions.py [workers]
"""
import json, os, re, sys, time, html as H, threading
from concurrent.futures import ThreadPoolExecutor, as_completed
import urllib.request, urllib.parse, http.cookiejar

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "data", "descriptions.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120"
HOST = "bdocodex.com"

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
    """One cookie jar / opener per worker thread."""
    if not hasattr(_tls, "op"):
        cj = http.cookiejar.CookieJar()
        op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
        op.addheaders = [("User-Agent", UA), ("Referer", "https://bdocodex.com/us/items/")]
        _tls.op, _tls.cj = op, cj
    return _tls.op, _tls.cj


def _solve_challenge(cj, url=None):
    js_p = next((c.value for c in cj if c.name == "__js_p_"), "")
    if not js_p:
        return False
    code = int(js_p.split(",")[0])
    for name, val in (("__jhash_", str(_get_jhash(code))), ("__jua_", _fixed_enc(UA))):
        cj.set_cookie(http.cookiejar.Cookie(0, name, val, None, False, HOST, False, False, "/", True, False, None, False, None, None, {}))
    return True


def fetch_desc(iid, tries=3):
    url = f"https://bdocodex.com/us/item/{iid}/"
    op, cj = _opener()
    for attempt in range(tries):
        try:
            html = op.open(url, timeout=30).read().decode("utf-8", "replace")
            m = re.search(r'<meta\s+name="description"\s+content="([^"]*)"', html, re.I)
            if m:
                time.sleep(0.08)
                return H.unescape(m.group(1)).strip()[:900]
            if "__js_p_" in html or "noindex" in html[:400]:
                if _solve_challenge(cj):
                    html = op.open(url, timeout=30).read().decode("utf-8", "replace")
                    m = re.search(r'<meta\s+name="description"\s+content="([^"]*)"', html, re.I)
                    if m:
                        time.sleep(0.08)
                        return H.unescape(m.group(1)).strip()[:900]
            # no meta description on the page → item really has none
            if "<html" in html[:200].lower() and "item" in html[:6000].lower():
                return ""
            time.sleep(0.4 * (attempt + 1))
        except Exception:
            time.sleep(0.8 * (attempt + 1))
    return None


def main():
    workers = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    recipes = json.load(open(os.path.join(HERE, "data", "recipes.json"), encoding="utf-8"))["recipes"]
    ids, seen = [], set()
    for r in recipes:
        for m in r.get("m", []) + r.get("o", []):
            i = str(m.get("id") or "")
            if i and i not in seen:
                seen.add(i); ids.append(i)

    out = {}
    if os.path.exists(OUT):
        try:
            out = json.load(open(OUT, encoding="utf-8"))
        except Exception:
            out = {}
    todo = [i for i in ids if i not in out]
    print("items:", len(ids), "| cached:", len(out), "| to fetch:", len(todo), "| workers:", workers, flush=True)
    if not todo:
        print("nothing to do", flush=True); return

    lock = threading.Lock()
    done = 0
    empty = 0
    fails = 0
    t0 = time.time()
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = {ex.submit(fetch_desc, i): i for i in todo}
        for f in as_completed(futs):
            i = futs[f]
            try:
                d = f.result()
            except Exception:
                d = None
            with lock:
                done += 1
                if d is None:
                    fails += 1
                else:
                    if d == "":
                        empty += 1
                    out[i] = d
                if done % 200 == 0:
                    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
                    print(f"{done}/{len(todo)} done | stored {len(out)} | empty {empty} | failed {fails} | {time.time()-t0:.0f}s", flush=True)
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("written", OUT, round(os.path.getsize(OUT) / 1e6, 2), "MB | empty", empty, "| failed", fails, flush=True)


if __name__ == "__main__":
    main()
