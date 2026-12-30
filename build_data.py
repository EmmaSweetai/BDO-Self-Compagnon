"""Build data/recipes.json for the BDO Crafting Overlay.

Source: BDOCodex (bdocodex.com) live query endpoint
  - ?a=mrecipes  -> processing / manufacture / imperial recipes (7,424 rows)
  - ?a=recipes   -> cooking / alchemy recipes (554 rows)
  - ?a=items     -> item names / grades / icons (71,900 rows)

Run:  python build_data.py            (uses cached raw/*.json if present)
      python build_data.py --fetch    (re-downloads from bdocodex first)
"""
import json, os, re, sys, subprocess, html as H, time
import urllib.request, urllib.parse, http.cookiejar

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "data", "raw")
OUT = os.path.join(HERE, "data", "recipes.json")
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120"

SOURCES = {
    "mrecipes.json": "https://bdocodex.com/query.php?a=mrecipes&id=1&l=us&sEcho=1&iDisplayStart=0",
    "recipes.json":  "https://bdocodex.com/query.php?a=recipes&id=1&l=us&sEcho=1&iDisplayStart=0",
    "items.json":    "https://bdocodex.com/query.php?a=items&l=us&sEcho=1&iDisplayStart=0",
}


def _fixed_enc(s):
    """encodeURIComponent + the extra !'()* escaping the site's JS uses."""
    out = urllib.parse.quote(s, safe="-_.!~*'()")
    for ch in "!'()*":
        out = out.replace(ch, "%%%02X" % ord(ch))
    return out


def _get_jhash(b):
    """Port of the site's get_jhash(): the value it expects in the __jhash_ cookie."""
    x = 123456789
    k = 0
    for i in range(1677696):
        x = ((x + b) ^ (x + (x % 3) + (x % 17) + b) ^ i) % 16776960
        if x % 117 == 0:
            k = (k + 1) % 1111
    return k


def _get_json(url):
    """Download a query.php JSON response through BDOCodex's __js_p_ JS-cookie bot check.
    First hit returns a tiny HTML challenge that sets __js_p_; the JS then sets
    __jhash_ (get_jhash of the cookie's first number) and __jua_ and reloads."""
    cj = http.cookiejar.CookieJar()
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
    op.addheaders = [("User-Agent", UA), ("Referer", "https://bdocodex.com/us/mrecipes/")]
    data = op.open(url, timeout=280).read()
    if data.lstrip()[:1] == b"{":
        return data
    js_p = next((c.value for c in cj if c.name == "__js_p_"), "")
    if not js_p:
        raise RuntimeError("unexpected response (%d bytes, no JSON, no challenge cookie)" % len(data))
    code = int(js_p.split(",")[0])
    host = urllib.parse.urlsplit(url).hostname
    for name, val in (("__jhash_", str(_get_jhash(code))), ("__jua_", _fixed_enc(UA))):
        cj.set_cookie(http.cookiejar.Cookie(0, name, val, None, False, host, False, False, "/", True, False, None, False, None, None, {}))
    data = op.open(urllib.request.Request(url), timeout=280).read()
    if data.lstrip()[:1] != b"{":
        raise RuntimeError("still blocked after the JS challenge (%d bytes)" % len(data))
    return data


def fetch():
    os.makedirs(RAW, exist_ok=True)
    for name, url in SOURCES.items():
        print("fetching", name, "...")
        data = None
        err = None
        for attempt in range(3):
            try:
                data = _get_json(url)
                json.loads(data)          # validate before touching the cache
                err = None
                break
            except Exception as e:
                err = e
                data = None
                print("   attempt", attempt + 1, "failed:", str(e)[:120])
                time.sleep(2)
        if data is None:
            raise RuntimeError("could not download %s: %s" % (name, err))
        dst = os.path.join(RAW, name)
        tmp = dst + ".part"
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, dst)              # only a good download replaces the cached copy
        print("  ", round(len(data) / 1e6, 2), "MB")


def clean_name(cell):
    m = re.search(r"<b>(?:<span></span>)?(.*?)</b>", cell, re.S)
    nm = m.group(1) if m else re.sub(r"<[^>]+>", "", cell)
    return H.unescape(nm).strip()


def parse_tiles(cell):
    out = []
    for tile in cell.split('<div class="iconset_wrapper_medium inlinediv">')[1:]:
        mi = re.search(r"/us/item/(\d+)/", tile)
        if not mi:
            continue
        qm = re.search(r'class="quantity_small nowrap">([^<]*)<', tile)
        qty_raw = qm.group(1).strip() if qm else ""
        nums = re.findall(r"\d+", qty_raw)
        g = re.search(r"grade_frame_(\d)", tile)
        tm = re.search(r'data-tiptype="([^"]+)"', tile)
        out.append({
            "id": mi.group(1),
            "q": int(nums[0]) if nums else 1,
            "qr": qty_raw or "1",
            "g": int(g.group(1)) if g else 0,
            "t": tm.group(1) if tm else "",
        })
    return out


def parse_ids(s):
    try:
        return [str(x) for x in json.loads(s)]
    except Exception:
        return []


def to_int(v):
    try:
        return int(str(v).strip())
    except Exception:
        return 0


def main():
    if "--fetch" in sys.argv or not os.path.exists(os.path.join(RAW, "items.json")):
        fetch()

    items_raw = json.loads(open(os.path.join(RAW, "items.json"), encoding="utf-8").read())["aaData"]
    names = {str(r[0]): clean_name(r[2]) for r in items_raw}

    recipes = []
    for fname, prefix in (("recipes.json", "r"), ("mrecipes.json", "m")):
        rows = json.loads(open(os.path.join(RAW, fname), encoding="utf-8").read())["aaData"]
        for r in rows:
            mats = parse_tiles(r[6])
            outs = parse_tiles(r[8])
            ids = parse_ids(r[9])
            tileset = {m["id"] for m in mats}
            alts = [i for i in ids if i not in tileset]
            # col 9 lists every valid ingredient id in order: each material id is
            # followed by its substitute ids (Fire Flake Flower, 5423, 5446, 5466,
            # Ash Sap, …). Walk the list to attribute each substitute to its material.
            subs, mi, cur = {}, 0, None
            for x in ids:
                if mi < len(mats) and x == mats[mi]["id"]:
                    cur = x
                    mi += 1
                elif cur:
                    subs.setdefault(cur, []).append(x)
            for m in mats:
                if subs.get(m["id"]):
                    m["sub"] = subs[m["id"]]
            lv = r[4] if isinstance(r[4], dict) else {}
            recipes.append({
                "id": prefix + str(r[0]),
                "n": clean_name(r[2]),
                "t": r[3],
                "lv": lv.get("display", ""),
                "lvx": lv.get("sort_value", 0),
                "xp": to_int(r[5]),
                "w": r[7] if r[7] else "",
                "m": mats,
                "o": outs,
                "altn": [names.get(a, "Item " + a) for a in alts],
            })

    for rec in recipes:
        for m in rec["m"]:
            m["n"] = names.get(m["id"], "Item " + m["id"])
            if m.get("sub"):
                m["sub"] = [names.get(s, "Item " + s) for s in m["sub"]]
        for o in rec["o"]:
            o["n"] = names.get(o["id"], "Item " + o["id"])

    payload = {
        "source": "BDOCodex (bdocodex.com) live query endpoint",
        "count": len(recipes),
        "recipes": recipes,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))

    from collections import Counter
    print("recipes:", len(recipes), "|", dict(Counter(r["t"] for r in recipes)))
    print("written:", OUT, round(os.path.getsize(OUT) / 1e6, 2), "MB")

    # collapse duplicate recipes (repeated rows + one copy per substitute material) — see dedupe_recipes.py
    try:
        import dedupe_recipes
        dedupe_recipes.main()
    except Exception as e:  # never fail the build for the clean-up step
        print("dedupe skipped:", e)


if __name__ == "__main__":
    main()
