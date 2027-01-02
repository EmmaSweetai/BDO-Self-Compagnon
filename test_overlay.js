// Automated self-test for the overlay renderer: loads index.html in Electron,
// exercises search, category filter and the material tracker, prints results.
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

let win;
let lastExternal = null;
let lastOpacity = null;
let lastPinned = null;
let exportedPayload = null;
let importResult = { ok: false, canceled: true };
let updateResult = { ok: false, error: 'no-python', version: '2.1.0' };
let reloadCount = 0;
let lastMode = null;
let twConnectArg = null, twLastChannel = null, twAnswer = null, twDiscCount = 0;
let hiddenCount = 0;
let quitCount = 0;
const keysDefault = {
  lock: 'CommandOrControl+Shift+B', hide: 'CommandOrControl+Shift+H',
  opUp: 'CommandOrControl+Shift+Up', opDown: 'CommandOrControl+Shift+Down',
  pin: 'CommandOrControl+Shift+P', panel: 'CommandOrControl+Shift+O',
  reload: 'CommandOrControl+Shift+R',
};
let keysState = { ...keysDefault };
const results = [];
const ok = (name, cond, extra) => results.push({ name, pass: !!cond, extra: extra || '' });

app.disableHardwareAcceleration();
app.setPath('userData', path.join(__dirname, '.test-userdata'));

app.whenReady().then(async () => {
  ipcMain.handle('data:recipes', () => JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'recipes.json'), 'utf8')));
  ipcMain.handle('data:descriptions', () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'descriptions.json'), 'utf8')); } catch { return {}; } });
  ipcMain.handle('data:matsubs', () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'matsubs.json'), 'utf8')).items || {}; } catch { return {}; } });
  ipcMain.handle('data:grinditems', () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'grinditems.json'), 'utf8')); } catch { return {}; } });
  ipcMain.handle('data:pvecombos', () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'pvecombos.json'), 'utf8')); } catch { return { classes: [] }; } });
  ipcMain.handle('data:buffs', () => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'buffs.json'), 'utf8')); } catch { return { count: 0, items: [] }; } });
  let histCalls = 0, ordCalls = 0, icoCalls = 0, tipCalls = 0;
  const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  ipcMain.handle('market:history', (_e, id) => {
    histCalls++;
    const out = [], now = Date.now();
    for (let i = 89; i >= 0; i--) out.push([now - i * 86400000, 100000 + Math.round(20000 * Math.sin(i / 7)) + (90 - i) * 250]);
    return { id: String(id), name: 'Elixir of Amity', points: out };
  });
  ipcMain.handle('market:orders', (_e, id) => { ordCalls++; return { id: String(id), name: 'Elixir of Amity', orders: [{ price: 158000, sellers: 8626, buyers: 0 }, { price: 147000, sellers: 1475, buyers: 0 }, { price: 136000, sellers: 0, buyers: 992 }] }; });
  ipcMain.handle('item:icons', (_e, ids) => { icoCalls++; const o = {}; for (const id of (ids || [])) o[String(id)] = TINY_PNG; return o; });
  ipcMain.handle('item:tooltip', (_e, id) => { tipCalls++; return { id: String(id), name: 'Elixir of Amity', category: 'Consumable', weight: '0.20', desc: 'An elixir with a practical function.', price: '1,744', trade: 'Personal transaction available', sections: [] }; });
  let marketCalls = 0;
  ipcMain.handle('market:prices', (_e, ids) => {
    marketCalls++;
    const out = {};
    for (const id of (ids || [])) {
      if (id === '721003') out[id] = { price: 820000, min: 820000, max: 3000000, last: 820000, base: 885000, stock: 5140, ts: Date.now() };
      if (id === '16002') out[id] = { price: 118000, min: 118000, max: 170000, last: 118000, base: 120000, stock: 99000, ts: Date.now() };
      if (id === '44195') out[id] = { price: 2290000, min: 2290000, max: 5000000, last: 2290000, base: 2290000, stock: 59206, ts: Date.now() };
      // buffs for the 💪 checklist (sort-by-cost tests)
      if (id === '792') out[id] = { price: 2400000, min: 2350000, max: 3000000, last: 2400000, base: 0, stock: 400, ts: Date.now() };
      if (id === '664') out[id] = { price: 380000, min: 370000, max: 500000, last: 380000, base: 0, stock: 900, ts: Date.now() };
      if (id === '9693') out[id] = { price: 1150000, min: 1100000, max: 1500000, last: 1150000, base: 0, stock: 700, ts: Date.now() };
      if (id === '734') out[id] = { price: 3200000, min: 3100000, max: 4000000, last: 3200000, base: 0, stock: 300, ts: Date.now() };
    }
    return out;
  });
  const PNG1 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const ocrNext = ['You got Caphras Stone x2.'];
  // what Windows OCR returns for a storage screenshot: names in one column, amounts in another
  const ocrBoxesNext = [
    { t: 'Iron Ore', x: 20, y: 23, w: 71, h: 14 }, { t: 'Ash Sap', x: 19, y: 74, w: 69, h: 20 },
    { t: 'Corn Flour', x: 20, y: 126, w: 91, h: 15 }, { t: 'Flibbertigibbet', x: 20, y: 179, w: 90, h: 15 },
    { t: '1,250', x: 405, y: 23, w: 45, h: 17 }, { t: '20', x: 404, y: 75, w: 20, h: 14 }, { t: '12', x: 405, y: 127, w: 19, h: 14 },
  ];
  ipcMain.handle('cap:sources', () => [{ id: 'window:1:0', name: 'Black Desert Online', thumb: PNG1 }, { id: 'screen:1:0', name: 'Screen 1', thumb: PNG1 }]);
  ipcMain.handle('cap:frame', () => ({ dataURL: PNG1, w: 1, h: 1 }));
  ipcMain.handle('cap:ocr', (_e, dataURL, rect, opts) => ({ ok: true, lines: (opts && opts.boxes) ? ocrBoxesNext : ocrNext }));
  ipcMain.handle('keys:get', () => ({ keys: { ...keysState }, defaults: { ...keysDefault } }));
  ipcMain.handle('keys:set', (_e, act, accel) => {
    if (!keysDefault[act]) return { ok: false, error: 'unknown-action' };
    if (/Taken/i.test(accel)) return { ok: false, error: 'in-use', keys: { ...keysState } };
    keysState[act] = accel;
    return { ok: true, keys: { ...keysState } };
  });
  ipcMain.handle('keys:reset', () => { keysState = { ...keysDefault }; return { ok: true, keys: { ...keysState } }; });
  ipcMain.handle('twitch:state', () => ({ state: 'off', login: '', channel: '', clientId: 'abc123clientid0001', userCode: '', url: '', error: '', hasToken: false }));
  ipcMain.handle('twitch:connect', (_e, cid) => {
    twConnectArg = cid;
    if (!/^[a-z0-9]{10,40}$/i.test(String(cid || ''))) return { ok: false, error: 'Paste the Client ID from dev.twitch.tv (about 30 characters)' };
    return { ok: true, url: 'https://id.twitch.tv/oauth2/authorize?client_id=' + cid };
  });
  ipcMain.handle('twitch:disconnect', () => { twDiscCount++; return { state: 'off', login: '', channel: '', clientId: 'abc123clientid0001', error: '' }; });
  ipcMain.handle('twitch:channel', (_e, ch) => { twLastChannel = ch; return { state: 'off', login: '', channel: String(ch || '').toLowerCase(), clientId: 'abc123clientid0001', error: '' }; });
  ipcMain.on('twitch:answer', (_e, p) => { twAnswer = p; });
  ipcMain.handle('overlay:getState', () => ({ locked: false, opacity: 1, pinned: true, version: '2.1.0' }));
  ipcMain.on('overlay:setLocked', () => {});
  ipcMain.on('overlay:setOpacity', (_e, v) => { lastOpacity = v; });
  ipcMain.on('overlay:setPinned', (_e, v) => { lastPinned = v; });
  ipcMain.on('overlay:setMode', (_e, m) => { lastMode = m; });
  ipcMain.on('overlay:hide', () => { hiddenCount++; });
  ipcMain.on('overlay:moveBy', () => {});
  ipcMain.handle('data:export', (_e, payload) => { exportedPayload = payload; return { ok: true, path: 'C:\\Users\\peter\\Documents\\bdo-overlay-data.json' }; });
  ipcMain.handle('data:import', () => importResult);
  ipcMain.handle('update:run', () => updateResult);
  ipcMain.on('overlay:reload', () => { reloadCount++; });
  ipcMain.on('overlay:quit', () => { quitCount++; });
  ipcMain.on('overlay:openExternal', (_e, url) => { lastExternal = url; });

  win = new BrowserWindow({
    width: 440, height: 820, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  await win.loadFile('index.html');

  const js = (code) => win.webContents.executeJavaScript(code, true).catch(e => { throw new Error('js failed: ' + String(code).slice(0, 140) + ' :: ' + e.message); });
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  // clean slate for the tracker
  await js('localStorage.clear()');
  win.webContents.reload();
  await new Promise(r => win.webContents.once('did-finish-load', r));

  // wait for data load
  for (let i = 0; i < 100; i++) {
    const n = await js('window.RECIPES ? RECIPES.length : 0');
    if (n > 0) break;
    await sleep(100);
  }

  const total = await js('RECIPES.length');
  ok('recipes loaded', total === 6896, 'loaded=' + total);
  ok('db label shown', await js(`document.getElementById('dbsize').textContent.replace(/\\s/g,' ').includes('6 896 recipes') || document.getElementById('dbsize').textContent.replace(/\\s/g,'').includes('6896')`), await js(`document.getElementById('dbsize').textContent`));
  // ── duplicate recipes were removed from the crafting table (7 978 → 6 896 rows) ──
  const dedupe = await js(`(() => { const seen = new Set(); let dup = 0; RECIPES.forEach(r => { const k = r.n.toLowerCase() + '|' + r.m.map(m => (m.id || m.n) + 'x' + (m.q || 1)).sort().join(',') + '|' + r.o.map(o => o.n + '=' + o.qr).join(','); if (seen.has(k)) dup++; seen.add(k); }); const cnt = n => RECIPES.filter(r => r.n === n).length; return { dup, total: RECIPES.length, oatmeal: cnt('Oatmeal'), beer: cnt('Beer'), cookie: cnt('Honeycomb Cookie'), parchment: cnt('[Guild] Parchment') }; })()`);
  ok('no duplicate recipes left: same name + same materials + same result appears once (Oatmeal 2→1, Honeycomb Cookie 7→4, Beer 3→2, [Guild] Parchment 5→2)', dedupe.dup === 0 && dedupe.total === 6896 && dedupe.oatmeal === 1 && dedupe.beer === 2 && dedupe.cookie === 4 && dedupe.parchment === 2, JSON.stringify(dedupe));

  // ── search by recipe name ──
  await js(`(() => { const q = document.getElementById('q'); q.value = 'beer'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(250);
  const beer = await js('filtered.slice(0,5).map(g => g.name)');
  ok('search "beer" finds Beer first', beer[0] === 'Beer', JSON.stringify(beer));
  ok('search result count sane', (await js('filtered.length')) > 0 && (await js('filtered.length')) < 200, 'n=' + await js('filtered.length'));

  // ── search by ingredient name ──
  await js(`(() => { const q = document.getElementById('q'); q.value = 'fire flake flower'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(250);
  const ff = await js('filtered.slice(0,10).map(g => g.name + " [" + g.recipes[0].t + "]")');
  ok('ingredient search finds recipes', ff.length > 0, JSON.stringify(ff.slice(0, 5)));
  const ffCards = await js(`document.querySelectorAll('#list .card').length`);
  ok('cards rendered for ingredient search', ffCards > 0, 'cards=' + ffCards);

  // ── category filter ──
  await js(`(() => { const q = document.getElementById('q'); q.value = ''; q.dispatchEvent(new Event('input')); })()`);
  await js(`document.querySelector('.chip[data-cat="Alchemy"]').click()`);
  await sleep(250);
  const alch = await js('filtered.length');
  const alchTypes = await js(`[...new Set(filtered.flatMap(g => g.recipes.map(r => r.t)))]`);
  ok('Alchemy chip filters to alchemy types', alch > 0 && alchTypes.every(t => ['Alchemy', 'Simple Alchemy'].includes(t)), 'n=' + alch + ' types=' + JSON.stringify(alchTypes));
  await js(`document.querySelector('.chip[data-cat="All"]').click()`);

  // ── the recipe section selector is a row of small icon buttons ──
  const row = await js(`(() => { const cs=[...document.querySelectorAll('#chips .chip')]; const r=cs.map(c=>c.getBoundingClientRect());
    const st=getComputedStyle(document.getElementById('chips')), a=document.querySelector('#chips .chip.active');
    return { n: cs.length, btn: !!document.getElementById('cmbtn'), menu: !!document.querySelector('#chipmenu.open'),
      dir: st.flexDirection, disp: st.display, pos: st.position, wrap: st.flexWrap, h: Math.round(r[0].height), wmax: Math.max(...r.map(x=>Math.round(x.width))),
      gly: cs.map(c=>c.textContent.trim()), labels: cs.map(c=>c.title), act: a.dataset.cat, bg: getComputedStyle(a).backgroundImage,
      btns: cs.every(c=>c.tagName === 'BUTTON'), tf: Math.round(Math.max(...r.map(x=>x.top)) - Math.min(...r.map(x=>x.top))) }; })()`);
  ok('recipe section = a row of 10 small but real buttons (tooltips, no dropdown trigger, no popup, never overlaps)', row.n === 10 && row.btns && !row.btn && !row.menu && row.disp === 'flex' && row.dir === 'row' && row.pos === 'static' && row.wrap === 'wrap' && row.h >= 16 && row.h <= 28 && row.wmax <= 30, JSON.stringify(row));
  ok('every chip icon carries a readable tooltip name', ['All recipes (every section)','Tracked items (gathering list)','Favorites (★ starred recipes)','My materials — what can I craft from what I own','Cooking (incl. Simple Cooking)','Alchemy (incl. Simple Alchemy)','Processing — Heating · Grinding · Chopping · Drying · Shaking · Filtering','Manufacture (workshop crafting)','Imperial — Cuisine & Alchemy boxes','Events — [Event] craftables'].every((x,i)=>row.labels[i]===x), JSON.stringify(row.labels));
  ok('icons are the expected glyphs (📜 All · 📦 Tracked · ⭐ Favorites · 🎒 My materials · 🍲 Cooking · 🧪 Alchemy · ⚒️ Processing · 🏭 Manufacture · 👑 Imperial · 🎉 Events)', row.gly.join('|') === ['📜','📦','⭐','🎒','🍲','🧪','⚒️','🏭','👑','🎉'].join('|'), JSON.stringify(row.gly));
  ok('the active icon is lit with the accent fill', /gradient/.test(row.bg || ''), String(row.bg));
  // ── better category filter: exact recipe types inside the chosen section ──
  await js(`document.querySelector('#chips .chip[data-cat="Processing"]').click()`);
  await sleep(250);
  const tr1 = await js(`({ on: document.getElementById('typerow').classList.contains('on'), data: [...document.querySelectorAll('#typerow .tchip')].map(b => b.dataset.type), html: [...document.querySelectorAll('#typerow .tchip')].map(b => b.innerHTML), n: filtered.length, members: [...new Set(filtered.flatMap(g => g.recipes.map(r => r.t)))].sort() })`);
  ok('picking Processing shows its exact types with counts (All · Heating · Grinding · Drying · Shaking · Chopping · Guild Processing · Filtering)',
    tr1.on && tr1.data.length === 8 && tr1.data[0] === '' && ['Heating','Grinding','Drying','Shaking','Chopping','Guild Processing','Filtering'].every(x => tr1.data.includes(x)) && tr1.data[1] === 'Heating' && /Heating <i>2.?169<\/i>/.test(tr1.html[1]), JSON.stringify(tr1).slice(0, 420));
  await js(`document.querySelector('#typerow .tchip[data-type="Heating"]').click()`);
  await sleep(300);
  const tr2 = await js(`({ types: [...new Set(filtered.flatMap(g => g.recipes.map(r => r.t)))], n: filtered.length, rc: filtered.reduce((n, g) => n + g.recipes.length, 0), on: (document.querySelector('#typerow .tchip.on')||{}).dataset.type, meta: document.querySelector('#list .meta').textContent, heat: typeCounts().Heating })`);
  ok('clicking Heating filters to Heating only, highlights that chip and the meta reads "Processing · Heating"',
    tr2.types.join() === 'Heating' && tr2.n > 0 && tr2.on === 'Heating' && /Processing · Heating/.test(tr2.meta) && tr2.rc === tr2.heat, JSON.stringify(tr2).slice(0, 300));
  await js(`document.querySelector('#typerow .tchip[data-type=""]').click()`);
  await sleep(250);
  const tr3 = await js(`({ n: filtered.length, types: [...new Set(filtered.flatMap(g => g.recipes.map(r => r.t)))].sort(), on: (document.querySelector('#typerow .tchip.on')||{}).dataset.type, meta: document.querySelector('#list .meta').textContent })`);
  ok('the All chip in the type row widens back to the whole Processing section (7 types, no · type in the meta)', tr3.on === '' && tr3.types.length === 7 && tr3.n > 0 && !/Processing ·/.test(tr3.meta), JSON.stringify(tr3).slice(0, 300));
  await js(`document.querySelector('#chips .chip[data-cat="Cooking"]').click()`);
  await sleep(250);
  const tr4 = await js(`({ on: document.getElementById('typerow').classList.contains('on'), data: [...document.querySelectorAll('#typerow .tchip')].map(b => b.dataset.type), type: activeType })`);
  ok('switching section resets the type pick and shows that section\'s types (Cooking · Simple Cooking)', tr4.on && tr4.data.join('|') === '|Cooking|Simple Cooking' && tr4.type === '', JSON.stringify(tr4));
  await js(`document.querySelector('#chips .chip[data-cat="Manufacture"]').click()`);
  await sleep(200);
  ok('a single-type section (Manufacture) shows no type row', await js(`!document.getElementById('typerow').classList.contains('on') && document.querySelectorAll('#typerow .tchip').length === 0`));
  await js(`document.querySelector('#chips .chip[data-cat="Alchemy"]').click()`);
  await sleep(200);
  await js(`document.querySelector('#typerow .tchip[data-type="Simple Alchemy"]').click()`);
  await sleep(300);
  const tr5 = await js(`({ types: [...new Set(filtered.flatMap(g => g.recipes.map(r => r.t)))], n: filtered.length, rc: filtered.reduce((n, g) => n + g.recipes.length, 0), simple: typeCounts()['Simple Alchemy'] })`);
  ok('Simple Alchemy can be filtered on its own inside Alchemy (count matches the recipes listed)', tr5.types.join() === 'Simple Alchemy' && tr5.rc === tr5.simple && tr5.n > 0, JSON.stringify(tr5));
  await js(`document.querySelector('#chips .chip[data-cat="All"]').click()`);
  await sleep(200);
  ok('All hides the type row again and clears the type pick', await js(`!document.getElementById('typerow').classList.contains('on') && activeType === ''`));

  await js(`document.querySelector('#chips .chip[data-cat="Cooking"]').click()`);
  await sleep(220);
  const iconPick = await js(`({ act: (document.querySelector('#chips .chip.active')||{}).dataset.cat, actN: document.querySelectorAll('#chips .chip.active').length, filtered: filtered.length, types: [...new Set(filtered.flatMap(g => g.recipes.map(r => r.t)))] })`);
  ok('clicking a section icon filters the list and lights only that icon', iconPick.act === 'Cooking' && iconPick.actN === 1 && iconPick.filtered > 0 && iconPick.types.every(x => /Cooking/.test(x)), JSON.stringify(iconPick));
  await js(`document.querySelector('#chips .chip[data-cat="All"]').click()`);
  await sleep(200);
  ok('the All icon brings the whole list back', await js(`filtered.length > 1000 && (document.querySelector('#chips .chip.active')||{}).dataset.cat === 'All'`));

  // ── short badges: recipe type + skill level are abbreviated, full name stays in the tooltip ──
  const abbrFn = await js(`({ t1: shortType('Alchemy'), t2: shortType('Simple Alchemy'), t3: shortType('Imperial Cuisine'), t4: shortType('Heating'), t6: shortType('Simple Cooking'),
    t5: shortType('Unknown thing'), l1: shortLv('Apprentice 1'), l2: shortLv('Beginner '), l3: shortLv('Guru 1'), l4: shortLv('Professional 10'), l5: shortLv('Skilled 6') })`);
  ok('shortType / shortLv shorten the recipe tags (Alchemy→Alch, Apprentice 1→Appr.1) but keep Simple Alchemy / Simple Cooking spelled out',
    abbrFn.t1 === 'Alch' && abbrFn.t2 === 'Simple Alchemy' && abbrFn.t3 === 'Imp.Cuis' && abbrFn.t4 === 'Heat' && abbrFn.t6 === 'Simple Cooking' && abbrFn.t5 === 'Unknown thing' &&
    abbrFn.l1 === 'Appr.1' && abbrFn.l2 === 'Beg.' && abbrFn.l3 === 'Guru 1' && abbrFn.l4 === 'Prof.10' && abbrFn.l5 === 'Skld.6', JSON.stringify(abbrFn));
  await js(`(() => { const q = document.getElementById('q'); q.value = 'Elixir of Amity'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(260);
  const badgeProbe = await js(`(() => { const c = document.querySelector('#list .card'); if (!c) return { none: true };
    const bs = [...c.querySelectorAll('.badge')].map(b => ({ txt: b.textContent.trim(), title: b.title }));
    const lv = c.querySelector('.badge.lv');
    return { bs, lvTxt: lv ? lv.textContent : '', lvTitle: lv ? lv.title : '', nameW: Math.round(c.querySelector('.name').getBoundingClientRect().width) }; })()`);
  ok('Elixir of Amity shows the short Alch badge (title = Alchemy) and Appr.1 (title = Required level: Apprentice 1)',
    !badgeProbe.none && badgeProbe.bs.some(b => b.txt === 'Alch' && b.title === 'Alchemy') && badgeProbe.lvTxt === 'Appr.1' && /Apprentice 1/.test(badgeProbe.lvTitle), JSON.stringify(badgeProbe));
  ok('no badge on the card still shows a full Alchemy / Apprentice / Imperial string (Simple Alchemy is the only allowed long one)', !badgeProbe.bs.some(b => /^(Alchemy|Simple Cooking|Imperial .*)$/.test(b.txt) || /^Apprentice \d/.test(b.txt)), JSON.stringify(badgeProbe.bs));
  const saName = await js(`(() => { const it = INDEX.find(x => x.r.t === 'Simple Alchemy' && !(x.r.n || '').includes('[') ); return it ? it.r.n : null; })()`);
  await js(`(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify('__X__')}; q.dispatchEvent(new Event('input')); })()`.replace('__X__', String(saName || '').replace(/'/g, "\\'")));
  await sleep(260);
  const saBadge = await js(`(() => { const c = document.querySelector('#list .card'); if (!c) return { none: true }; const b = c.querySelector('.badge'); return { txt: b ? b.textContent : '', title: b ? b.title : '' }; })()`);
  ok('a Simple Alchemy recipe keeps the full "Simple Alchemy" badge (not S.Alch)', saName && saBadge.txt === 'Simple Alchemy' && saBadge.title === 'Simple Alchemy', JSON.stringify({ saName, saBadge }));
  await js(`(() => { const q = document.getElementById('q'); q.value = ''; q.dispatchEvent(new Event('input')); })()`);
  await sleep(200);

  // ── 🎒 pantry: recipes from the materials you own ──
  await js(`document.querySelector('#chips .chip[data-cat="Pantry"]').click()`);
  await sleep(200);
  const pEmpty = await js(`({ on: document.getElementById('pantry').classList.contains('on'), list: document.getElementById('list').style.display, sw: document.getElementById('searchwrap').style.display, sum: document.getElementById('p-sum').textContent, res: document.getElementById('p-res').textContent.slice(0, 40), active: (document.querySelector('#chips .chip.active')||{}).dataset.cat })`);
  ok('the 🎒 Pantry icon opens its own view (list + search box hidden, empty-state text shown)', pEmpty.on && pEmpty.list === 'none' && pEmpty.sw === 'none' && pEmpty.active === 'Pantry' && /What's in your bags/.test(pEmpty.res), JSON.stringify(pEmpty));

  // type "Iron O" → suggestions appear → click the first one (Iron Ore)
  await js(`(() => { const i = document.getElementById('p-q'); i.value = 'Iron O'; i.dispatchEvent(new Event('input')); })()`);
  await sleep(220);
  const pSug = await js(`[...document.querySelectorAll('#p-sug .gr-sugb')].map(b => b.dataset.n).slice(0, 5)`);
  ok('typing in the pantry box suggests matching items', pSug.includes('Iron Ore') && pSug.length > 0, JSON.stringify(pSug));
  await js(`document.getElementById('p-sug').querySelector('.gr-sugb[data-n="Iron Ore"]').click()`);
  await sleep(250);
  const pOne = await js(`(() => { const r = document.querySelector('#p-res .p-item[data-open="Melted Iron Shard"]'); return { chips: [...document.querySelectorAll('#p-owned .p-chip .p-nm')].map(x => x.textContent), qty: (document.querySelector('#p-owned .p-qty')||{}).value, row: r ? r.textContent : null, sum: document.getElementById('p-sum').textContent, stored: JSON.parse(localStorage.getItem('bdo.pantry') || '[]') }; })()`);
  ok('adding Iron Ore (×1) stores it and lists what it unlocks', pOne.chips.join(',') === 'Iron Ore' && pOne.stored.length === 1 && pOne.stored[0].q === 1 && /recipe/.test(pOne.sum), JSON.stringify(pOne).slice(0, 300));

  // bump the qty to 5 → Melted Iron Shard (5 Iron Ore) becomes craftable ×1
  await js(`(() => { const i = document.querySelector('#p-owned .p-qty'); i.value = '5'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(250);
  const pFive = await js(`(() => { const r = document.querySelector('#p-res .p-item[data-open="Melted Iron Shard"]'); const secs = [...document.querySelectorAll('#p-res .p-sec')].map(x => x.textContent); return { found: !!r, row: r ? r.textContent : '', times: r ? (r.querySelector('.p-times')||{}).textContent : '', sum: document.getElementById('p-sum').textContent, secs }; })()`);
  ok('×5 Iron Ore → Melted Iron Shard is listed as craftable now (×1)', pFive.found && pFive.times === '×1' && /You can craft now/.test(pFive.secs.join('|')), JSON.stringify(pFive).slice(0, 300));

  // ×10 → 2 crafts
  await js(`(() => { const i = document.querySelector('#p-owned .p-qty'); i.value = '10'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(250);
  const pTen = await js(`(document.querySelector('#p-res .p-item[data-open="Melted Iron Shard"] .p-times')||{}).textContent`);
  ok('×10 Iron Ore → the same recipe shows ×2 crafts', pTen === '×2', JSON.stringify(pTen));

  // the "missing only 1 material" column: only when you hold every other mat AND some of the short one
  const almostProbe = await js(`(() => {
    const r = RECIPES.find(x => x.m && x.m.length === 2 && !isEventRecipe(x) && (Number(x.m[0].q) || 0) >= 2);
    if (!r) return { none: true };
    const a = r.m[0], b2 = r.m[1];
    PANT = [{ n: a.n, q: Number(a.q) * 2, id: a.id || '' }, { n: b2.n, q: 1, id: b2.id || '' }];
    savePantry(); renderPantry();
    const row = document.querySelector('#p-res .p-item[data-open="' + CSS.escape(r.n) + '"]');
    const sec = [...document.querySelectorAll('#p-res .p-sec')].find(x => /Missing only 1/.test(x.textContent));
    return { name: r.n, miss: b2.n, need: Number(b2.q), sec: sec ? sec.textContent : '', row: row ? row.textContent : '', missTxt: row ? (row.querySelector('.p-miss') || {}).textContent : '', inCan: [...document.querySelectorAll('#p-res .p-sec')].findIndex(x => /craft now/.test(x.textContent)) };
  })()`);
  ok('⚠ shows a recipe as "one material short" only if you hold the other mats and part of the short one (mentions the missing name + amount)',
    !almostProbe.none && /Missing only 1/.test(almostProbe.sec) && almostProbe.row.includes(almostProbe.name) && /×\d+/.test(almostProbe.missTxt || '') && (almostProbe.missTxt || '').includes(almostProbe.miss), JSON.stringify(almostProbe).slice(0, 400));
  // and recipes where a whole material is missing (you own none of it) must NOT be listed as almost
  await js(`(() => { PANT = [{ n: 'Iron Ore', q: 10, id: '' }]; savePantry(); renderPantry(); })()`);
  await sleep(150);
  const zeroOk = await js(`(() => { const rows = [...document.querySelectorAll('#p-res .p-item')].map(x => x.textContent); return { n: rows.length, hasZeroMiss: rows.some(x => /×0$/.test(x)) }; })()`);
  ok('recipes where you own none of a material are not listed as "almost"', !zeroOk.hasZeroMiss, JSON.stringify(zeroOk));
  await js(`(() => { const i = document.querySelector('#p-owned .p-qty'); i.value = '10'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(150);

  // favour helpers: it is saved across reloads
  ok('pantry persists in localStorage (bdo.pantry) with the edited qty', await js(`(() => { const a = JSON.parse(localStorage.getItem('bdo.pantry') || '[]'); return a.length === 1 && a[0].n === 'Iron Ore' && a[0].q === 10; })()`));

  // clicking a result jumps back to the recipe card in All
  await js(`document.querySelector('#p-res .p-item[data-open="Melted Iron Shard"]').click()`);
  await sleep(320);
  const pOpen = await js(`({ cat: (document.querySelector('#chips .chip.active')||{}).dataset.cat, q: document.getElementById('q').value, name: (document.querySelector('#list .card .name')||{}).textContent, on: document.getElementById('pantry').classList.contains('on') })`);
  ok('clicking a pantry result shows that recipe in the normal All view', pOpen.cat === 'All' && pOpen.q === 'Melted Iron Shard' && pOpen.name === 'Melted Iron Shard' && !pOpen.on, JSON.stringify(pOpen));
  await js(`(() => { const q = document.getElementById('q'); q.value = ''; q.dispatchEvent(new Event('input')); })()`);
  await sleep(200);

  // clear + back to Pantry: empty again
  await js(`document.querySelector('#chips .chip[data-cat="Pantry"]').click()`);
  await sleep(200);
  const pSub = await js(`(() => { const i = document.getElementById('p-q'); i.value = 'Ash Sap'; i.dispatchEvent(new Event('input')); return 1; })()`);
  await sleep(250);
  await js(`(() => { const b = document.querySelector('#p-sug .gr-sugb'); if (b) b.click(); })()`);
  await sleep(200);
  const pTwo = await js(`[...document.querySelectorAll('#p-owned .p-chip .p-nm')].map(x => x.textContent)`);
  ok('a second material can be added to the pantry list', pTwo.length === 2 && pTwo.includes('Ash Sap'), JSON.stringify(pTwo));
  await js(`document.querySelector('#p-clear').click()`);
  await sleep(200);
  ok('🗑 Clear materials empties the pantry and restores the empty state', await js(`document.querySelectorAll('#p-owned .p-chip').length === 0 && JSON.parse(localStorage.getItem('bdo.pantry') || '[]').length === 0 && /What's in your bags/.test(document.getElementById('p-res').textContent)`));
  await js(`document.querySelector('#chips .chip[data-cat="All"]').click()`);
  await sleep(200);

  // ── 📷 storage scan → pantry ──────────────────────────────────
  await js(`document.querySelector('#chips .chip[data-cat="Pantry"]').click()`);
  await sleep(150);
  const ps0 = await js(`(() => { PANT = []; savePantry(); renderPantry(); PCAP = { src: '', name: '', rect: null }; pcapSave(); return 1; })()`);
  await js(`document.querySelector('#p-scan').click()`);
  await sleep(350);
  const scanModal = await js(`({ on: document.getElementById('capmodal').classList.contains('on'), title: document.getElementById('cap-title').textContent, test: document.getElementById('cap-test').textContent, live: document.getElementById('cap-live').style.display, add: document.getElementById('cap-add').style.display, mode: CAPMODE })`);
  ok('🎒 Scan storage opens the capture modal in storage mode (title, button label, no chat controls)',
    scanModal.on && /Scan storage/.test(scanModal.title) && scanModal.test === '🔍 Scan storage' && scanModal.live === 'none' && scanModal.add === 'none' && scanModal.mode === 'pantry', JSON.stringify(scanModal));
  await js(`document.querySelector('#cap-grab').click()`);
  await sleep(350);
  const scanRect = await js(`({ frame: !!CAP.frame, rect: CAP.rect })`);
  ok('Grab in storage mode pre-selects a tall storage box', scanRect.frame && scanRect.rect && scanRect.rect.h > 0.3, JSON.stringify(scanRect));

  await js(`document.querySelector('#cap-test').click()`);
  await sleep(400);
  const scan1 = await js(`({ found: P_FOUND, log: document.getElementById('cap-log').textContent, add: document.getElementById('cap-add').style.display, addTxt: document.getElementById('cap-add').textContent })`);
  ok('storage scan pairs each item name with the number printed on the same row (boxes, not text order)',
    scan1.found.length === 3 && scan1.found.some(f => f.n === 'Iron Ore' && f.q === 1250) && scan1.found.some(f => f.n === 'Ash Sap' && f.q === 20) && scan1.found.some(f => f.n === 'Corn Flour' && f.q === 12), JSON.stringify(scan1.found));
  ok('unknown OCR lines are reported, not added; the add button names the count', /Flibbertigibbet/.test(scan1.log) && scan1.add !== 'none' && scan1.addTxt === '＋ Add 3 to pantry', scan1.addTxt);
  await js(`document.querySelector('#cap-add').click()`);
  await sleep(300);
  const scan2 = await js(`({ pant: PANT.map(x => x.n + ':' + x.q), modal: document.getElementById('capmodal').classList.contains('on'), stored: JSON.parse(localStorage.getItem('bdo.pantry') || '[]') })`);
  ok('＋ Add to pantry writes the scanned items + amounts into the pantry and closes the modal',
    scan2.pant.join(',') === 'Iron Ore:1250,Ash Sap:20,Corn Flour:12' && !scan2.modal && scan2.stored.length === 3, JSON.stringify(scan2).slice(0, 260));
  ok('the pantry summary recomputes from the scanned stock', await js(`/craftable now/.test(document.getElementById('p-sum').textContent)`));

  // inline quantity ("Iron Ore 120") + no number at all → 1
  const parse = await js(`(() => { const a = pParseScan([{ t: 'Iron Ore 120', x: 0, y: 0, w: 80, h: 12 }]); const b = pParseScan(['Ash Sap']); const c = pParseScan([{ t: 'x5 Corn Flour' }, { t: 'Ash Sap 2 000' }]); return { a: a.found, b: b.found, c: c.found }; })()`);
  ok('parser handles an inline quantity, a lone name (→ ×1, flagged) and thousands with spaces',
    parse.a[0].n === 'Iron Ore' && parse.a[0].q === 120 && parse.b[0].n === 'Ash Sap' && parse.b[0].q === 1 && parse.b[0].how === 'none' && parse.c.some(f => f.n === 'Ash Sap' && f.q === 2000), JSON.stringify(parse));

  // save the storage area and reopen: the next open grabs + scans by itself
  await js(`document.querySelector('#p-scan').click()`); await sleep(300);
  await js(`document.querySelector('#cap-grab').click()`); await sleep(300);
  await js(`document.querySelector('#cap-use').click()`); await sleep(200);
  const savedArea = await js(`JSON.parse(localStorage.getItem('bdo.pcap') || 'null')`);
  ok('✓ Save area remembers the storage window + box for next time', !!savedArea && savedArea.src === 'window:1:0' && savedArea.rect && savedArea.rect.w > 0, JSON.stringify(savedArea));
  await js(`document.querySelector('#cap-close').click()`); await sleep(150);
  await js(`P_FOUND = []; CAP.frame = null; CAP.rect = null;`);
  await js(`document.querySelector('#p-scan').click()`);
  await sleep(900);
  const auto = await js(`({ frame: !!CAP.frame, found: P_FOUND.length, add: document.getElementById('cap-add').style.display, log: document.getElementById('cap-log').textContent.slice(0, 40) })`);
  ok('reopening Scan storage auto-grabs the saved window and scans it immediately', auto.frame && auto.found === 3 && auto.add !== 'none', JSON.stringify(auto));
  await js(`document.querySelector('#cap-close').click()`);
  await js(`(() => { PANT = []; savePantry(); renderPantry(); PCAP = { src: '', name: '', rect: null }; pcapSave(); P_FOUND = []; document.querySelector('#chips .chip[data-cat="All"]').click(); })()`);
  await sleep(200);

  // ── track materials ──
  await js(`(() => { const q = document.getElementById('q'); q.value = 'Melted Iron Shard'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(250);
  const firstCardName = await js(`document.querySelector('#list .card .name').textContent`);
  ok('exact recipe found', firstCardName === 'Melted Iron Shard', firstCardName);
  await js(`document.querySelector('#list .card .trackbtn').click()`);
  await sleep(200);
  const trk = await js('JSON.parse(localStorage.getItem("bdo.tracker") || "{}")');
  const keys = Object.keys(trk.groups || {});
  const g0 = trk.groups ? trk.groups[keys[0]] : null;
  ok('recipe tracked as a group with its materials', trk.v === 2 && keys.length === 1 && g0 && g0.name === 'Melted Iron Shard' && g0.mats['4001'] && g0.mats['4001'].name === 'Iron Ore' && g0.mats['4001'].qty === 5, JSON.stringify(trk).slice(0, 220));
  ok('tracker badge updated', (await js(`document.getElementById('trkcount').textContent`)) === '1');

  // ── tracker view (inside the Recipes tab, via the 📦 Tracked chip) ──
  await js(`document.querySelector('#chips .chip[data-cat="Tracked"]').click()`);
  await sleep(150);
  const trkRows = await js(`document.querySelectorAll('#trk-list .trk-row').length`);
  ok('Tracked chip shows the tracker row', trkRows === 1, 'rows=' + trkRows);
  ok('Tracked view hides the results list + search box (the 📦 icon is lit, no popup)', await js(`document.getElementById('list').style.display === 'none' && document.getElementById('searchwrap').style.display === 'none' && getComputedStyle(document.getElementById('chipmenu')).display === 'block' && !document.querySelector('#chipmenu.open') && (document.querySelector('#chips .chip.active')||{}).dataset.cat === 'Tracked' && document.getElementById('tracker').classList.contains('on')`));
  ok('only the 🔍 Recipes tab remains (⛏ Grind tab hidden for now)', (await js(`[...document.querySelectorAll('.tabs .tab')].map(t => t.dataset.tab).join(',')`)) === 'recipes' && await js(`!document.querySelector('.tab[data-tab="tracker"]') && !document.querySelector('.tab[data-tab="grind"]')`));
  ok('Tracked chip carries the count badge', (await js(`document.querySelector('#chips .chip[data-cat="Tracked"] .count').textContent`)) === '1');
  ok('group header names the item', (await js(`document.querySelector('.trk-group .trk-gname').textContent`)) === 'Melted Iron Shard');
  ok('group header shows its (short) type badge — Heat, full name in the tooltip', await js(`(() => { const b = document.querySelector('.trk-group .trk-ghead .badge'); return b.textContent === 'Heat' && b.title === 'Heating'; })()`));
  ok('tracker summary text', (await js(`document.getElementById('trk-summary').textContent`)).includes('0/1'), await js(`document.getElementById('trk-summary').textContent`));

  // check off + persistence
  await js(`document.querySelector('.trk-row .trk-check').click()`);
  await sleep(120);
  const done = await js(`document.querySelector('.trk-row').classList.contains('done')`);
  ok('checkbox marks item done', done);
  ok('progress = 100%', (await js(`document.getElementById('trk-pct').textContent`)) === '100%');

  // ── ⛏ base materials tab in the tracker (every tracked recipe expanded to raw mats) ──
  const trackerSnap = await js(`JSON.stringify(tracker)`);
  await js(`document.querySelector('#chips .chip[data-cat="Tracked"]').click()`);
  await sleep(200);
  const modeBtns = await js(`[...document.querySelectorAll('#trk-modes .trkmode')].map(b => b.dataset.mode + ':' + b.textContent.trim() + ':' + b.classList.contains('on'))`);
  ok('Tracked view has a Direct / Base materials switch, Direct on by default', modeBtns.length === 2 && modeBtns[0].startsWith('direct:') && modeBtns[0].endsWith(':true') && /Base materials/.test(modeBtns[1]), JSON.stringify(modeBtns));
  await js(`document.querySelector('#trk-modes .trkmode[data-mode="base"]').click()`);
  await sleep(200);
  const baseOne = await js(`(() => { const rows = [...document.querySelectorAll('#trk-list .trk-brow')].map(r => ({ k: r.dataset.key, name: r.querySelector('.trk-name').textContent, q: r.querySelector('.trk-qtyv').textContent })); return { rows, head: (document.querySelector('#trk-list .trk-gname')||{}).textContent, sum: document.getElementById('trk-summary').textContent, stored: localStorage.getItem('bdo.trkmode') }; })()`);
  ok('base tab expands the tracked Melted Iron Shard into raw Iron Ore ×5', baseOne.rows.length === 1 && baseOne.rows[0].name === 'Iron Ore' && baseOne.rows[0].q === '5' && /Base materials/.test(baseOne.head) && baseOne.stored === 'base', JSON.stringify(baseOne));

  // a two-level recipe: Steel = 5 Melted Iron Shard + 5 Coal → base Iron Ore ×25 + Coal ×5
  await js(`(() => { tracker = { v: 2, groups: {}, base: {} }; saveTracker(); const r = RECIPES.find(x => x.n === 'Steel' && (x.m || []).some(m => m.n === 'Melted Iron Shard')); addRecipeToTracker(r, 1); renderTracker(); return 1; })()`);
  await sleep(200);
  const baseSteel = await js(`(() => { const rows = [...document.querySelectorAll('#trk-list .trk-brow')].map(r => r.querySelector('.trk-name').textContent + '×' + r.querySelector('.trk-qtyv').textContent); return { rows, sum: document.getElementById('trk-summary').textContent, pct: document.getElementById('trk-pct').textContent }; })()`);
  ok('Steel (5 Melted Iron Shard + 5 Coal) expands all the way down: Iron Ore ×25 + Coal ×5, no intermediate left',
    baseSteel.rows.join(',') === 'Coal×5,Iron Ore×25' && /base materials gathered/.test(baseSteel.sum) && baseSteel.pct === '0%', JSON.stringify(baseSteel));

  // ticking a base row persists in tracker.base and moves the progress
  await js(`document.querySelector('#trk-list .trk-brow .trk-check').click()`);
  await sleep(150);
  const baseTick = await js(`({ done: document.querySelectorAll('#trk-list .trk-brow.done').length, pct: document.getElementById('trk-pct').textContent, base: JSON.parse(localStorage.getItem('bdo.tracker') || '{}').base })`);
  ok('ticking a base material saves the tick (tracker.base) and updates the progress bar', baseTick.done === 1 && baseTick.pct === '50%' && Object.keys(baseTick.base || {}).length === 1, JSON.stringify(baseTick));

  const pick = await js(`(() => { const shard = RECIPES.find(x => (x.o || []).some(o => o.n === 'Melted Iron Shard')); const sid = shard.o.find(o => o.n === 'Melted Iron Shard').id; const p = basePickRecipe(sid); const wheat = RECIPES.find(x => (x.o || []).some(o => o.n === 'Wheat')); const wid = wheat.o.find(o => o.n === 'Wheat').id; const wp = basePickRecipe(wid); return { pick: p ? p.id + '|' + p.n + '|' + (p.m || []).map(m => m.n + ' ' + m.q).join('+' ) : null, wheat: wp ? wp.id + '|' + wp.t : null }; })()`);
  ok('route picker takes the real recipe (Melted Iron Shard ← 5 Iron Ore), never the gear-dismantle or the X→X conversion',
    pick.pick === 'm1|Melted Iron Shard|Iron Ore 5' && !/Simple Cooking/.test(pick.wheat || ''), JSON.stringify(pick));

  // uncheck all wipes base ticks too; switch back to Direct
  await js(`document.getElementById('trk-uncheck').click()`);
  await sleep(150);
  ok('↺ Uncheck all clears the base ticks as well', await js(`document.querySelectorAll('#trk-list .trk-brow.done').length === 0 && Object.keys(JSON.parse(localStorage.getItem('bdo.tracker') || '{}').base || {}).length === 0`));
  await js(`document.querySelector('#trk-modes .trkmode[data-mode="direct"]').click()`);
  await sleep(150);
  const backDirect = await js(`({ groups: document.querySelectorAll('#trk-list .trk-group').length, rows: document.querySelectorAll('#trk-list .trk-row').length, stored: localStorage.getItem('bdo.trkmode'), sum: document.getElementById('trk-summary').textContent })`);
  ok('switching back to Direct shows the tracked groups again and remembers the choice', backDirect.groups === 1 && backDirect.rows === 2 && backDirect.stored === 'direct' && /gathered/.test(backDirect.sum), JSON.stringify(backDirect));
  // ── 📌 track a single material straight from a recipe card ──
  await js(`(() => { tracker = { v: 2, groups: {}, base: {} }; saveTracker(); renderTracker(); el.q.value = 'Steel'; setChip('All'); runSearch(); return 1; })()`);
  await sleep(260);
  const mt0 = await js(`(() => {
    const card = [...document.querySelectorAll('#list .card')].find(c => (c.querySelector('.name') || {}).textContent === 'Steel');
    if (!card) return { ok: false };
    const rows = [...card.querySelectorAll('.matrow')].filter(r => r.dataset.depth === '0');
    const coal = rows.find(r => r.dataset.name === 'Coal'), shard = rows.find(r => r.dataset.name === 'Melted Iron Shard');
    return { ok: true, n: rows.length, chips: rows.every(r => !!r.querySelector('.mtrack')), title: (coal.querySelector('.mtrack') || {}).title,
             coalId: coal.dataset.mid, coalNeed: coal.dataset.need, shardId: shard.dataset.mid, shardNeed: shard.dataset.need };
  })()`);
  ok('every material row of a recipe card has a 📌 chip to track that single material (title says how much is needed)',
    mt0.ok && mt0.chips && /Track Coal/.test(mt0.title) && mt0.coalNeed === '5' && mt0.shardNeed === '5' && !!mt0.coalId && !!mt0.shardId, JSON.stringify(mt0));
  await js(`(() => { const card = [...document.querySelectorAll('#list .card')].find(c => (c.querySelector('.name') || {}).textContent === 'Steel'); card.querySelector('.matrow[data-name="Coal"] .mtrack').click(); return 1; })()`);
  await sleep(200);
  const mt1 = await js(`(() => { const ids = Object.keys(tracker.groups); const g = tracker.groups[ids[0]]; return { ids, single: !!(g && g.single), name: g && g.name, mats: g ? Object.values(g.mats).map(m => m.name + '×' + m.qty) : [], toast: document.getElementById('toast').textContent, on: !!document.querySelector('#list .matrow[data-name="Coal"] .mtrack.on') }; })()`);
  ok('clicking 📌 adds ONLY that material — its own group (mat:<id>, single) holding Coal ×5, nothing else from the recipe',
    mt1.ids.length === 1 && mt1.ids[0] === 'mat:' + mt0.coalId && mt1.single && mt1.name === 'Coal' && mt1.mats.join() === 'Coal×5' && /Tracking Coal ×5/.test(mt1.toast) && mt1.on, JSON.stringify(mt1));
  await js(`(() => { const card = [...document.querySelectorAll('#list .card')].find(c => (c.querySelector('.name') || {}).textContent === 'Steel'); card.querySelector('.matrow[data-name="Coal"] .mtrack').click(); return 1; })()`);
  await sleep(200);
  const mt2 = await js(`(() => { const g = tracker.groups[Object.keys(tracker.groups)[0]]; return { groups: Object.keys(tracker.groups).length, mats: Object.values(g.mats).map(m => m.name + '×' + m.qty) }; })()`);
  ok('pressing 📌 on the same material again adds up the amount instead of duplicating the row (Coal ×10)', mt2.groups === 1 && mt2.mats.join() === 'Coal×10', JSON.stringify(mt2));
  // the tracked material lands in the 📦 Tracked view like any other group, with a 📌 material badge
  await js(`setChip('Tracked')`);
  await sleep(220);
  const mt3 = await js(`(() => { const g = document.querySelector('#trk-list .trk-group'); const b = g && g.querySelector('.trk-ghead .badge'); return { groups: document.querySelectorAll('#trk-list .trk-group').length, gid: g && g.dataset.gid, badge: b && b.textContent, name: (g && g.querySelector('.trk-gname') || {}).textContent, row: g ? g.querySelector('.trk-row .trk-name').textContent + ' ' + g.querySelector('.trk-row input.trk-qty').value : '', count: document.getElementById('trkcount').textContent, sum: document.getElementById('trk-summary').textContent }; })()`);
  ok('the single-material group shows in 📦 Tracked with a 📌 material badge, its amount and the chip count',
    mt3.groups === 1 && mt3.gid === 'mat:' + mt0.coalId && mt3.badge === '📌 material' && mt3.name === 'Coal' && mt3.row === 'Coal 10' && mt3.count === '1', JSON.stringify(mt3));
  await js(`document.querySelector('#trk-list .trk-row .trk-check').click()`);
  await sleep(160);
  ok('ticking the tracked material completes it (1/1 · 100%)',
    await js(`document.querySelectorAll('#trk-list .trk-row.done').length === 1 && document.getElementById('trk-pct').textContent === '100%'`));
  // ⛏ Base materials expands a single tracked material on its own: Melted Iron Shard → Iron Ore ×5
  await js(`(() => { tracker = { v: 2, groups: {}, base: {} }; saveTracker(); addMatToTracker(${JSON.stringify(mt0.shardId)}, 'Melted Iron Shard', 5, 1); setChip('Tracked'); TRKMODE = 'base'; saveTracker(); renderTracker(); return 1; })()`);
  await sleep(220);
  const mt4 = await js(`(() => { const rows = [...document.querySelectorAll('#trk-list .trk-brow')].map(r => r.querySelector('.trk-name').textContent + '×' + r.querySelector('.trk-qtyv').textContent); return { rows, sum: document.getElementById('trk-summary').textContent, head: (document.querySelector('#trk-list .trk-ghead .badge') || {}).textContent }; })()`);
  ok('⛏ Base materials expands a single tracked material too: Melted Iron Shard ×5 → 5 crafts → Iron Ore ×25, header counts it as 1 tracked item',
    mt4.rows.join() === 'Iron Ore×25' && /1 tracked item/.test(mt4.sum) && /1 tracked item/.test(mt4.head), JSON.stringify(mt4));
  await js(`(() => { TRKMODE = 'direct'; try { localStorage.setItem('bdo.trkmode', 'direct'); } catch {} setChip('All'); return 1; })()`);
  await sleep(150);

  // ── tracker tools: filter, hide ✓, collapse, tick-all, copy list ──
  await js(`(() => {
    tracker = { v: 2, groups: {}, base: {} };
    const st = RECIPES.find(x => x.n === 'Steel' && (x.m || []).some(m => m.n === 'Melted Iron Shard'));
    addRecipeToTracker(st, 1);
    addMatToTracker('', 'Zinc Ore', 7, 1);
    TRKQ = ''; TRKHIDE = false; TRKCOLL = {}; saveTrkPrefs();
    setChip('Tracked');
    return 1;
  })()`);
  await sleep(260);
  const tk0 = await js(`(() => { const g = [...document.querySelectorAll('#trk-list .trk-group')]; const first = g[0]; return { groups: g.length, carets: g.map(x => x.querySelector('.trk-gcaret').textContent).join(''), galls: document.querySelectorAll('#trk-list .trk-gall').length, bars: [...document.querySelectorAll('#trk-list .trk-gprog i')].map(x => x.style.width).join(','), tools: ['trk-q', 'trk-hidedone', 'trk-copy'].every(id => !!document.getElementById(id)), rows: [...first.querySelectorAll('.trk-row .trk-name')].map(x => x.textContent).join('|'), gcount: first.querySelector('.trk-gcount').textContent }; })()`);
  ok('tracker groups get a collapse caret, ✓ tick-all button and a per-group progress bar, and the header has the filter box / hide ✓ / 📋 copy tools',
    tk0.groups === 2 && tk0.carets === '▾▾' && tk0.galls === 2 && tk0.bars === '0%,0%' && tk0.tools && tk0.rows === 'Coal|Melted Iron Shard' && tk0.gcount === '0/2', JSON.stringify(tk0));
  // filter by a material name
  await js(`(() => { const q = document.getElementById('trk-q'); q.value = 'coal'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await sleep(180);
  const tk1 = await js(`({ groups: document.querySelectorAll('#trk-list .trk-group').length, rows: [...document.querySelectorAll('#trk-list .trk-row .trk-name')].map(x => x.textContent).join('|'), sum: document.getElementById('trk-summary').textContent, none: !!document.querySelector('#trk-list .trk-none') })`);
  ok('typing in the filter box narrows the list to matching materials (coal → Steel → Coal only), the summary still counts everything',
    tk1.groups === 1 && tk1.rows === 'Coal' && /gathered/.test(tk1.sum) && !tk1.none, JSON.stringify(tk1));
  await js(`(() => { const q = document.getElementById('trk-q'); q.value = 'zzz'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await sleep(160);
  const tk2 = await js(`({ groups: document.querySelectorAll('#trk-list .trk-group').length, none: (document.querySelector('#trk-list .trk-none') || {}).textContent || '' })`);
  ok('a filter with no hit shows a "No tracked material matches" note instead of an empty panel', tk2.groups === 0 && /No tracked material matches/.test(tk2.none), JSON.stringify(tk2));
  await js(`(() => { const q = document.getElementById('trk-q'); q.value = ''; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await sleep(180);
  // ✓ tick-one row → group progress bar + count move
  await js(`(() => { const g = [...document.querySelectorAll('#trk-list .trk-group')].find(x => x.querySelector('.trk-gname').textContent === 'Steel'); g.querySelector('.trk-row .trk-check').click(); return 1; })()`);
  await sleep(200);
  const tk3 = await js(`(() => { const g = [...document.querySelectorAll('#trk-list .trk-group')].find(x => x.querySelector('.trk-gname').textContent === 'Steel'); return { count: g.querySelector('.trk-gcount').textContent, bar: g.querySelector('.trk-gprog i').style.width, rows: [...g.querySelectorAll('.trk-row')].map(r => r.querySelector('.trk-name').textContent + (r.classList.contains('done') ? '✔' : '')).join('|'), pct: document.getElementById('trk-pct').textContent }; })()`);
  ok('ticking a row updates that group\'s mini progress bar and count (1/2 · 50%), ticked rows sink to the bottom',
    tk3.count === '1/2' && tk3.bar === '50%' && tk3.rows === 'Melted Iron Shard|Coal✔' && tk3.pct === '33%', JSON.stringify(tk3));
  // hide ticked
  await js(`document.getElementById('trk-hidedone').click()`);
  await sleep(200);
  const tk4 = await js(`(() => { const g = [...document.querySelectorAll('#trk-list .trk-group')].find(x => x.querySelector('.trk-gname').textContent === 'Steel'); return { on: document.getElementById('trk-hidedone').classList.contains('on'), rows: [...g.querySelectorAll('.trk-row .trk-name')].map(x => x.textContent).join('|'), stored: localStorage.getItem('bdo.trkhide'), groups: document.querySelectorAll('#trk-list .trk-group').length }; })()`);
  ok('✓ hide removes the ticked material from the list, lights the button and is remembered (bdo.trkhide)',
    tk4.on && tk4.rows === 'Melted Iron Shard' && tk4.stored === '1' && tk4.groups === 2, JSON.stringify(tk4));
  await js(`document.getElementById('trk-hidedone').click()`);
  await sleep(180);
  // collapse by clicking the group header
  await js(`(() => { const g = [...document.querySelectorAll('#trk-list .trk-group')].find(x => x.querySelector('.trk-gname').textContent === 'Steel'); g.querySelector('.trk-ghead').click(); return 1; })()`);
  await sleep(200);
  const tk5 = await js(`(() => { const g = [...document.querySelectorAll('#trk-list .trk-group')].find(x => x.querySelector('.trk-gname').textContent === 'Steel'); return { coll: g.classList.contains('collapsed'), caret: g.querySelector('.trk-gcaret').textContent, rowShown: getComputedStyle(g.querySelector('.trk-row')).display, stored: localStorage.getItem('bdo.trkcoll') }; })()`);
  ok('clicking a group header collapses it (▸, rows hidden) and the folded state is saved in bdo.trkcoll',
    tk5.coll && tk5.caret === '▸' && tk5.rowShown === 'none' && Object.keys(JSON.parse(tk5.stored || '{}')).length === 1, JSON.stringify(tk5));
  await js(`(() => { const g = [...document.querySelectorAll('#trk-list .trk-group')].find(x => x.querySelector('.trk-gname').textContent === 'Steel'); g.querySelector('.trk-ghead').click(); return 1; })()`);
  await sleep(180);
  // ✓ tick-all toggles the whole group
  await js(`(() => { const g = [...document.querySelectorAll('#trk-list .trk-group')].find(x => x.querySelector('.trk-gname').textContent === 'Steel'); g.querySelector('.trk-gall').click(); return 1; })()`);
  await sleep(200);
  const tk6 = await js(`(() => { const g = [...document.querySelectorAll('#trk-list .trk-group')].find(x => x.querySelector('.trk-gname').textContent === 'Steel'); return { count: g.querySelector('.trk-gcount').textContent, bar: g.querySelector('.trk-gprog i').style.width, done: g.querySelectorAll('.trk-row.done').length }; })()`);
  ok('✓ on a group header ticks every material of that item at once (2/2 · 100%)', tk6.count === '2/2' && tk6.bar === '100%' && tk6.done === 2, JSON.stringify(tk6));
  await js(`(() => { const g = [...document.querySelectorAll('#trk-list .trk-group')].find(x => x.querySelector('.trk-gname').textContent === 'Steel'); g.querySelector('.trk-gall').click(); return 1; })()`);
  await sleep(200);
  ok('pressing ✓ again unticks the whole group (0/2)', await js(`(() => { const g = [...document.querySelectorAll('#trk-list .trk-group')].find(x => x.querySelector('.trk-gname').textContent === 'Steel'); return g.querySelector('.trk-gcount').textContent === '0/2' && g.querySelectorAll('.trk-row.done').length === 0; })()`));
  // 📋 copy: what is still missing, as text
  const tk7 = await js(`(async () => {
    window.__clip = null;
    try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.__clip = t; return Promise.resolve(); } }, configurable: true }); } catch {}
    const g = [...document.querySelectorAll('#trk-list .trk-group')].find(x => x.querySelector('.trk-gname').textContent === 'Steel');
    g.querySelector('.trk-row .trk-check').click();                       // tick Coal → it leaves the list
    await new Promise(r => setTimeout(r, 160));
    document.getElementById('trk-copy').click();
    await new Promise(r => setTimeout(r, 200));
    return { clip: window.__clip, toast: document.getElementById('toast').textContent, left: trackerLeftLines() };
  })()`);
  ok('📋 copy puts the still-missing materials on the clipboard as text (Coal is ticked so it is left out)',
    /^Melted Iron Shard × 5\nZinc Ore × 7$/.test(tk7.clip || '') && /Copied 2 materials/.test(tk7.toast) && tk7.left.length === 2, JSON.stringify(tk7));
  // the filter + hide tools work in ⛏ Base materials mode too
  await js(`(() => { TRKMODE = 'base'; renderTracker(); const q = document.getElementById('trk-q'); q.value = 'iron ore'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await sleep(220);
  const tk8 = await js(`({ rows: [...document.querySelectorAll('#trk-list .trk-brow .trk-name')].map(x => x.textContent).join('|'), count: (document.querySelector('#trk-list .trk-gcount') || {}).textContent })`);
  ok('⛏ Base materials honours the same filter (iron ore → only Iron Ore ×25, header count stays global)',
    tk8.rows === 'Iron Ore' && tk8.count === '0/3', JSON.stringify(tk8));
  await js(`(() => { TRKMODE = 'direct'; try { localStorage.setItem('bdo.trkmode', 'direct'); } catch {} TRKQ = ''; TRKHIDE = false; TRKCOLL = {}; saveTrkPrefs(); setChip('All'); return 1; })()`);
  await sleep(150);

  // put the tracker back the way the rest of the suite expects it
  await js(`(() => { tracker = ${trackerSnap}; saveTracker(); renderTracker(); return 1; })()`);
  await sleep(120);

  // ── alternative list expand ──
  await js(`document.querySelector('#chips .chip[data-cat="All"]').click()`);
  await sleep(120);
  ok('All chip brings the results list back', await js(`document.getElementById('list').style.display === 'block' && document.getElementById('searchwrap').style.display === 'flex' && !document.getElementById('tracker').classList.contains('on')`));
  await js(`(() => { const q = document.getElementById('q'); q.value = 'White Sauce'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(250);
  const hasAlts = await js(`!!document.querySelector('#list .card .alts .more')`);
  ok('alternatives shown for White Sauce', hasAlts);
  if (hasAlts) {
    await js(`document.querySelector('#list .card .alts .more').click()`);
    await sleep(80);
    const altsExpanded = await js(`(() => { const a = document.querySelector('#list .card .alts'); return !!a && !a.querySelector('.more') && a.textContent.includes('Strawberry'); })()`);
    ok('alternatives expand on click', altsExpanded);
  }

  // ── tracker persistence across reload ──
  win.webContents.reload();
  await new Promise(r => win.webContents.once('did-finish-load', r));
  for (let i = 0; i < 100; i++) { if (await js('window.RECIPES && RECIPES.length > 0')) break; await sleep(100); }
  const persisted = await js(`Object.keys((JSON.parse(localStorage.getItem("bdo.tracker") || "{}").groups) || {}).length`);
  ok('tracker persists across reload', persisted === 1, 'n=' + persisted);

  // ── expandable "+" crafting tree ──
  await js(`(() => { const q = document.getElementById('q'); q.value = 'Steel'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(250);
  const plusInfo = await js(`(() => {
    const card = document.querySelector('#list .card');
    const p = card && card.querySelector('.matrow .mplus');
    return { name: card ? card.querySelector('.name').textContent : '', has: !!p, label: p ? p.textContent.trim() : '', title: p ? p.title : '' };
  })()`);
  ok('craftable ingredient shows "+"', plusInfo.has && plusInfo.label.startsWith('+'), JSON.stringify(plusInfo));

  await js(`document.querySelector('#list .card .matrow .mplus').click()`);
  await sleep(120);
  const expanded = await js(`(() => {
    const w = document.querySelector('#list .card .subwrap');
    return w ? { subs: w.querySelectorAll('.subrec').length, title: w.querySelector('.subtitle').textContent, hasAll: !!w.querySelector('.showall') } : null;
  })()`);
  ok('"+" expands how-to-craft panel: Melted Iron Shard shows its 1 real recipe (5 Iron Ore) and hides the 346 gear dismantles',
    expanded && expanded.subs === 1 && !expanded.hasAll && /346 gear dismantles hidden/.test(expanded.title), JSON.stringify(expanded));
  ok('panel title names the ingredient', !!(expanded && expanded.title.includes('Melted Iron Shard')), expanded && expanded.title);

  // show-all still caps at 200 — test it on Magical Shard (229 real recipes)
  await js(`(() => { const q = document.getElementById('q'); q.value = 'Crystal Extraction Tool'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(300);
  await js(`(() => { const row = [...document.querySelectorAll('#list .card .matrow')].find(r => r.dataset.name === 'Magical Shard'); row.querySelector('.mplus').click(); return 1; })()`);
  await sleep(150);
  const shardPanel = await js(`(() => { const w = [...document.querySelectorAll('#list .card .subwrap')].find(x => /Magical Shard/.test(x.querySelector('.subtitle').textContent)); return w ? { subs: w.querySelectorAll('.subrec').length, btn: (w.querySelector('.showall') || {}).textContent || '' } : null; })()`);
  ok('Magical Shard: 5 of 229 real recipes shown + Show all 229 recipes', shardPanel && shardPanel.subs === 5 && /Show all 229 recipes/.test(shardPanel.btn), JSON.stringify(shardPanel));
  await js(`(() => { const w = [...document.querySelectorAll('#list .card .subwrap')].find(x => /Magical Shard/.test(x.querySelector('.subtitle').textContent)); w.querySelector('.showall').click(); return 1; })()`);
  await sleep(200);
  const allCount = await js(`(() => { const w = [...document.querySelectorAll('#list .card .subwrap')].find(x => x.querySelectorAll('.subrec').length > 5); return w ? w.querySelectorAll('.subrec').length : 0; })()`);
  ok('show-all lists up to 200 recipes', allCount === 200, 'n=' + allCount);
  await js(`(() => { const q = document.getElementById('q'); q.value = 'Steel'; q.dispatchEvent(new Event('input')); return 1; })()`);
  await sleep(300);
  await js(`document.querySelector('#list .card .matrow .mplus').click()`);
  await sleep(120);

  await js(`document.querySelector('#list .card .mplus').click()`);
  await sleep(80);
  ok('"+" collapses the panel', await js(`!document.querySelector('#list .card .subwrap')`));

  // nested expansion: Matchlock → Steel → Melted Iron Shard
  await js(`(() => { const q = document.getElementById('q'); q.value = 'Trina Matchlock'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(250);
  const mlName = await js(`document.querySelector('#list .card .name').textContent`);
  await js(`document.querySelector('#list .card .matrow .mplus').click()`);
  await sleep(120);
  const nestedPlus = await js(`!!document.querySelector('#list .card .subwrap .subrec .matrow .mplus')`);
  await js(`document.querySelector('#list .card .subwrap .subrec .matrow .mplus').click()`);
  await sleep(120);
  const nestedWrap = await js(`(() => { const w = document.querySelector('#list .card .subwrap .subwrap'); return w ? w.querySelectorAll('.subrec').length : 0; })()`);
  ok('nested "+" expands second level', nestedPlus && nestedWrap > 0, 'recipe=' + mlName + ' nested subrecs=' + nestedWrap);
  ok('max depth stops the recursion', await js(`(() => {
    // any matrow at MAX_DEPTH must not offer another "+"
    const deep = [...document.querySelectorAll('#list .card .matrow')].filter(r => +r.dataset.depth >= MAX_DEPTH);
    return deep.every(r => !r.querySelector(':scope > .mat > .mplus'));
  })()`));

  // uncraftable ingredient has no "+" (Coal inside Steel's expanded recipe)
  ok('gathered-only ingredients have no "+"', await js(`(() => {
    const row = document.querySelector('#list .card .subwrap .subrec .matrow[data-name="Coal"]');
    return !!row && !row.querySelector('.mplus');
  })()`));

  // ── merged cards: one card per product, other ways expandable ──
  await js(`(() => { const q = document.getElementById('q'); q.value = 'Beer'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(250);
  const cardNames = await js(`[...document.querySelectorAll('#list .card .name')].map(n => n.textContent)`);
  ok('one card per product (no duplicate names)', cardNames.length > 0 && new Set(cardNames).size === cardNames.length, JSON.stringify(cardNames));
  ok('beer group merges its 2 real recipes (the duplicate substitute copy is gone)', await js(`filtered.find(g => g.name === 'Beer').recipes.length === 2`));
  const metaTxt = await js(`document.querySelector('#list .meta').textContent`);
  ok('meta counts items and recipes', /items/.test(metaTxt) && /recipes/.test(metaTxt), metaTxt);

  const waysLabel = await js(`(() => { const b = document.querySelector('#list .card .waysbtn'); return b ? b.textContent : ''; })()`);
  ok('ways toggle labels the merged count', /other way/.test(waysLabel), waysLabel);
  ok('ways list starts collapsed', await js(`!document.querySelector('#list .card .wayslist')`));

  await js(`document.querySelector('#list .card .waysbtn').click()`);
  await sleep(120);
  const wayInfo = await js(`(() => {
    const ws = [...document.querySelectorAll('#list .card .way')];
    return { n: ws.length, trackBtns: ws.filter(w => w.querySelector('.trackbtn')).length,
             firstMats: ws[0] ? [...ws[0].querySelectorAll('.mname')].map(x => x.textContent) : [] };
  })()`);
  ok('"other ways" expands into the 1 variant recipe (Wheat + Purified Water)', wayInfo.n === 1 && wayInfo.trackBtns === 1 && /Purified Water/.test(wayInfo.firstMats.join(',')), JSON.stringify(wayInfo));

  const before = await js(`Object.keys(JSON.parse(localStorage.getItem('bdo.tracker') || '{}').groups || {}).length`);
  const wayId = await js(`document.querySelector('#list .card .way .trackbtn').dataset.id`);
  await js(`document.querySelector('#list .card .way .trackbtn').click()`);
  await sleep(200);
  const trackCheck = await js(`(() => {
    const r = RECIPES.find(x => x.id === ${JSON.stringify(wayId)});
    const t = JSON.parse(localStorage.getItem('bdo.tracker') || '{}');
    const g = t.groups && t.groups[${JSON.stringify(wayId)}];
    return { groupNamed: g ? g.name : null,
             added: !!g && r.m.every(m => g.mats[m.id || m.n] && g.mats[m.id || m.n].qty > 0),
             groups: Object.keys(t.groups || {}).length };
  })()`);
  ok('tracking a variant opens its own group with its materials', trackCheck.added && trackCheck.groupNamed === 'Beer' && trackCheck.groups > before, JSON.stringify(trackCheck));

  await js(`document.querySelector('#list .card .waysbtn').click()`);
  await sleep(100);
  ok('"other ways" collapses again', await js(`!document.querySelector('#list .card .wayslist') && /other way/.test(document.querySelector('#list .card .waysbtn').textContent)`));

  // ── "+" only on really craftable items ──
  const prodInfo = await js(`(() => {
    const all = [...PRODUCED.values()].flat();
    return {
      items: PRODUCED.size,
      empty: all.filter(r => !r.m || !r.m.length).length,
      selfOnly: [...PRODUCED.entries()].flatMap(([id, rs]) => rs.filter(r => r.m.every(m => m.id === id))).length,
      tuvala: PRODUCED.has('721051'), deboreka: PRODUCED.has('12094'),
    };
  })()`);
  ok('no "+" for dismantle-only items (Tuvala Ore, Deboreka Ring)', !prodInfo.tuvala && !prodInfo.deboreka, JSON.stringify(prodInfo));
  ok('every craftable entry has real materials, no self-loops', prodInfo.empty === 0 && prodInfo.selfOnly === 0, JSON.stringify(prodInfo));
  ok('Tuvala Ore row renders without "+"', !(await js(`matRowHTML({id:'721051', n:'Tuvala Ore', q:1, qr:'1'}, 0, [])`)).includes('mplus'));

  // ── favorites ──
  await js(`(() => { const q = document.getElementById('q'); q.value = 'Beer'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(250);
  const favBefore = await js(`document.querySelector('#list .card .favbtn').textContent`);
  await js(`document.querySelector('#list .card .favbtn').click()`);
  await sleep(120);
  const favAfter = await js(`(() => { const b = document.querySelector('#list .card .favbtn'); return { txt: b.textContent, on: b.classList.contains('on'), stored: JSON.parse(localStorage.getItem('bdo.favs') || '[]') }; })()`);
  ok('star toggles favorite and persists', favBefore === '☆' && favAfter.txt === '★' && favAfter.on && favAfter.stored.includes('beer'), JSON.stringify(favAfter));

  await js(`document.querySelector('.chip[data-cat="Favorites"]').click()`);
  await sleep(250);
  const favNames = await js(`[...document.querySelectorAll('#list .card .name')].map(n => n.textContent)`);
  ok('Favorites chip lists only favorites', favNames.length === 1 && favNames[0] === 'Beer', JSON.stringify(favNames));

  await js(`document.querySelector('#list .card .favbtn').click()`);
  await sleep(200);
  ok('unfavoriting empties the Favorites view', await js(`document.querySelectorAll('#list .card').length === 0`));
  await js(`document.querySelector('.chip[data-cat="All"]').click()`);
  await sleep(200);

  // ── BDOCodex links (recipe + component "where to find") ──
  await js(`(() => { const q = document.getElementById('q'); q.value = 'Steel'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(250);
  await js(`document.querySelector('#list .card .extlink.title').click()`);
  await sleep(120);
  const extRecipe = lastExternal;
  await js(`document.querySelector('#list .card .matrow .extlink').click()`);
  await sleep(120);
  const extItem = lastExternal;
  ok('recipe title links to BDOCodex', /^https:\/\/bdocodex\.com\/us\/m?recipe\/\d+\/$/.test(extRecipe || ''), extRecipe);
  ok('material links to its item page (where to find)', /^https:\/\/bdocodex\.com\/us\/item\/\d+\/$/.test(extItem || ''), extItem);

  // ── tracker: custom amount + custom item ──
  await js(`document.querySelector('#chips .chip[data-cat="Tracked"]').click()`);
  await sleep(150);
  await js(`(() => { const i = document.querySelector('#trk-list .trk-qty'); i.value = '500'; i.dispatchEvent(new Event('change', {bubbles:true})); })()`);
  await sleep(150);
  const qtyAfter = await js(`(() => { const t = JSON.parse(localStorage.getItem('bdo.tracker') || '{}'); return Object.values(t.groups).flatMap(g => Object.values(g.mats).map(m => m.qty)); })()`);
  ok('editing the amount updates the tracker', qtyAfter.includes(500), JSON.stringify(qtyAfter));

  // the add-item picker was removed on request
  ok('no add-item picker in the tracker', await js(`!document.querySelector('#trk-addbtn') && !document.querySelector('#trk-addform') && !document.querySelector('#trk-suggest')`));

  // delete a whole tracked item group (the Beer way tracked earlier)
  await js(`(() => { const g = [...document.querySelectorAll('.trk-group')].find(x => x.dataset.gid === ${JSON.stringify(wayId)}); g.querySelector('.trk-gdel').click(); })()`);
  await sleep(150);
  ok('group delete removes the whole item', await js(`!document.querySelector('.trk-group[data-gid=' + JSON.stringify(${JSON.stringify(wayId)}) + ']')`));

  // zero amount removes the last material → its group disappears
  await js(`(() => { const i = document.querySelector('#trk-list .trk-qty'); i.value = '0'; i.dispatchEvent(new Event('change', {bubbles:true})); })()`);
  await sleep(150);
  ok('amount 0 removes the material and its group', await js(`Object.keys(tracker.groups).length === 0`), 'groups=' + await js(`Object.keys(tracker.groups).join(',')`));

  // ── settings: only from the radial wheel's ⚙ Config segment (no gear on the crafting page) ──
  ok('no ⚙ gear on the crafting page any more — the radial wheel ⚙ Config segment is the only way in', await js(`!document.querySelector('header #setbtn') && !document.querySelector('#setbtn') && !!document.querySelector('#settings') && !!document.querySelector('#wheel .whl[data-act="settings"]') && /Config/.test(document.querySelector('#wheel .whl[data-act="settings"] b').textContent)`));
  ok('settings panel starts closed', await js(`!document.querySelector('#settings').classList.contains('on')`));
  await js(`wheelAction('settings')`);
  await sleep(240);
  ok('⚙ Config on the radial wheel opens the settings panel', await js(`document.querySelector('#settings').classList.contains('on')`));
  const st0 = await js(`({ v: document.querySelector('#set-opacity').value, lab: document.querySelector('#set-opacity-val').textContent })`);
  ok('slider reflects the current opacity', st0.v === '100' && st0.lab === '100%', JSON.stringify(st0));
  await js(`(() => { const s = document.querySelector('#set-opacity'); s.value = '60'; s.dispatchEvent(new Event('input', {bubbles:true})); s.dispatchEvent(new Event('change', {bubbles:true})); })()`);
  await sleep(120);
  const st1 = await js(`({ op: opacity, lab: document.querySelector('#set-opacity-val').textContent })`);
  ok('slider changes the overlay opacity', Math.abs(st1.op - 0.6) < 1e-9 && Math.abs(lastOpacity - 0.6) < 1e-9 && st1.lab === '60%', JSON.stringify(st1) + ' ipc=' + lastOpacity);
  const bar = await js(`document.querySelector('#set-opacity').style.getPropertyValue('--fill')`);
  ok('slider fill tracks the value', bar === '60%', bar);
  // Config is its OWN page now (like the wiki), not a popover over the crafting view
  const cfgPage = await js(`(() => { const p = document.getElementById('settings'); const cs = getComputedStyle(p); const app = document.getElementById('app').getBoundingClientRect(); const r = p.getBoundingClientRect();
    return { pos: cs.position, on: p.classList.contains('on'), bg: cs.backgroundColor, w: Math.round(r.width), aw: Math.round(app.width), h: Math.round(r.height), ah: Math.round(app.height),
      top: Math.round(r.top - app.top), title: (p.querySelector('.settitle')||{}).textContent, back: !!(p.querySelector('#set-close')),
      covers: document.elementFromPoint(Math.round(app.left + app.width / 2), Math.round(app.top + app.height / 2)) === p || p.contains(document.elementFromPoint(Math.round(app.left + app.width / 2), Math.round(app.top + app.height / 2))),
      listVisible: (() => { const l = document.getElementById('list'); const rr = l.getBoundingClientRect(); return document.elementFromPoint(Math.round(rr.left + 40), Math.round(rr.top + 30)) === l || l.contains(document.elementFromPoint(Math.round(rr.left + 40), Math.round(rr.top + 30))); })() }; })()`);
  ok('⚙ Config is a full page of its own (absolute inset 0, same box as the app, solid background, title + ✕ Back) — it covers the crafting view instead of floating over it',
    cfgPage.pos === 'absolute' && cfgPage.on && cfgPage.top <= 2 && Math.abs(cfgPage.w - cfgPage.aw) <= 3 && Math.abs(cfgPage.h - cfgPage.ah) <= 4 && cfgPage.covers && !cfgPage.listVisible && cfgPage.title === '⚙ Config' && cfgPage.back && !/rgba\(0, 0, 0, 0\)/.test(cfgPage.bg), JSON.stringify(cfgPage));
  await js(`document.dispatchEvent(new MouseEvent('mousedown', {bubbles:true}))`);
  await sleep(80);
  ok('a click on the page never closes Config — there is nothing underneath to click by accident', await js(`document.querySelector('#settings').classList.contains('on')`));
  await js(`document.getElementById('set-close').click()`);
  await sleep(120);
  ok('the ✕ Back button closes the Config page and goes back to the radial menu (compact wheel mode)', await js(`!document.querySelector('#settings').classList.contains('on') && document.body.dataset.mode === 'compact' && getComputedStyle(document.getElementById('wheel')).display !== 'none' && getComputedStyle(document.getElementById('app')).display === 'none'`));
  await js(`wheelAction('settings')`);
  await sleep(350);
  ok('reopening Config from the wheel puts the panel back (mode panel, page on)', await js(`document.body.dataset.mode === 'panel' && document.getElementById('settings').classList.contains('on')`));
  await js(`wheelAction('settings')`);
  await sleep(240);
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(120);
  ok('Escape closes the Config page too, back to the radial menu and without arming the double-Esc quit', await js(`!document.querySelector('#settings').classList.contains('on') && escTimer === null && document.body.dataset.mode === 'compact'`));
  await js(`wheelAction('craft')`);
  await sleep(220);
  await js(`wheelAction('settings')`);
  await sleep(220);
  await js(`wheelAction('craft')`);
  await sleep(220);
  ok('going back to Craft from the wheel closes the Config page', await js(`!document.querySelector('#settings').classList.contains('on') && document.querySelectorAll('#chips .chip').length === 10 && activeTab === 'recipes'`));

  // ── 📚 Knowledge → 📖 Wiki view: the radial wheel's 📖 Wiki segment opens a hub of square subject tiles ──
  const kb0 = await js(`(() => ({ inSettings: !!document.querySelector('#settings #kview'), kview: !!document.getElementById('kview'), wikiSeg: !!document.querySelector('#wheel .whl[data-act="knowledge"]'),
    segLabel: (document.querySelector('#wheel .whl[data-act="knowledge"] b') || {}).textContent || '', segIco: (document.querySelector('#wheel .whl[data-act="knowledge"] span') || {}).textContent || '',
    hub: !!document.getElementById('kpage-wiki'), tiles: document.querySelectorAll('#wtiles .wtile').length, subjects: (typeof WIKI_SUBJECTS !== 'undefined') ? WIKI_SUBJECTS.length : -1,
    rows: document.querySelectorAll('#kcombos .krow').length, data: (typeof KB_COMBOS !== 'undefined') ? KB_COMBOS.length : -1 }))()`);
  ok('wheel segment renamed 📖 Wiki (was Learn) and the view is a hub of square subject tiles',
    kb0.kview && kb0.wikiSeg && !kb0.inSettings && kb0.segLabel === 'Wiki' && kb0.segIco === '📖' && kb0.hub && kb0.tiles === kb0.subjects && kb0.tiles >= 2, JSON.stringify(kb0));
  ok('all 164 lightstone combinations (82 combat + 82 life skill) render from KB_COMBOS with a count line', kb0.rows === 164 && kb0.data === 164 && /^164 lightstone combinations$/.test(await js(`document.getElementById('kcount').textContent`)), 'rows=' + kb0.rows);
  lastMode = null;
  await js(`applyModeUI('compact'); document.querySelector('#wheel .whl[data-act="knowledge"]').click()`);
  await sleep(350);
  ok('📖 Wiki segment opens the panel on the wiki hub (not a search box)',
    (await js(`document.body.dataset.mode`)) === 'panel' && lastMode === 'panel' && (await js(`document.getElementById('kview').classList.contains('on') && document.getElementById('kpage-wiki').classList.contains('on') && !document.getElementById('kpage-combos').classList.contains('on')`)), 'mode=' + lastMode);
  const tiles = await js(`({ n: document.querySelectorAll('#wtiles .wtile').length, sq: [...document.querySelectorAll('#wtiles .wtile')].every(t => { const r = t.getBoundingClientRect(); return r.width > 60 && Math.abs(r.width - r.height) <= 2; }),
    icons: [...document.querySelectorAll('#wtiles .wtile .wtile-ico')].map(x => x.textContent).join(''), names: [...document.querySelectorAll('#wtiles .wtile b')].map(x => x.textContent).join('|'),
    title: document.getElementById('kview-title').textContent, back: getComputedStyle(document.getElementById('kback')).display })`);
  ok('hub shows one SQUARE icon tile per subject — ✨ Lightstone Effects and ⚔️ PvE Infinite combos',
    tiles.n === 2 && tiles.sq && tiles.icons === '✨⚔️' && /Lightstone Effects/.test(tiles.names) && /PvE Infinite combos/.test(tiles.names) && !/Amplified/.test(tiles.names) && tiles.title === '📖 Wiki' && tiles.back === 'none', JSON.stringify(tiles));
  ok('⚡ Amplified Lightstones is merged into ✨ Lightstone Effects — no tile, no page, no renderAmp',
    await js(`!document.getElementById('kpage-artifacts') && !document.getElementById('kpage-amp') && !document.querySelector('#wtiles .wtile[data-subject="amp"]') && !document.querySelector('#wtiles .wtile[data-subject="artifacts"]') && document.querySelectorAll('#wtiles .wtile').length === 2 && WIKI_SUBJECTS.length === 2 && typeof renderAmp === 'undefined' && KB_AMPLIFIED.length === 31`));
  ok('the amplified table stays as the per-stone lookup (31 = 16 Fire + 8 Earth + 7 Wind · base + amplified effect, keyed by stone name)',
    await js(`KB_AMPLIFIED.length === 31 && KB_AMPLIFIED.filter(x => x.n.indexOf('Fire:') === 0).length === 16 && KB_AMPLIFIED.filter(x => x.n.indexOf('Earth:') === 0).length === 8 && KB_AMPLIFIED.filter(x => x.n.indexOf('Wind:') === 0).length === 7 && KB_AMPLIFIED.every(x => x.e && x.b && x.e !== x.b && AMP_BY_KEY[x.n] === x)`));
  await js(`document.querySelector('#wtiles .wtile[data-subject="combos"]').click()`);
  await sleep(220);
  ok('clicking the Lightstone Effects tile opens that page (search focused, "Back" shown in the header)',
    await js(`document.getElementById('kpage-combos').classList.contains('on') && !document.getElementById('kpage-wiki').classList.contains('on') && document.activeElement === document.getElementById('ksearch') && document.getElementById('kback').classList.contains('on') && document.getElementById('kback').textContent === 'Back' && /Lightstone Effects/.test(document.getElementById('kview-title').textContent)`));
  const kq = async (v) => { await js(`(() => { const i = document.getElementById('ksearch'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await sleep(120); return js(`({ rows: document.querySelectorAll('#kcombos .krow').length, count: document.getElementById('kcount').textContent, text: document.getElementById('kcombos').textContent, marks: document.querySelectorAll('#kcombos mark').length, clear: getComputedStyle(document.getElementById('kclear')).display, empty: !!document.querySelector('#kcombos .kempty') })`); };
  const kQ1 = await kq('the wild');
  ok('search "the wild" narrows to the 4 The Wild combos, highlights the match and updates the count',
    kQ1.rows === 4 && /^4 \/ 164 combinations$/.test(kQ1.count) && kQ1.marks >= 4 && kQ1.clear !== 'none' && /The Wild/.test(kQ1.text), JSON.stringify({ rows: kQ1.rows, count: kQ1.count, marks: kQ1.marks }));
  const kQ2 = await kq('predation');
  ok('search "predation" finds every combo that uses Lightstone of Fire: Predation', kQ2.rows >= 9 && kQ2.rows < 164 && /Predation/.test(kQ2.text) && kQ2.marks >= kQ2.rows, JSON.stringify({ rows: kQ2.rows, count: kQ2.count }));
  const kQ3 = await kq('+9');
  ok('search also matches the effect column ("+9")', kQ3.rows >= 1 && /Extra AP Against Monsters \+9/.test(kQ3.text), JSON.stringify({ rows: kQ3.rows }));
  const kQ4 = await kq('zzzz-nothing');
  ok('a search with no hit shows the empty message and 0 / 164', kQ4.rows === 0 && kQ4.empty && /^0 \/ 164 combinations$/.test(kQ4.count), JSON.stringify({ rows: kQ4.rows, count: kQ4.count }));
  await js(`document.getElementById('kclear').click()`);
  await sleep(120);
  ok('✕ clear restores the full list (164 rows) and empties the box',
    await js(`document.getElementById('ksearch').value === '' && document.querySelectorAll('#kcombos .krow').length === 164 && document.getElementById('kcount').textContent === '164 lightstone combinations'`));
  // ↕ sorting options + full-result review (all 164 rows present in every order)
  const sortRes = await js(`(() => {
    const sel = document.getElementById('ksort');
    const rows = () => [...document.querySelectorAll('#kcombos .krow')];
    const names = () => rows().map(r => r.querySelector('b').textContent);
    const effects = () => rows().map(r => r.querySelector('span').textContent);
    const set = (m) => { sel.value = m; sel.dispatchEvent(new Event('change', { bubbles: true })); };
    const base = KB_COMBOS.map(c => c.n);
    set('az'); const az = names();
    set('za'); const za = names();
    set('eff'); const eff = effects();
    const effSorted = eff.every((x, i) => i === 0 || eff[i - 1].localeCompare(x) <= 0);
    const effNames = names();
    set('def'); const def = names();
    return { opts: [...sel.options].map(o => o.value), az, za, effOk: effSorted && effNames.length === 164, effN: effNames.length, def, base, stored: localStorage.getItem('bdo.ksort'), rows: rows().length };
  })()`);
  const azExp = [...sortRes.base].sort((a, b) => a.localeCompare(b));
  ok('sort options: Default order / Name A→Z / Name Z→A / Effect A→Z all keep 164 rows',
    sortRes.opts.join(',') === 'def,az,za,eff' && sortRes.az.length === 164 && sortRes.za.length === 164 && sortRes.rows === 164 && sortRes.stored === 'def', JSON.stringify({ opts: sortRes.opts, rows: sortRes.rows, stored: sortRes.stored }));
  ok('Name A → Z and Name Z → A reorder the list exactly (reverse of each other); Effect A → Z is sorted by effect',
    JSON.stringify(sortRes.az) === JSON.stringify(azExp) && JSON.stringify(sortRes.za) === JSON.stringify([...azExp].reverse()) && sortRes.effOk && sortRes.effN === 164, JSON.stringify({ az0: sortRes.az[0], za0: sortRes.za[0] }));
  ok('Default order restores the original KB_COMBOS order', JSON.stringify(sortRes.def) === JSON.stringify(sortRes.base));
  await js(`(() => { const s = document.getElementById('ksort'); s.value = 'za'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(120);
  const zaClick = await js(`(() => { const r = document.querySelector('#kcombos .krow'); const nm = r.querySelector('b').textContent; r.click(); return { nm, head: (document.querySelector('#kdetail .kd-head b') || {}).textContent || '' }; })()`);
  ok('clicking a row while sorted still opens the right combination', zaClick.nm === sortRes.za[0] && zaClick.head === sortRes.za[0], JSON.stringify(zaClick));
  await js(`(() => { window.__r == null; document.getElementById('kback').click(); })()`);
  await sleep(150);
  await js(`document.querySelector('#wtiles .wtile[data-subject="combos"]').click()`);
  await sleep(220);
  await js(`(() => { const s = document.getElementById('ksort'); s.value = 'def'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(120);
  const present = await js(`(() => { const dom = [...document.querySelectorAll('#kcombos .krow b')].map(x => x.textContent); return { dom: dom.length, unique: new Set(dom).size, missing: KB_COMBOS.filter(c => !dom.includes(c.n)).map(c => c.n), klen: KB_COMBOS.length, bad: KB_COMBOS.filter(c => !c.n || !c.s || !c.e).length }; })()`);
  ok('review: all 164 lightstone combos are present in the list — 164 unique rows, none missing, every entry has name/stones/effect',
    present.dom === 164 && present.unique === 164 && present.missing.length === 0 && present.klen === 164 && present.bad === 0, JSON.stringify(present));
  // completeness review: the previously missing life-skill combos are there + every stone key resolves to a known lightstone
  const cover = await js(`(() => { const names = KB_COMBOS.map(c => c.n); const must = ["Yawning Hedgehog", "Blink of an Eye", "Delotia", "Hand of Manos", "Fortress of Nature", "The Wild", "The Wild: Humans", "The Wild: Kamasylvia", "The Wild: Demihumans", "Crocodile's Tooth", "Dedication", "Progress", "Boulder", "Choice & Focus", "Eye of a Hawk", "Nibbles", "Whaling", "Crouching Predator", "Scurrying Weasel", "Ocean's Embrace", "Fast & Ragious", "Wondrous Journey"]; const missing = must.filter(n => !names.includes(n)); const unres = []; const stoneSet = new Set(); for (const c of KB_COMBOS) for (const p of kStoneParts(c.s)) { const k = kStoneKey(p.n); stoneSet.add(k); if (!LS_INFO[k]) unres.push(c.n + ' -> ' + p.n + ' (' + k + ')'); } return { must: must.length, missing, unres: unres.slice(0, 6), unresN: unres.length, stones: stoneSet.size, life: KB_COMBOS.filter(c => /Flora/.test(c.s)).length, combat: KB_COMBOS.filter(c => !/Flora/.test(c.s)).length }; })()`);
  ok('review: the whole wiki list is covered — life-skill combos (Hedgehog, Blink of an Eye, …) included, 82 combat + 82 life, every one of the 52 lightstones resolves in LS_INFO',
    cover.missing.length === 0 && cover.unresN === 0 && cover.life === 82 && cover.combat === 82 && cover.stones === 52, JSON.stringify(cover));
  // life-skill combos that were missing (Hedgehog / Blink of an Eye) — searchable and openable
  const kqh = await kq('hedgehog');
  ok('search "hedgehog" finds Yawning Hedgehog (life-skill combo), with its stones and effect', kqh.rows === 1 && /Yawning Hedgehog/.test(kqh.text) && /Flora: Plains/.test(kqh.text) && /Gathering Item Drop Rate \+10%/.test(kqh.text), JSON.stringify({ rows: kqh.rows, count: kqh.count }));
  await js(`document.querySelector('#kcombos .krow').click()`);
  await sleep(180);
  const kdh = await js(`({ head: document.querySelector('#kdetail .kd-head b').textContent, eff: document.querySelector('#kdetail .kd-head span').textContent, stones: [...document.querySelectorAll('#kdetail .kstone')].map(x => x.dataset.key + '|' + x.querySelector('em').textContent), sub: document.querySelector('#kdetail .kd-sub').textContent })`);
  ok('Yawning Hedgehog detail: 4 slots (Plains + Forest + Wildlife + Iridescent) each with its Flora effect',
    kdh.head === 'Yawning Hedgehog' && /Gathering Item Drop Rate \+10%/.test(kdh.eff) && kdh.stones.length === 4 && /^Flora: Plains\|Gathering EXP: \+5% at 3× · \+8% at 4×$/.test(kdh.stones[0]) && /^Flora: Forest\|Gathering Mastery \+5$/.test(kdh.stones[1]) && /^Flora: Wildlife\|Life EXP \+3%$/.test(kdh.stones[2]) && /^Iridescent\|Wildcard — no stats, fills the 4th slot$/.test(kdh.stones[3]) && /Iridescent in the 4th slot/.test(kdh.sub), JSON.stringify({ head: kdh.head, stones: kdh.stones, sub: kdh.sub }));
  await js(`document.getElementById('kback').click()`);
  await sleep(150);
  await js(`document.querySelector('#wtiles .wtile[data-subject="combos"]').click()`);
  await sleep(220);
  const kqb = await kq('blink of an eye');
  ok('search "blink of an eye" finds the Blink of an Eye combo', kqb.rows === 1 && /Blink of an Eye/.test(kqb.text) && /Hunting Mastery \+20/.test(kqb.text), JSON.stringify({ rows: kqb.rows, count: kqb.count }));
  await js(`document.querySelector('#kcombos .krow').click()`);
  await sleep(180);
  const kdb = await js(`({ head: document.querySelector('#kdetail .kd-head b').textContent, qty: [...document.querySelectorAll('#kdetail .kq')].map(x => x.textContent).join(','), keys: [...document.querySelectorAll('#kdetail .kstone')].map(x => x.dataset.key).join('|') })`);
  ok('Blink of an Eye detail: Flora: Trap + 2× Flora: Track + Iridescent', kdb.head === 'Blink of an Eye' && kdb.keys === 'Flora: Trap|Flora: Track|Iridescent' && kdb.qty === '1×,2×,1×', JSON.stringify(kdb));
  await js(`document.getElementById('kback').click()`);
  await sleep(150);
  await js(`document.querySelector('#wtiles .wtile[data-subject="combos"]').click()`);
  await sleep(220);
  await js(`(() => { const i = document.getElementById('ksearch'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(150);
  // Back — the gold header button on every wiki page (no footer duplicate)
  const footBack = await js(`(() => { const hb = document.getElementById('kback'); const r = hb.getBoundingClientRect(); const cs = getComputedStyle(hb); const hd = document.querySelector('.kview-head').getBoundingClientRect(); const cl = document.getElementById('kview-close').getBoundingClientRect(); const ti = document.getElementById('kview-title'); return { txt: hb.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), bg: cs.backgroundColor, top: Math.round(r.top - hd.top), left: Math.round(r.left - hd.left), inHead: r.top >= hd.top - 1 && r.bottom <= hd.bottom + 1, footBtns: document.querySelectorAll('.kbackfoot').length, footText: /Back to the wiki menu/.test(document.getElementById('kpage-combos').textContent.replace(hb.textContent, '')), overlap: Math.round(ti.getBoundingClientRect().right) > Math.round(cl.left) + 1, titleEllipsis: getComputedStyle(ti).textOverflow }; })()`);
  ok('the "Back" button sits in the header (top) — solid gold, first element of the head row, no footer duplicate, title truncates instead of overlapping',
    footBack.txt === 'Back' && footBack.w >= 30 && footBack.h >= 18 && footBack.bg !== 'rgba(0, 0, 0, 0)' && footBack.inHead && footBack.top <= 6 && footBack.left <= 4 && footBack.footBtns === 0 && !footBack.footText && !footBack.overlap && footBack.titleEllipsis === 'ellipsis', JSON.stringify(footBack));
  await js(`document.getElementById('kback').click()`);
  await sleep(150);
  ok('the header "Back" on Lightstone Effects returns to the wiki main menu', await js(`document.getElementById('kpage-wiki').classList.contains('on') && !document.getElementById('kback').classList.contains('on')`));
  // the Back button must NOT open the Black Desert wiki (it used to share the .klink hook with the "Wiki ↗" button)
  await js(`document.querySelector('#wtiles .wtile[data-subject="combos"]').click()`);
  await sleep(220);
  lastExternal = null;
  await js(`document.getElementById('kback').click()`);
  await sleep(200);
  const kbExt = await js(`({ cls: document.getElementById('kback').className, hub: document.getElementById('kpage-wiki').classList.contains('on'), cursor: getComputedStyle(document.getElementById('kback')).cursor })`);
  ok('clicking "Back" only returns to the hub — it does NOT open the Black Desert wiki in the browser',
    lastExternal === null && kbExt.hub && kbExt.cls === 'kpage-back' && !/klink/.test(kbExt.cls) && kbExt.cursor === 'pointer', JSON.stringify({ lastExternal, ...kbExt }));
  await js(`document.querySelector('#wtiles .wtile[data-subject="combos"]').click()`);
  await sleep(220);
  lastExternal = null;
  await js(`document.getElementById('kwiki246').click()`);
  await sleep(150);
  ok('the explicit "Wiki ↗" button still opens the official BDO wiki page (wikiNo=246)', typeof lastExternal === 'string' && /playblackdesert\.com\/en-us\/Wiki\?wikiNo=246/.test(lastExternal), String(lastExternal));
  await js(`document.querySelector('#wtiles .wtile[data-subject="combos"]').click()`);
  await sleep(220);
  ok('knowledge list stays readable (no horizontal overflow)', await js(`(() => { const k = document.getElementById('kview'); const b = document.getElementById('kcombos'); return b.scrollWidth <= b.clientWidth + 1 && k.scrollWidth <= k.clientWidth + 1; })()`));
  // click a combination → its lightstones page
  await js(`document.querySelector('#kcombos .krow[data-i="' + KB_COMBOS.findIndex(c => c.n === 'The Wild') + '"]').click()`);
  await sleep(150);
  const kd = await js(`({ detailOn: document.getElementById('kdetail').classList.contains('on'), combosOn: document.getElementById('kpage-combos').classList.contains('on'),
    title: document.getElementById('kview-title').textContent, head: document.querySelector('#kdetail .kd-head b').textContent,
    stones: [...document.querySelectorAll('#kdetail .kstone')].map(x => ({ q: x.querySelector('.kq').textContent, name: x.querySelector('b').textContent, eff: x.querySelector('em').textContent, amp: (x.querySelector('.kamp') || {}).textContent || '', key: x.dataset.key })),
    sub: document.querySelector('#kdetail .kd-sub').textContent })`);
  ok('a combination detail shows each stone\'s base effect and its ⚡ amplified lightstone effect (The Wild: 3× Predation base +3 / ⚡ +5, Iridescent has none)',
    kd.detailOn && !kd.combosOn && kd.head === 'The Wild' && kd.stones.length === 2 && kd.stones[0].q === '3×' && kd.stones[0].key === 'Fire: Predation'
    && kd.stones[0].eff === 'Extra AP Against Monsters +3' && kd.stones[0].amp === '⚡ Extra AP Against Monsters +5'
    && kd.stones[1].key === 'Iridescent' && /Wildcard — no stats/.test(kd.stones[1].eff) && kd.stones[1].amp === ''
    && /Iridescent in the 4th slot/.test(kd.sub), JSON.stringify(kd.stones));
  const ampAll = await js(`(() => { let withAmp = 0, plain = 0, bad = []; KB_COMBOS.forEach((c, i) => { showKDetail(i); document.querySelectorAll('#kdetail .kstone').forEach(row => { const k = row.dataset.key, has = !!row.querySelector('.kamp'); if (AMP_BY_KEY[k]) { if (!has) bad.push(c.n + ':' + k); withAmp++; } else { if (has) bad.push(c.n + ':' + k); plain++; } }); }); showKPage('combos'); return { withAmp, plain, bad: bad.slice(0, 6) }; })()`);
  ok('every set gets the ⚡ amplified effect on its Fire / Earth / Wind stones — only those stones (all 164 sets checked; Flora / Iridescent stay plain)', ampAll.withAmp > 150 && ampAll.plain > 100 && ampAll.bad.length === 0, JSON.stringify(ampAll));
  await js(`document.getElementById('kback').click()`);
  await sleep(150);
  ok('the detail page Back button returns to the wiki main menu (tile hub)', await js(`document.getElementById('kpage-wiki').classList.contains('on') && !document.getElementById('kdetail').classList.contains('on') && !document.getElementById('kpage-combos').classList.contains('on')`));
  await js(`document.querySelector('#wtiles .wtile[data-subject="combos"]').click()`);
  await sleep(220);
  await js(`document.querySelector('#kcombos .krow[data-i="0"]').click()`);
  await sleep(150);
  ok('the combination detail is clear and simple: name, effect, a short slot line and the stone rows only (no type tags, no footnote paragraph)', await js(`document.querySelectorAll('#kdetail .kty').length === 0 && document.querySelectorAll('#kdetail .kd-note').length === 0 && document.querySelectorAll('#kdetail .kstone').length >= 2 && document.querySelector('#kdetail .kd-head b').textContent.length > 0 && document.querySelector('#kdetail .kd-sub').textContent.length < 40`));
  const kdList = await js(`(() => { const b = document.getElementById('kdback-list'); if (!b) return { missing: true }; const r = b.getBoundingClientRect(); return { txt: b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), cursor: getComputedStyle(b).cursor }; })()`);
  ok('the combination detail has a "← ✨ Lightstone Effects" button back to the list (top of the page, clickable)', !kdList.missing && kdList.txt === '← ✨ Lightstone Effects' && kdList.w >= 90 && kdList.h >= 16 && kdList.cursor === 'pointer', JSON.stringify(kdList));
  await js(`document.getElementById('kdback-list').click()`);
  await sleep(150);
  ok('clicking it returns to the Lightstone Effects list (164 rows, detail closed, header Back still shown)', await js(`document.getElementById('kpage-combos').classList.contains('on') && !document.getElementById('kdetail').classList.contains('on') && document.querySelectorAll('#kcombos .krow').length === 164 && document.getElementById('kback').classList.contains('on')`));
  await js(`document.querySelector('#kcombos .krow[data-i="0"]').click()`);
  await sleep(150);
  const dback = await js(`({ txt: document.getElementById('kback').textContent, on: document.getElementById('kback').classList.contains('on'), title: document.getElementById('kback').title, detailOn: document.getElementById('kdetail').classList.contains('on'), dup: !!document.querySelector('.kdetail-top') })`);
  ok('every wiki page carries "Back" in the header (combination page too, no duplicate pill)', dback.on && dback.txt === 'Back' && /wiki main menu/i.test(dback.title) && dback.detailOn && !dback.dup, JSON.stringify(dback));
  await js(`document.getElementById('kback').click()`);
  await sleep(150);
  ok('header "Back" on the combination page lands on the wiki main menu and the button hides there', await js(`document.getElementById('kpage-wiki').classList.contains('on') && !document.getElementById('kback').classList.contains('on')`));
  await js(`document.querySelector('#wtiles .wtile[data-subject="combos"]').click()`);
  await sleep(220);
  await js(`document.querySelector('#kcombos .krow[data-i="' + KB_COMBOS.findIndex(c => c.n === "Crocodile's Tooth") + '"]').click()`);
  await sleep(150);
  const kd2 = await js(`({ stones: [...document.querySelectorAll('#kdetail .kstone')].map(x => x.dataset.key + '|' + x.querySelector('em').textContent + '|' + ((x.querySelector('.kamp') || {}).textContent || '')), sub: document.querySelector('#kdetail .kd-sub').textContent, qty: [...document.querySelectorAll('#kdetail .kq')].map(x => x.textContent) })`);
  ok('a 4-slot combo lists its 3 lightstones with qty (2× Predation + Ground + Strike) and says it needs all 4 matching stones',
    kd2.stones.length === 3 && kd2.qty.join(',') === '2×,1×,1×' && /all 4 slots match/.test(kd2.sub) && /^Fire: Ground\|Down Attack damage \+1%\|⚡ Down Attack damage \+1\.5%$/.test(kd2.stones[1]) && /^Fire: Strike\|Critical Hit Damage \+1%\|⚡ Critical Hit Damage \+1\.5%$/.test(kd2.stones[2]), JSON.stringify(kd2));
  await js(`document.getElementById('kback').click()`);
  await sleep(120);
  // ← combos → back to the tile hub, then the combos subject page again
  await js(`document.getElementById('kback').click()`);
  await sleep(150);
  ok('"Back" returns from a subject page to the tile hub', await js(`document.getElementById('kpage-wiki').classList.contains('on') && !document.getElementById('kpage-combos').classList.contains('on') && !document.getElementById('kdetail').classList.contains('on')`));
  await js(`document.querySelector('#wtiles .wtile[data-subject="combos"]').click()`);
  await sleep(220);
  await js(`document.getElementById('kwiki246').click()`);
  await sleep(80);
  ok('combination list links to the official wiki page (wikiNo=246)', /wikiNo=246$/.test(lastExternal || ''), lastExternal);
  // ⚔️ PvE Infinite combos — second wiki subject (data built from C:\Users\peter\sites)
  await js(`document.getElementById('kback').click()`);   // combos → hub
  await sleep(150);
  await js(`document.querySelector('#wtiles .wtile[data-subject="pve"]').click()`);
  await sleep(250);
  const pv1 = await js(`({ on: document.getElementById('kpage-pve').classList.contains('on'), title: document.getElementById('kview-title').textContent, cards: document.querySelectorAll('#pveList .pcard').length, first: (document.querySelector('#pveList .pcard') || {}).textContent || '', src: document.getElementById('pveSrc').textContent, classes: PVE.classes.length, steps: PVE.classes.reduce((n, c) => n + c.variants.reduce((m, v) => m + v.steps.length, 0), 0) })`);
  ok('⚔️ PvE Infinite combos page lists all 6 classes with %/s range and credit (data from build_pvecombos.py)',
    pv1.on && pv1.title === '⚔️ PvE Infinite combos' && pv1.cards === 6 && /Seraph · Sacra/.test(pv1.first) && /80,913–93,648/.test(pv1.first) && /Louisasa Lab/.test(pv1.first) && /sites/.test(pv1.src) && pv1.steps > 400,
    JSON.stringify({ cards: pv1.cards, classes: pv1.classes, steps: pv1.steps, src: pv1.src.slice(0, 60) }));
  await js(`document.querySelector('#pveList .pcard[data-i="0"]').click()`);
  await sleep(250);
  const pv2 = await js(`({ on: document.getElementById('kdetail').classList.contains('on'), head: document.querySelector('#kdetail .kd-head b').textContent, back: document.getElementById('kback').textContent, backOn: document.getElementById('kback').classList.contains('on'), vars: [...document.querySelectorAll('#kdetail .pvar')].map(v => v.querySelector('.pv-head b').textContent + ' | ' + (v.querySelector('.pv-dps') || {}).textContent), steps: document.querySelectorAll('#kdetail .pstep').length, firstStep: document.querySelector('#kdetail .pstep').textContent })`);
  ok('clicking Seraph · Sacra opens its rotations: Base Form + Sacra Form with %/s and key combo → skill steps; header Back reads "Back"',
    pv2.on && pv2.head === 'Seraph · Sacra' && pv2.back === 'Back' && pv2.backOn && pv2.vars.length === 2 && /Base Form \| 80,913 %\/s/.test(pv2.vars[0]) && /Sacra Form \| 93,648 %\/s/.test(pv2.vars[1]) && pv2.steps >= 15 && /W\+LMB/.test(pv2.firstStep) && /Impelling Thrust/.test(pv2.firstStep),
    JSON.stringify({ head: pv2.head, back: pv2.back, vars: pv2.vars, steps: pv2.steps }));
  const pvFoot = await js(`(() => { const hb = document.getElementById('kback'); const r = hb.getBoundingClientRect(); const hd = document.querySelector('.kview-head').getBoundingClientRect(); return { detailTxt: hb.textContent.trim(), detailOn: hb.classList.contains('on'), detailW: Math.round(r.width), detailH: Math.round(r.height), inHead: r.top >= hd.top - 1 && r.bottom <= hd.bottom + 1, foot: document.querySelectorAll('.kbackfoot').length, pveFoot: /Back to the wiki menu/.test(document.getElementById('kpage-pve').textContent.replace(hb.textContent, '')) }; })()`);
  ok('the header "Back" button is shown on the PvE rotation detail and class list too (no footer duplicate anywhere)',
    pvFoot.detailOn && pvFoot.detailTxt === 'Back' && pvFoot.detailW >= 30 && pvFoot.detailH >= 18 && pvFoot.inHead && pvFoot.foot === 0 && !pvFoot.pveFoot, JSON.stringify(pvFoot));
  const pvListBack = await js(`(() => { const b = document.getElementById('kdback-list'); return b ? { txt: b.textContent.trim(), w: Math.round(b.getBoundingClientRect().width) } : null; })()`);
  ok('the PvE rotation detail also has a button back to the PvE Infinite combos list', !!pvListBack && pvListBack.txt === '← ⚔️ PvE Infinite combos' && pvListBack.w >= 90, JSON.stringify(pvListBack));
  await js(`document.getElementById('kdback-list').click()`);
  await sleep(200);
  ok('clicking it returns to the PvE class list (6 cards, detail closed)', await js(`document.getElementById('kpage-pve').classList.contains('on') && !document.getElementById('kdetail').classList.contains('on') && document.querySelectorAll('#pveList .pcard').length === 6`));
  await js(`document.querySelector('#pveList .pcard[data-i="0"]').click()`);
  await sleep(250);
  await js(`document.getElementById('kback').click()`);
  await sleep(150);
  await js(`document.querySelector('#wtiles .wtile[data-subject="pve"]').click()`);
  await sleep(250);
  await js(`document.querySelector('#pveList .pcard[data-i="' + PVE.classes.findIndex(c => c.id === 'witch-succession') + '"]').click()`);
  await sleep(250);
  await js(`document.getElementById('kback').click()`);
  await sleep(150);
  ok('Back from a PvE rotation returns to the wiki main menu', await js(`document.getElementById('kpage-wiki').classList.contains('on') && !document.getElementById('kpage-pve').classList.contains('on') && !document.getElementById('kdetail').classList.contains('on')`));
  await js(`document.querySelector('#wtiles .wtile[data-subject="pve"]').click()`);
  await sleep(250);
  await js(`document.querySelector('#pveList .pcard[data-i="' + PVE.classes.findIndex(c => c.id === 'witch-succession') + '"]').click()`);
  await sleep(250);
  const pv3 = await js(`(() => { const v = document.querySelector('#kdetail .pvar'); const pm = v ? v.querySelector('.pmore') : null; if (pm) pm.click(); return { hasMore: !!pm, open: v ? v.classList.contains('open') : false, total: v ? v.querySelectorAll('.pstep').length : 0, extraShown: v ? [...v.querySelectorAll('.pstep.extra')].filter(x => getComputedStyle(x).display !== 'none').length : 0, label: pm ? pm.textContent : '' }; })()`);
  ok('a long rotation keeps 10 steps visible and folds the rest behind ＋ N more steps', pv3.hasMore && pv3.open && pv3.total > 10 && pv3.extraShown === pv3.total - 10 && /show fewer/.test(pv3.label), JSON.stringify(pv3));
  await js(`document.getElementById('kback').click()`);   // witch rotation → main menu
  await sleep(150);
  ok('Back from the witch rotation returns to the wiki main menu', await js(`document.getElementById('kpage-wiki').classList.contains('on') && !document.getElementById('kdetail').classList.contains('on')`));
  await js(`document.querySelector('#wtiles .wtile[data-subject="pve"]').click()`);
  await sleep(250);
  ok('the PvE class list also shows the Back button ("Back")', await js(`document.getElementById('kback').classList.contains('on') && document.getElementById('kback').textContent === 'Back' && document.getElementById('kpage-pve').classList.contains('on')`));
  await js(`document.getElementById('kback').click()`);
  await sleep(150);
  ok('back from the PvE class list returns to the wiki main menu', await js(`document.getElementById('kpage-wiki').classList.contains('on') && !document.getElementById('kback').classList.contains('on')`));
  await js(`document.getElementById('kview-close').click()`);
  await sleep(80);
  ok('wiki ✕ close button returns to the panel', !(await js(`document.getElementById('kview').classList.contains('on')`)));
  await js(`switchTab('recipes')`);

  // ◉ radial-menu toggle: bigger round button anchored in the TOP-LEFT corner of the panel header
  const wb = await js(`(() => { const b = document.getElementById('wheelbtn'); const r = b.getBoundingClientRect(); const h = document.querySelector('header').getBoundingClientRect(); const cs = getComputedStyle(b); return { w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2), hcx: Math.round(h.left + h.width / 2), headH: Math.round(h.height), glyph: b.textContent, radius: cs.borderRadius, font: cs.fontSize, title: b.title, first: document.querySelector('header').firstElementChild.id, overflow: document.querySelector('header').scrollWidth > document.querySelector('header').clientWidth + 1 }; })()`);
  ok('◉ radial-menu button is 34px round, anchored in the TOP-LEFT corner of the header (first element) and titled "Turn back to the radial menu" — it replaced the centred placement',
    wb.w >= 32 && wb.w === wb.h && wb.first === 'wheelbtn' && wb.cx <= 40 && wb.cy <= 40 && wb.cx < wb.hcx - 40 && wb.glyph === '◉' && /50%|17px/.test(wb.radius) && /radial menu/i.test(wb.title) && /Ctrl\+Shift\+O/.test(wb.title) && !wb.overflow, JSON.stringify(wb));

  // ── pin (always on top) ──
  ok('pin button exists and is on by default', await js(`(() => { const b = document.querySelector('header #pinbtn'); return !!b && b.classList.contains('on') && !b.classList.contains('off') && pinned === true; })()`));
  await js(`document.querySelector('#pinbtn').click()`);
  await sleep(120);
  const pinOff = await js(`({ off: document.querySelector('#pinbtn').classList.contains('off'), title: document.querySelector('#pinbtn').title, state: pinned })`);
  ok('clicking the pin unpins and tells the main process', lastPinned === false && pinOff.off && pinOff.state === false && /unpinned/i.test(pinOff.title), JSON.stringify(pinOff) + ' ipc=' + lastPinned);
  win.webContents.send('overlay:pinned', true);
  await sleep(120);
  ok('overlay:pinned from the main process updates the pin button', await js(`document.querySelector('#pinbtn').classList.contains('on') && pinned === true`));
  // the radial wheel is ALWAYS pinned on top, even when the panel pin pref is off
  await js(`applyModeUI('compact')`);
  const wp0 = await js(`(() => { const w = document.querySelector('#wheel .whl[data-act="pin"]'); return { on: w.classList.contains('on'), title: w.title, forced: wheelPinForced() }; })()`);
  ok('wheel mode: 📌 segment is always on and reads as always pinned', wp0.on && wp0.forced && /always pinned/i.test(wp0.title), JSON.stringify(wp0));
  await js(`applyPinnedUI(false)`);
  const wp1 = await js(`({ segOn: document.querySelector('#wheel .whl[data-act="pin"]').classList.contains('on'), pinned })`);
  ok('while compact the wheel segment stays on even with pinned=false (panel pref)', wp1.segOn === true && wp1.pinned === false, JSON.stringify(wp1));
  await js(`applyModeUI('panel')`);
  const wp2 = await js(`({ segOn: document.querySelector('#wheel .whl[data-act="pin"]').classList.contains('on'), btnOff: document.querySelector('#pinbtn').classList.contains('off'), pinned })`);
  ok('back in panel mode the 📌 segment follows the panel pref again (off)', wp2.segOn === false && wp2.btnOff === true && wp2.pinned === false, JSON.stringify(wp2));
  await js(`applyPinnedUI(true)`);
  ok('repinning the panel restores the 📌 segment in panel mode', await js(`document.querySelector('#wheel .whl[data-act="pin"]').classList.contains('on') && document.querySelector('#pinbtn').classList.contains('on')`));

  // ── ✎ manual material edits ──
  await js(`(() => { const q = document.getElementById('q'); q.value = 'Beer'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(300);
  const beerCard = await js(`(() => { const c = [...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer'); return c ? [...c.querySelectorAll('.mats .matrow')].map(r => r.dataset.name) : null; })()`);
  ok('Beer card lists its original materials', !!(beerCard && beerCard.includes('Corn')), JSON.stringify(beerCard));

  await js(`[...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer').querySelector('.editbtn').click()`);
  await sleep(150);
  const ed0 = await js(`(() => { const c = [...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer'); const m = c.querySelector('.medit'); return m ? { edit: c.classList.contains('editing'), rows: m.querySelectorAll('.med-row').length, matsHidden: getComputedStyle(c.querySelector('.mats')).display === 'none' } : null; })()`);
  ok('✎ opens the material editor with the recipe rows', !!(ed0 && ed0.edit && ed0.rows === beerCard.length && ed0.matsHidden), JSON.stringify(ed0));

  await js(`(() => {
    const c = [...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer');
    const rows = c.querySelectorAll('.med-row');
    rows[0].querySelector('.med-name').value = 'Barley';
    rows[0].querySelector('.med-qty').value = '9';
    c.querySelector('.med-add').click();
    const last = c.querySelector('.med-row:last-child');
    last.querySelector('.med-name').value = 'Pale Wheat Flour';
    last.querySelector('.med-qty').value = '2';
    c.querySelector('.med-save').click();
  })()`);
  await sleep(250);
  const ed1 = await js(`(() => {
    const c = [...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer');
    const stored = JSON.parse(localStorage.getItem('bdo.edits') || '{}');
    const rec = Object.values(stored)[0] || [];
    return { names: [...c.querySelectorAll('.mats .matrow')].map(r => r.dataset.name),
             qtys: [...c.querySelectorAll('.mats .matrow .qty')].map(q => q.textContent),
             edited: !!c.querySelector('.editedtag'), editorGone: !c.querySelector('.medit'),
             stored: rec, keys: Object.keys(stored) };
  })()`);
  ok('edited materials show on the card with the EDITED tag', ed1.names[0] === 'Barley' && ed1.qtys[0] === '9' && ed1.names.includes('Pale Wheat Flour') && !ed1.names.includes('Corn') && ed1.names.length === beerCard.length + 1 && ed1.edited && ed1.editorGone, JSON.stringify(ed1.names) + ' ' + JSON.stringify(ed1.qtys));
  ok('edits are saved in localStorage', ed1.keys.length === 1 && ed1.stored[0].n === 'Barley' && ed1.stored[0].q === 9 && ed1.stored.length === beerCard.length + 1, JSON.stringify(ed1.stored));

  await js(`(() => { const q = document.getElementById('q'); q.value = 'Barley'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(300);
  const foundByEdit = await js(`[...document.querySelectorAll('#list .card')].map(c => c.dataset.key)`);
  ok('material search finds the recipe by its edited material', foundByEdit.includes('beer'), JSON.stringify(foundByEdit.slice(0, 6)));

  await js(`(() => { const q = document.getElementById('q'); q.value = 'Beer'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(250);
  await js(`[...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer').querySelector('.trackbtn').click()`);
  await sleep(150);
  const trkEdited = await js(`(() => { const id = Object.keys(edits)[0]; const g = tracker.groups[id]; return g ? Object.values(g.mats).map(m => m.name + '×' + m.qty) : null; })()`);
  ok('tracking an edited recipe uses the edited materials', !!(trkEdited && trkEdited.includes('Barley×9') && trkEdited.some(x => x.startsWith('Pale Wheat Flour×')) && !trkEdited.some(x => x.startsWith('Corn×'))), JSON.stringify(trkEdited));

  // edits survive a reload
  win.webContents.reload();
  await new Promise(r => win.webContents.once('did-finish-load', r));
  for (let i = 0; i < 100; i++) { if (await js('typeof RECIPES !== "undefined" && RECIPES.length > 0')) break; await sleep(100); }
  await js(`(() => { const q = document.getElementById('q'); q.value = 'Beer'; q.dispatchEvent(new Event('input')); })()`);
  await sleep(300);
  const afterReload = await js(`(() => { const c = [...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer'); return { names: [...c.querySelectorAll('.mats .matrow')].map(r => r.dataset.name), edited: !!c.querySelector('.editedtag') }; })()`);
  ok('material edits persist across reload', afterReload.names[0] === 'Barley' && afterReload.edited, JSON.stringify(afterReload.names));

  // reset to the original BDOCodex materials
  await js(`[...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer').querySelector('.editbtn').click()`);
  await sleep(150);
  const hasReset = await js(`(() => { const c = [...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer'); return !!c.querySelector('.med-reset'); })()`);
  ok('editor offers "Reset to default" once edited', hasReset);
  await js(`(() => { const c = [...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer'); c.querySelector('.med-reset').click(); })()`);
  await sleep(200);
  const rst = await js(`(() => { const c = [...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer'); return { names: [...c.querySelectorAll('.mats .matrow')].map(r => r.dataset.name), edited: !!c.querySelector('.editedtag'), left: Object.keys(edits).length, stored: Object.keys(JSON.parse(localStorage.getItem('bdo.edits') || '{}')).length }; })()`);
  ok('reset restores the original materials', rst.names.includes('Corn') && !rst.names.includes('Barley') && !rst.edited && rst.left === 0 && rst.stored === 0, JSON.stringify(rst));

  // cancel leaves the recipe untouched
  await js(`[...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer').querySelector('.editbtn').click()`);
  await sleep(150);
  await js(`(() => { const c = [...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer'); c.querySelector('.med-row .med-name').value = 'Nonsense'; c.querySelector('.med-cancel').click(); })()`);
  await sleep(150);
  const cancelled = await js(`(() => { const c = [...document.querySelectorAll('#list .card')].find(x => x.dataset.key === 'beer'); return { open: !!c.querySelector('.medit'), names: [...c.querySelectorAll('.mats .matrow')].map(r => r.dataset.name), left: Object.keys(edits).length }; })()`);
  ok('cancel closes the editor without saving', !cancelled.open && !cancelled.names.includes('Nonsense') && cancelled.left === 0, JSON.stringify(cancelled.names));

  // ── ⬇ export / ⬆ import data ──
  await js(`wheelAction('settings')`);
  await sleep(240);
  ok('settings popover has export + import buttons', await js(`!!document.querySelector('#settings.on #expbtn') && !!document.querySelector('#settings.on #impbtn')`));

  importResult = { ok: true, path: 'C:\\tmp\\bdo-overlay-data.json', data: {
    app: 'bdo-crafting-overlay', v: 1,
    tracker: { v: 2, groups: { 'm1': { name: 'Melted Iron Shard', t: 'Heating', mats: { '4001': { name: 'Iron Ore', qty: 12, done: false, id: '4001' } } } } },
    favs: ['beer', 'steel'],
    edits: { 'x9': [{ n: 'Malt', q: 7 }] },
  } };
  await js(`document.querySelector('#impbtn').click()`);
  await sleep(350);
  const imp = await js(`({
    groups: Object.keys(tracker.groups), favs: [...favs], editKeys: Object.keys(edits),
    storedEdits: Object.keys(JSON.parse(localStorage.getItem('bdo.edits') || '{}')),
    storedFavs: JSON.parse(localStorage.getItem('bdo.favs') || '[]'),
    dom: document.querySelectorAll('#trk-list .trk-group').length,
    row: (document.querySelector('#trk-list .trk-row .trk-name') || {}).textContent || ''
  })`);
  ok('import replaces tracker, favourites and edits', imp.groups.length === 1 && imp.favs.includes('steel') && imp.editKeys.includes('x9') && imp.storedEdits.includes('x9') && imp.storedFavs.includes('steel') && imp.dom === 1 && /Iron Ore/.test(imp.row), JSON.stringify(imp));

  await js(`document.querySelector('#expbtn').click()`);
  await sleep(300);
  ok('export sends the full bundle to the main process', !!(exportedPayload && exportedPayload.app === 'bdo-crafting-overlay' && exportedPayload.tracker.groups.m1 && exportedPayload.favs.includes('steel') && exportedPayload.edits.x9 && exportedPayload.exportedAt), JSON.stringify(Object.keys(exportedPayload || {})));
  importResult = { ok: false, canceled: true };
  const badImport = await js(`(async () => { const r = await importData(); return Object.keys(tracker.groups).length; })()`);
  ok('cancelled / empty import leaves the data alone', badImport === 1, 'groups=' + badImport);

  // ── version number + ⟳ update button ──
  ok('footer shows the app version', (await js(`document.querySelector('footer #ver').textContent`)) === 'v2.1.0');
  ok('settings shows the version and an Update button', await js(`document.querySelector('#set-ver').textContent === 'v2.1.0' && !!document.querySelector('#updbtn')`));

  updateResult = { ok: true, updated: true, version: '9.9.9' };
  await js(`document.querySelector('#updbtn').click()`);
  await sleep(200);
  const upd1 = await js(`({ dis: document.querySelector('#updbtn').disabled, hint: document.querySelector('#upd-hint').textContent, toast: document.querySelector('#toast').textContent })`);
  ok('update button installs a newer version when update.json offers one', upd1.dis && /9\.9\.9/.test(upd1.hint) && /9\.9\.9/.test(upd1.toast) && reloadCount === 0, JSON.stringify(upd1));

  updateResult = { ok: true, refreshed: true, version: '2.1.0' };
  await js(`(() => { const b = document.querySelector('#updbtn'); b.disabled = false; b.textContent = '⟳ Update'; b.click(); })()`);
  await sleep(900);
  const upd2 = await js(`document.querySelector('#upd-hint').textContent`);
  ok('with no newer version it refreshes the recipes and reloads', reloadCount === 1 && /refresh/i.test(upd2), 'reloads=' + reloadCount + ' hint=' + upd2);

  updateResult = { ok: false, error: 'no-python', version: '2.1.0' };
  await js(`(() => { const b = document.querySelector('#updbtn'); b.disabled = false; b.textContent = '⟳ Update'; })()`);
  await js(`document.querySelector('#updbtn').click()`);
  await sleep(250);
  const upd3 = await js(`({ dis: document.querySelector('#updbtn').disabled, hint: document.querySelector('#upd-hint').textContent })`);
  ok('missing Python is reported and the button comes back', !upd3.dis && /Python/.test(upd3.hint), JSON.stringify(upd3));

  // ── Events sub-category ──
  await js(`(() => { const q = document.querySelector('#q'); q.value = ''; })()`);
  const evChip = await js(`!!document.querySelector('#chips .chip[data-cat="Events"]')`);
  await js(`(() => { const c = document.querySelector('#chips .chip[data-cat="Events"]'); [...document.querySelector('#chips').children].forEach(x => x.classList.toggle('active', x === c)); activeCat = 'Events'; runSearch(); })()`);
  await sleep(150);
  const evRes = await js(`({ n: filtered.length, cards: document.querySelectorAll('#list .card').length, nonEvent: filtered.filter(g => !g.recipes.every(r => isEventRecipe(r))).length })`);
  ok('Events chip exists and filters event craftables only', evChip && evRes.n > 0 && evRes.nonEvent === 0 && evRes.cards > 0, JSON.stringify(evRes));

  await js(`(() => { const c = document.querySelector('#chips .chip[data-cat="Alchemy"]'); [...document.querySelector('#chips').children].forEach(x => x.classList.toggle('active', x === c)); activeCat = 'Alchemy'; runSearch(); })()`);
  await sleep(150);
  const alRes = await js(`({ n: filtered.length, ev: filtered.filter(g => g.recipes.some(r => isEventRecipe(r))).length })`);
  ok('type categories exclude event recipes (they live in Events)', alRes.n > 0 && alRes.ev === 0, JSON.stringify(alRes));
  await js(`(() => { const c = document.querySelector('#chips .chip[data-cat="All"]'); [...document.querySelector('#chips').children].forEach(x => x.classList.toggle('active', x === c)); activeCat = 'All'; runSearch(); })()`);
  await sleep(100);

  // ── "Used in" reverse lookup ──
  await js(`(() => { const q = document.querySelector('#q'); q.value = 'Wheat Flour'; runSearch(); })()`);
  await sleep(250);
  const museProbe = await js(`(() => { const b = document.querySelector('#list .matrow .muse'); if (!b) return { none: true }; const n = b.dataset.n; b.click(); const row = b.closest('.matrow'); return { n, wrap: !!row.querySelector(':scope > .usewrap'), rows: row.querySelectorAll('.usewrap .usedrow').length, open: b.classList.contains('open') }; })()`);
  ok('material rows show how many recipes use the ingredient (⇢N) and expand the list', !museProbe.none && museProbe.wrap && museProbe.rows > 0 && museProbe.open, JSON.stringify(museProbe));

  const extIco = await js(`(() => { const a = document.querySelector('#list .matrow .extlink'); return a ? { ico: a.classList.contains('ico'), svg: !!a.querySelector('svg'), txt: a.textContent.trim(), href: a.getAttribute('href') } : { none: true }; })()`);
  ok('material rows use an icon chip (not a ↗ text link) for the BDOCodex link', !extIco.none && extIco.ico && extIco.svg && extIco.txt === '' && /bdocodex/.test(extIco.href || ''), JSON.stringify(extIco));

  const usedProbe = await js(`(() => { const b = document.querySelector('#list .usebtn'); if (!b) return { none: true }; const count = b.dataset.count; b.click(); return { count, svg: !!b.querySelector('svg'), badge: (b.querySelector('.n')||{}).textContent || '', open: b.classList.contains('open'), rows: document.querySelectorAll('#list .usedlist .usedrow').length }; })()`);
  ok('card shows a "used in" icon next to the item that opens the consuming recipes', !usedProbe.none && usedProbe.svg && usedProbe.open && usedProbe.rows > 0 && +usedProbe.count > 0 && usedProbe.badge === String(usedProbe.count), JSON.stringify(usedProbe));

  const usedClick = await js(`(() => { const row = document.querySelector('#list .usedlist .usedrow'); if (!row) return { none: true }; const name = row.querySelector('.uname').textContent; row.click(); return { name, q: document.querySelector('#q').value }; })()`);
  await sleep(250);
  const usedAfter = await js(`document.querySelectorAll('#list .card').length`);
  ok('clicking a used-in row searches that recipe', !usedClick.none && usedClick.q === usedClick.name && usedAfter > 0, JSON.stringify(usedClick));
  await js(`(() => { document.querySelector('#q').value = ''; })()`);

  // ── description icon ⓘ next to items ──
  const tipTest = await js(`(async () => {
    const r = RECIPES.find(x => (x.m || []).some(m => m.id));
    const q = document.querySelector('#q');
    q.value = r.n; runSearch();
    await new Promise(res => setTimeout(res, 120));
    const row = document.querySelector('#list .matrow[data-mid]');
    if (!row) return { noRow: true };
    const mid = row.dataset.mid;
    DESC[mid] = 'Test item description for icon.';
    runSearch();
    await new Promise(res => setTimeout(res, 120));
    const btn = document.querySelector('#list .matrow[data-mid="' + mid + '"] .descbtn');
    if (!btn) return { noBtn: true };
    const tip = document.querySelector('#tip');
    const hasSvg = !!btn.querySelector('svg');
    btn.click();
    const out = { svg: hasSvg, shown: tip.classList.contains('show'), text: tip.textContent.slice(0, 80), on: btn.classList.contains('on') };
    btn.click();
    out.hidden = !tip.classList.contains('show');
    delete DESC[mid];
    q.value = ''; runSearch();
    return out;
  })()`);
  ok('item description is an ⓘ icon next to the item (click opens it, click again hides)',
     tipTest.svg && tipTest.shown && /Test item description/.test(tipTest.text || '') && tipTest.on && tipTest.hidden, JSON.stringify(tipTest));

  const cardDescTest = await js(`(async () => {
    const r = RECIPES.find(x => x.o && x.o[0] && x.o[0].id && (x.m || []).length > 0);
    const q = document.querySelector('#q');
    const pid = r.o[0].id;
    DESC[pid] = 'Test product description.';
    q.value = r.n; runSearch();
    await new Promise(res => setTimeout(res, 120));
    const card = [...document.querySelectorAll('#list .card')].find(c => c.dataset.id === r.id);
    const b = card && card.querySelector('.namewrap .descbtn');
    const out = { card: !!card, svg: !!(b && b.querySelector('svg')) };
    if (b){
      b.click();
      const tip = document.querySelector('#tip');
      out.shown = tip.classList.contains('show');
      out.text = tip.textContent.slice(0, 60);
    }
    delete DESC[pid]; q.value = ''; runSearch();
    return out;
  })()`);
  ok('card title has the ⓘ description icon and opens the product description',
     cardDescTest.card && cardDescTest.svg && cardDescTest.shown && /Test product description/.test(cardDescTest.text || ''), JSON.stringify(cardDescTest));

  // ── editable keybinds in settings ──
  const kbInit = await js(`(() => { const rows = [...document.querySelectorAll('#keylist .keyrow')]; const b = rows[0] && rows[0].querySelector('.keybtn'); return { n: rows.length, first: b ? b.textContent : '' }; })()`);
  ok('settings popover lists the 7 editable keybinds', kbInit.n === 7 && /Ctrl\+Shift\+B/.test(kbInit.first), JSON.stringify(kbInit));

  const rec = await js(`(() => { const b = document.querySelector('#keylist .keybtn[data-act="lock"]'); b.click(); return { rec: b.classList.contains('rec'), txt: b.textContent }; })()`);
  await js(`(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, altKey: true, bubbles: true })); })()`);
  await sleep(200);
  const afterKey = await js(`(() => { const b = document.querySelector('#keylist .keybtn[data-act="lock"]'); return { txt: b.textContent, rec: b.classList.contains('rec') }; })()`);
  ok('click a keybind, press keys → new combo saved and shown', rec.rec && /press/.test(rec.txt) && /Ctrl\+Alt\+K/.test(afterKey.txt) && !afterKey.rec, JSON.stringify({ rec, afterKey }));

  const escTest = await js(`(() => { const b = document.querySelector('#keylist .keybtn[data-act="hide"]'); b.click(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return { rec: b.classList.contains('rec'), txt: b.textContent }; })()`);
  ok('Esc cancels key recording', !escTest.rec && /Ctrl\+Shift\+H/.test(escTest.txt), JSON.stringify(escTest));

  await js(`(() => { document.querySelector('#keyreset').click(); })()`);
  await sleep(200);
  const afterReset = await js(`(() => { const b = document.querySelector('#keylist .keybtn[data-act="lock"]'); return { txt: b.textContent, hint: (document.querySelector('#op-hint')||{}).textContent || '' }; })()`);
  ok('reset restores the default keybinds', /Ctrl\+Shift\+B/.test(afterReset.txt) && /Ctrl\+Shift\+↑/.test(afterReset.hint), JSON.stringify(afterReset));

  // ── radial wheel (compact mode) ──
  const whlInit = await js(`(() => { const w = document.querySelector('#wheel'); return { segs: w.querySelectorAll('.whl').length, hub: !!document.querySelector('#whl-hub'), mode: document.body.dataset.mode }; })()`);
  ok('radial wheel has 5 segments (Craft / Buffs / Wiki / Config / Pin) and a hub', whlInit.segs === 5 && whlInit.hub, JSON.stringify(whlInit));

  await js(`(() => { const h = document.querySelector('#whl-hub'); h.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, screenX: 500, screenY: 500 })); window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, screenX: 500, screenY: 500 })); })()`);
  ok('clicking the hub opens the ring', await js(`document.querySelector('#wheel').classList.contains('open')`));

  const whlAnim = await js(`(() => { const segs = [...document.querySelectorAll('#wheel .whl')]; const cs = segs.map(s => getComputedStyle(s)); const halo = getComputedStyle(document.querySelector('.whl-halo'), '::after'); return { names: cs.map(c => c.animationName).join(','), delays: cs.map(c => c.animationDelay).join(','), dur: cs[0].animationDuration, idx: segs.map(s => getComputedStyle(s).getPropertyValue('--i').trim()).join(','), haloAnim: halo.animationName, haloIter: halo.animationIterationCount, haloOp: halo.opacity }; })()`);
  ok('opening the ring plays a staggered spinning animation: segments orbit in (whlSpinIn, 0/45/90/135/180 ms) and the halo sweep ring keeps whirling',
    whlAnim.names === 'whlSpinIn,whlSpinIn,whlSpinIn,whlSpinIn,whlSpinIn' && whlAnim.delays === '0s,0.045s,0.09s,0.135s,0.18s' && whlAnim.idx === '0,1,2,3,4' && whlAnim.haloAnim === 'haloWhirl' && whlAnim.haloIter === 'infinite' && whlAnim.haloOp === '1', JSON.stringify(whlAnim));
  const rgbRing = await js(`(() => { const p = getComputedStyle(document.querySelector('.whl-halo'), '::before'); return { name: p.animationName, dur: p.animationDuration, iter: p.animationIterationCount, op: p.opacity, bg: p.backgroundImage.slice(0, 26), mask: (p.webkitMaskImage || p.maskImage || '').slice(0, 30) }; })()`);
  ok('a slow RGB ring circles the open wheel: rainbow conic band (rgbSpin 20s + rgbHue 26s, infinite) on the halo edge',
    rgbRing.name.replace(/\s+/g, '') === 'rgbSpin,rgbHue' && rgbRing.dur.replace(/\s+/g, '') === '20s,26s' && rgbRing.iter.replace(/\s+/g, '') === 'infinite,infinite' && parseFloat(rgbRing.op) > 0.9 && /conic-gradient/.test(rgbRing.bg) && /radial-gradient/.test(rgbRing.mask), JSON.stringify(rgbRing));

  await js(`applyModeUI('compact')`);
  ok('the RGB ring is hidden while the wheel is closed (opacity 0, no animation)', await js(`(() => { const w = document.getElementById('wheel'); const was = w.classList.contains('open'); w.classList.remove('open'); const p = getComputedStyle(document.querySelector('.whl-halo'), '::before'); const r = parseFloat(p.opacity) === 0 && p.animationName === 'none'; if (was) w.classList.add('open'); return r; })()`));
  ok('compact mode hides the panel (only the wheel shows)', await js(`getComputedStyle(document.querySelector('#app')).display === 'none' && getComputedStyle(document.querySelector('#wheel')).display !== 'none'`));

  const hubGeo = await js(`(() => { const r = document.querySelector('#whl-hub').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2), iw: innerWidth, ih: innerHeight }; })()`);
  ok('wheel hub icon is bigger (≥70px) and centred in the window', hubGeo.w >= 70 && hubGeo.w === hubGeo.h && Math.abs(hubGeo.cx - hubGeo.iw / 2) <= 2 && Math.abs(hubGeo.cy - hubGeo.ih / 2) <= 2, JSON.stringify(hubGeo));

  const whlActs = await js(`[...document.querySelectorAll('#wheel .whl')].map(b => b.dataset.act).join(',')`);
  ok('Wheel carries exactly Craft / Buffs / Wiki / Config / Pin (Grind slot removed)', whlActs === 'craft,buffs,knowledge,settings,pin', 'acts=' + whlActs);
  ok('⛏ Grind is hidden for now: no tab, no wheel slot', await js(`!document.querySelector('.tab[data-tab="grind"]') && !document.querySelector('#wheel .whl[data-act="grind"]') && !document.querySelector('#grind').classList.contains('on')`));

  // ── 💪 Buff checklist (new wheel segment): every buff, ticked what you keep up, sorted by cost ──
  await js(`(async () => { wheelAction('buffs'); await new Promise(r => setTimeout(r, 600)); return 1; })()`);
  await sleep(400);
  const bf1 = await js(`({ on: document.getElementById('bview').classList.contains('on'), n: BUFFS.length, rows: document.querySelectorAll('#blist .brow').length, title: document.getElementById('bview-title').textContent, kinds: [...document.querySelectorAll('#bkinds .bsortch')].map(b => b.dataset.kind) })`);
  ok('the wheel 💪 Buffs segment opens the buff checklist as its own page, no filter applied (kinds: All · Elixir · Draught · Perfume · Meal · Food · Misc)',
    bf1.on && bf1.n > 200 && bf1.rows === bf1.n && /Buffs/.test(bf1.title) && bf1.kinds.join(',') === 'All,Elixir,Draught,Perfume,Meal,Food,Misc', JSON.stringify(bf1).slice(0, 300));
  const bf2 = await js(`({ sample: BUFFS.find(x => x.n === "Beast's Draught"), exp: BUFFS.find(x => x.n === 'EXP Elixir'), priced: Object.keys(BMK).length, seg: (document.querySelector('#wheel .whl[data-act="buffs"] b') || {}).textContent, ico: (document.querySelector('#wheel .whl[data-act="buffs"] span') || {}).textContent })`);
  ok('buff data is real: effects + duration parsed from the item text (Beast\'s Draught 20 min → Extra AP Against Monsters +15 …, EXP Elixir 10 min → Combat EXP +10%) and the market stub priced 4 of them',
    bf2.sample && /Extra AP Against Monsters \+15/.test(bf2.sample.e) && bf2.sample.dur === '20 min' && bf2.exp && bf2.exp.e === 'Combat EXP +10%' && bf2.priced === 4 && bf2.seg === 'Buffs' && bf2.ico === '💪', JSON.stringify(bf2).slice(0, 320));
  const bf3 = await js(`(() => { const rows = [...document.querySelectorAll('#blist .brow')]; return { first4: rows.slice(0, 4).map(r => r.querySelector('.bname').textContent), costs: rows.slice(0, 6).map(r => BUFFS.find(x => x.id === r.dataset.id)).map(x => bPrice(x)), sortTxt: document.getElementById('bsortcost').textContent, sum: document.getElementById('bsum').textContent }; })()`);
  ok('the checklist is sorted by cost, cheapest first — Elixir of Amity 380K → Exquisite Cron Meal 1.15M → Beast\'s Draught 2.4M → Perfume of Courage 3.2M → then the unpriced buffs',
    bf3.first4.join('|') === "Elixir of Amity|Exquisite Cron Meal|Beast's Draught|Perfume of Courage" && bf3.costs[4] === 0 && bf3.costs[5] === 0 && /Cost ↑/.test(bf3.sortTxt) && /Central Market price/.test(bf3.sum), JSON.stringify(bf3).slice(0, 300));
  await js(`document.getElementById('bsortcost').click()`);
  await sleep(150);
  const bf4 = await js(`({ first: document.querySelector('#blist .brow .bname').textContent, sortTxt: document.getElementById('bsortcost').textContent, dir: BDIR })`);
  ok('clicking Cost flips it — most expensive first (Perfume of Courage 3.2M) and the button reads Cost ↓', bf4.dir === -1 && /Cost ↓/.test(bf4.sortTxt) && bf4.first === 'Perfume of Courage', JSON.stringify(bf4));
  await js(`document.getElementById('bsortcost').click()`);
  await sleep(150);
  await js(`document.querySelector('#blist .brow').click()`);
  await sleep(150);
  const bf5 = await js(`({ on: document.querySelector('#blist .brow').classList.contains('on'), chk: document.querySelector('#blist .brow .bchk').textContent, sum: document.getElementById('bsum').textContent, stored: JSON.parse(localStorage.getItem('bdo.buffs') || '{}') })`);
  ok('clicking a buff ticks it (✔), saves it in localStorage and the summary adds its cost — 1 checked · 380,000 silver',
    bf5.on && bf5.chk === '✔' && /1 checked · 380,000 silver/.test(bf5.sum) && bf5.stored['664'] === 1 && Object.keys(bf5.stored).length === 1, JSON.stringify(bf5).slice(0, 260));
  await js(`document.querySelector('#bkinds [data-kind="Draught"]').click()`);
  await sleep(150);
  const bf6 = await js(`({ n: document.querySelectorAll('#blist .brow').length, kinds: [...new Set([...document.querySelectorAll('#blist .bkind')].map(x => x.textContent))], set: BUFFS.filter(x => x.k === 'Draught').length, count: document.getElementById('bcount').textContent })`);
  ok('the kind chips filter the checklist (Draught → only draughts, the count matches)', bf6.kinds.join() === 'Draught' && bf6.n === bf6.set && bf6.n > 10 && bf6.count === bf6.n + ' buffs', JSON.stringify(bf6));
  await js(`(() => { const i = document.getElementById('bsearch'); i.value = 'harmony'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await sleep(150);
  const bf7 = await js(`({ n: document.querySelectorAll('#blist .brow').length, names: [...document.querySelectorAll('#blist .bname')].map(x => x.textContent).slice(0, 3) })`);
  ok('the buff search reads names + effects (Draught + "harmony" → the Harmony Draught rows)', bf7.n > 0 && bf7.n < bf6.n && /Harmony Draught/.test(bf7.names.join('|')), JSON.stringify(bf7));
  await js(`document.getElementById('bclear').click()`);
  await sleep(120);
  ok('✕ clears the buff search and the whole kind list is back', await js(`document.getElementById('bsearch').value === '' && BQ === '' && document.querySelectorAll('#blist .brow').length === BUFFS.filter(x => x.k === 'Draught').length`));
  await js(`document.querySelector('#bkinds [data-kind="All"]').click()`);
  await sleep(150);

  // ── 🧬 stack profile: buffs that stack together (one per game slot) ──
  const bsd = await js(`(() => { const g = (id) => (BUFFS.find(x => x.id === id) || {}).g; const st = (id) => (BUFFS.find(x => x.id === id) || {}).st || []; return { draught: g('792'), meal: g('9693'), perfume: g('734'), scroll: g('750298'), whale: g('1360'), monkeySt: st('792').find(x => x.s === 'Extra AP Against Monsters') }; })()`);
  ok('buffs.json carries a stack slot per buff (draughts + elixirs → elixir, meals/dishes → food, perfumes → perfume, EXP scrolls → scroll) and the parsed stats (Beast\'s Draught → Extra AP Against Monsters 15)',
    bsd.draught === 'elixir' && bsd.meal === 'food' && bsd.perfume === 'perfume' && bsd.scroll === 'scroll' && bsd.whale === 'whale' && bsd.monkeySt && bsd.monkeySt.v === 15, JSON.stringify(bsd));
  await js(`document.getElementById('bprof-clear').click()`);
  await sleep(150);
  ok('with nothing ticked the profile box stays hidden', await js(`!document.getElementById('bprof').classList.contains('on')`));
  await js(`(() => { BCHK = { '9693': 1, '792': 1, '734': 1 }; bSaveChk(); renderBuffs(); })()`);
  await sleep(180);
  const bsp1 = await js(`(() => { const p = document.getElementById('bprof'); return { on: p.classList.contains('on'), head: p.querySelector('.bphead').textContent, slots: [...p.querySelectorAll('.bslot')].map(r => r.querySelector('.sl').textContent.trim()), bad: p.querySelectorAll('.bslot.bad').length, keeps: p.querySelectorAll('.bkeep').length, total: p.querySelector('.tot').textContent }; })()`);
  ok('a meal + a draught + a perfume are 3 slots that all stack — 🧬 Stack profile reads 3 buffs · 3 slots · all stack ✔ with the total cost (3,200,000 + 2,400,000 + 1,150,000 = 6,750,000 in the stub)',
    bsp1.on && /3 buffs · 3 slots/.test(bsp1.head) && /all stack/.test(bsp1.head) && bsp1.bad === 0 && bsp1.keeps === 0 && bsp1.slots.join('|') === 'Food / Meal|Elixir / Draught|Perfume' && /6,750,000 silver/.test(bsp1.total), JSON.stringify(bsp1));
  await js(`(() => { BCHK['664'] = 1; bSaveChk(); renderBuffs(); })()`);   // 2nd elixir → same slot
  await sleep(180);
  const bsp2 = await js(`(() => { const p = document.getElementById('bprof'); const bad = p.querySelector('.bslot.bad'); return { bad: p.querySelectorAll('.bslot.bad').length, head: p.querySelector('.bphead').textContent, txt: bad ? bad.textContent.trim().slice(0, 150) : '', keeps: bad ? bad.querySelectorAll('.bkeep').length : 0, confRows: document.querySelectorAll('#blist .brow.conf').length }; })()`);
  ok('two elixirs / draughts in the same slot raise a conflict: ⚠ 1 conflict, the slot says only the last used applies and offers keep buttons (rows flagged .conf)',
    bsp2.bad === 1 && /1 conflict/.test(bsp2.head) && /only the last used applies/i.test(bsp2.txt) && bsp2.keeps === 2 && bsp2.confRows === 2, JSON.stringify(bsp2));
  await js(`(() => { const p = document.getElementById('bprof'); const b = [...p.querySelectorAll('.bslot.bad .bkeep')].find(x => x.dataset.keep === '792'); b.click(); })()`);
  await sleep(180);
  const bsp3 = await js(`(() => { const p = document.getElementById('bprof'); return { bad: p.querySelectorAll('.bslot.bad').length, elixirs: BUFFS.filter(x => x.g === 'elixir' && BCHK[x.id]).map(x => x.n), head: p.querySelector('.bphead').textContent }; })()`);
  ok('clicking keep on Beast\'s Draught drops the other elixir from the slot — back to 0 conflicts, 1 elixir left',
    bsp3.bad === 0 && bsp3.elixirs.length === 1 && bsp3.elixirs[0] === "Beast's Draught" && /all stack/.test(bsp3.head), JSON.stringify(bsp3));
  // 💾 save / load / delete a profile
  await js(`(() => { const i = document.getElementById('bprof-name'); i.value = 'Grind'; document.getElementById('bprof-save').click(); })()`);
  await sleep(180);
  const bsp4 = await js(`(() => ({ profs: JSON.parse(localStorage.getItem('bdo.bprofiles') || '[]'), chips: [...document.querySelectorAll('#bprofs .bprofchip')].map(c => c.textContent.replace(/\s+/g, ' ').trim()), nameCleared: document.getElementById('bprof-name').value === '' }))()`);
  ok('💾 Save profile stores the ticked set under its name (Grind, 3 buffs) and shows a profile chip', bsp4.profs.length === 1 && bsp4.profs[0].n === 'Grind' && bsp4.profs[0].ids.length === 3 && /Grind/.test(bsp4.chips[0]) && bsp4.nameCleared, JSON.stringify(bsp4));
  await js(`document.getElementById('bprof-clear').click()`);
  await sleep(150);
  await js(`document.querySelector('#bprofs .bprofchip').click()`);
  await sleep(180);
  const bsp5 = await js(`({ ticks: Object.keys(BCHK).length, ids: Object.keys(BCHK).sort(), bad: document.querySelectorAll('#bprof .bslot.bad').length, rows: document.querySelectorAll('#blist .brow.on').length })`);
  ok('clicking the profile chip reloads its 3 buffs into the checklist (and the profile still stacks ✔)', bsp5.ticks === 3 && bsp5.ids.join() === '734,792,9693' && bsp5.bad === 0 && bsp5.rows === 3, JSON.stringify(bsp5));
  await js(`document.querySelector('#bprofs .bx').click()`);
  await sleep(150);
  ok('the ✕ on a profile chip deletes the profile', await js(`JSON.parse(localStorage.getItem('bdo.bprofiles') || '[]').length === 0 && document.querySelectorAll('#bprofs .bprofchip').length === 0`));

  // ── sort by a stat: All AP, Extra AP Against Monsters, Combat EXP … ──
  const bst0 = await js(`(() => { const o = [...document.querySelectorAll('#bstatsort option')]; return { opts: o.length, first: o.slice(2, 6).map(x => x.value), pve: o.some(x => x.value === '__pve'), ap: o.some(x => x.value === 'All AP'), mons: o.some(x => x.value === 'Extra AP Against Monsters') }; })()`);
  ok('the sort picker lists ⚔ PvE score first, then the parsed stats (63 of them — top: Max HP, Movement Speed, Max Stamina, All AP)', bst0.opts > 40 && bst0.pve && bst0.first[0] === 'Max HP' && bst0.first[3] === 'All AP' && bst0.ap && bst0.mons, JSON.stringify(bst0));
  await js(`(() => { const s = document.getElementById('bstatsort'); s.value = 'All AP'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(220);
  const bst1 = await js(`(() => { const rows = [...document.querySelectorAll('#blist .brow')]; const vals = rows.map(r => bStatVal(BUFFS.find(x => x.id === r.dataset.id), 'All AP')); return { sort: BSORT, stat: BSTAT, dir: BDIR, first: vals[0], nonNull: vals.filter(v => v !== null).length, sorted: vals.filter(v => v !== null).every((v, i, a) => i === 0 || a[i-1] >= v), nullsTail: vals.slice(vals.filter(v => v !== null).length).every(v => v === null), badge: (rows[0].querySelector('.bstv') || {}).textContent, badges: document.querySelectorAll('#blist .bstv').length, rows: rows.length, on: document.getElementById('bstatsort').classList.contains('on') }; })()`);
  ok('picking All AP sorts the list by it, highest first (+20 …), rows without it sink to the bottom and every row shows its value in a badge',
    bst1.sort === 'stat' && bst1.stat === 'All AP' && bst1.dir === -1 && bst1.first > 0 && bst1.sorted && bst1.nullsTail && /^\+/.test(bst1.badge) && bst1.badges === bst1.rows && bst1.on, JSON.stringify(bst1).slice(0, 320));
  await js(`document.getElementById('bstatonly').click()`);
  await sleep(200);
  const bst2 = await js(`(() => { const rows = [...document.querySelectorAll('#blist .brow')]; return { only: BONLY, rows: rows.length, allHave: rows.every(r => r.querySelector('.bstv') && !r.querySelector('.bstv').classList.contains('no')), on: document.getElementById('bstatonly').classList.contains('on'), count: document.getElementById('bcount').textContent }; })()`);
  ok('only ⚡ hides the buffs without that stat — every remaining row has its All AP value', bst2.only && bst2.on && bst2.allHave && bst2.rows > 0 && bst2.rows < bst1.rows && /buff/.test(bst2.count), JSON.stringify(bst2));
  await js(`(() => { const s = document.getElementById('bstatsort'); s.value = 'Extra AP Against Monsters'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(200);
  const bst3 = await js(`(() => { const rows = [...document.querySelectorAll('#blist .brow')]; const vals = rows.map(r => bStatVal(BUFFS.find(x => x.id === r.dataset.id), 'Extra AP Against Monsters')); const nn = vals.filter(v => v !== null); return { stat: BSTAT, top: rows[0].querySelector('.bname').textContent, first: nn[0], sorted: nn.every((v, i, a) => i === 0 || a[i-1] >= v) && nn.length < vals.length, n: rows.length }; })()`);
  ok('changing the stat to Extra AP Against Monsters re-sorts by it (Frenzy Draught of Corruption +35 on top, value shown)', bst3.stat === 'Extra AP Against Monsters' && /Frenzy Draught of Corruption/.test(bst3.top) && bst3.first === 35 && bst3.sorted && bst3.n > 0, JSON.stringify(bst3));
  await js(`(() => { const s = document.getElementById('bstatsort'); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(200);
  const bst4 = await js(`({ sort: BSORT, stat: BSTAT, badges: document.querySelectorAll('#blist .bstv').length, only: getComputedStyle(document.getElementById('bstatonly')).display, costBtn: document.getElementById('bsortcost').classList.contains('on') })`);
  ok('clearing the stat picker goes back to the cost sort (no stat badges, only ⚡ hidden, Cost button lit)', bst4.sort === 'cost' && bst4.stat === '' && bst4.badges === 0 && bst4.only === 'none' && bst4.costBtn, JSON.stringify(bst4));

  // ── ⚔ PvE loadout: choose 1 buff per slot, best PvE score first ──
  const bpv0 = await js(`(() => ({ w: Object.keys(PVE_W).length, slots: PVE_SLOTS.length, scor: ['792', '9693', '734', '750572'].map(id => pveScore(BUFFS.find(x => x.id === id))), top: PVE_SLOTS.map(s => { const c = pveCands(s); return s + ':' + (c[0] ? c[0].n : '-'); }), sel: [...document.querySelectorAll('#bpve-grid .bpve-sel')].map(s => s.dataset.slot), foodOpts: document.querySelectorAll('#bpve-grid .bpve-sel[data-slot="food"] option').length }))()`);
  const bpvTop = bpv0.top.join(' | ');
  ok('the ⚔ PvE loadout puts one picker per slot (Food, Elixir/Draught, Perfume, EXP scroll, Mercenary, Extra) with the best PvE buff on top: Simple Cron Meal · Frenzy Draught of Corruption · …Perfume of Envy · Combat & Skill EXP 555% Scroll (180 min)',
    bpv0.w > 25 && bpv0.scor.every(x => x > 0) && /^food:Simple Cron Meal \| elixir:Frenzy Draught of Corruption \| perfume:.*Perfume of Envy \| scroll:Combat & Skill EXP 555% Scroll \(180 min\) \| whale:Sturdy Whale Tendon Potion \| mercenary:Mercenary's Experience \(60 min\) \| misc:Breath of All Creations$/.test(bpvTop) && bpv0.sel.join(',') === 'food,elixir,perfume,scroll,whale,mercenary,misc' && bpv0.foodOpts > 40, JSON.stringify(bpv0).slice(0, 420));
  await js(`document.getElementById('bpve-best').click()`);
  await sleep(250);
  const bpv1 = await js(`(() => { const st = bStack(); return { ticks: Object.keys(BCHK).length, perSlot: Object.keys(st).map(g => g + '=' + st[g].length).join(','), head: document.querySelector('#bprof .bphead').textContent, chosen: ['food', 'elixir', 'perfume', 'scroll'].map(g => (st[g] || [])[0].n), selOn: [...document.querySelectorAll('#bpve-grid .bpve-sel.on')].length }; })()`);
  ok('⚔ auto-pick best ticks exactly one buff per slot — 7 slots, all stack ✔ (one Food, one Elixir/Draught, one Perfume, one scroll, one whale potion …)',
    bpv1.ticks === 7 && bpv1.perSlot.split(',').every(x => /=1$/.test(x)) && /all stack/.test(bpv1.head) && /^Simple Cron Meal \| Frenzy Draught of Corruption \| .*Perfume of Envy \| Combat & Skill EXP 555% Scroll \(180 min\)$/.test(bpv1.chosen.join(' | ')) && bpv1.selOn === 7, JSON.stringify(bpv1).slice(0, 360));
  // switch the food slot to another meal through its picker — one buff per slot stands
  await js(`(() => { const s = document.querySelector('#bpve-grid .bpve-sel[data-slot="food"]'); s.value = '9693'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(220);
  const bpv2 = await js(`(() => { const st = bStack(); return { food: (st.food || []).map(x => x.n), foodN: (st.food || []).length, total: Object.keys(BCHK).length, sel: document.querySelector('#bpve-grid .bpve-sel[data-slot="food"]').value, slotTxt: document.querySelector('#bprof .bslot .sb').textContent }; })()`);
  ok('choosing another meal in the Food picker swaps only that slot (Exquisite Cron Meal) and never leaves two food buffs ticked',
    bpv2.food.join() === 'Exquisite Cron Meal' && bpv2.foodN === 1 && bpv2.total === 7 && bpv2.sel === '9693' && /Exquisite Cron Meal/.test(bpv2.slotTxt), JSON.stringify(bpv2));
  // ⚔ PvE score as a sort of the whole list
  await js(`(() => { const s = document.getElementById('bstatsort'); s.value = '__pve'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(250);
  const bpv3 = await js(`(() => { const rows = [...document.querySelectorAll('#blist .brow')]; const sc = rows.map(r => pveScore(BUFFS.find(x => x.id === r.dataset.id))); return { sort: BSORT, first: rows[0].querySelector('.bname').textContent, badge: rows[0].querySelector('.bstv').textContent, pveCls: rows[0].querySelector('.bstv').classList.contains('pve'), sorted: sc.every((v, i, a) => i === 0 || a[i-1] >= v), sel: document.getElementById('bstatsort').value, only: getComputedStyle(document.getElementById('bstatonly')).display }; })()`);
  ok('⚔ PvE score sorts the whole list by the same score (Frenzy Draught of Corruption 129.4 on top, gold ⚔ badge, only ⚡ hidden)', bpv3.sort === 'pve' && bpv3.first === 'Frenzy Draught of Corruption' && bpv3.badge === '⚔ 129.4' && bpv3.pveCls && bpv3.sorted && bpv3.sel === '__pve' && bpv3.only === 'none', JSON.stringify(bpv3));
  // ── ⚔ verify the PvE score: the maths are open, every point is traceable to a parsed stat ──
  const bv0 = await js(`(() => {
    const corr = BUFFS.find(x => x.id === '1051'), meal = BUFFS.find(x => x.id === '9692');
    const b1 = pveBreak(corr), b2 = pveBreak(meal);
    const sum = b => Math.round(b.rows.reduce((a, r) => a + r.pts, 0) * 100) / 100;
    let bad = 0, n = 0;
    for (const it of BUFFS){ const b = pveBreak(it); n++; if (Math.abs(sum(b) - b.score) > 0.051) bad++; }
    const data = BUFFS;
    const units = [...new Set(data.flatMap(x => (x.st || []).map(s => s.u)))].filter(Boolean).sort();
    return { csum: sum(b1), cscore: b1.score, crows: b1.rows.length, neg: b1.rows.find(r => r.pts < 0), cskip: b1.skip.length,
             mskip: b2.skip.map(x => x.s), bad, n, units, zero: data.filter(x => !x.st.length).length, nstats: new Set(data.flatMap(x => x.st.map(s => s.s))).size,
             whale: data.filter(x => x.g === 'whale').length };
  })()`);
  ok('⚔ the score is auditable: every row\'s points add back up to its score (all 230 buffs), negatives count (All Damage Reduction -15 ×0.5 = -7.5)',
    bv0.bad === 0 && bv0.n === 230 && bv0.csum === bv0.cscore && bv0.cscore === 129.4 && bv0.crows === 7 && !!bv0.neg && bv0.neg.s === 'All Damage Reduction' && bv0.neg.pts === -7.5 && bv0.cskip === 0, JSON.stringify(bv0).slice(0, 420));
  ok('stats parsing is clean: 71 stats, no junk units, every buff has at least one stat, Simple Cron Meal\'s non-PvE lines (Combat EXP, Knowledge Gain Chance) are listed as not counted',
    bv0.nstats === 71 && bv0.units.join(',') === '%,LT,sec' && bv0.zero === 0 && bv0.whale === 3 && bv0.mskip.includes('Knowledge Gain Chance') && bv0.mskip.includes('Combat EXP') === false && bv0.mskip.includes('Weight Limit') === false, JSON.stringify(bv0).slice(0, 300));
  const bv1 = await js(`(() => { const row = [...document.querySelectorAll('#blist .brow')].find(r => r.dataset.id === '9692'); const badge = row.querySelector('.bstv.pve'); const tip = badge.getAttribute('title'); badge.click(); return { tip }; })()`);
  await sleep(250);
  const bv2 = await js(`(() => { const w = document.getElementById('bpve-why'); const rows = [...w.querySelectorAll('.wrow')].map(x => [...x.querySelectorAll('.wn,.wp')].map(y => y.textContent).join(' ')); return { show: getComputedStyle(w).display, head: ((w.querySelector('.whead') || {}).textContent || ''), rows, skip: ((w.querySelector('.wskip') || {}).textContent || ''), x: !!w.querySelector('.wx') }; })()`);
  ok('clicking a ⚔ badge opens the maths panel for that buff (Simple Cron Meal — ⚔ 128.3): each stat +value × weight, its points, and what is not counted',
    /Extra AP Against Monsters \+30 ×3 = 90/.test(bv1.tip) && /Critical Hit \+2 ×4 = 8/.test(bv1.tip) && bv2.show === 'block' && /Simple Cron Meal — ⚔ 128\.3/.test(bv2.head) && bv2.rows.length === 10 && /Extra AP Against Monsters \+30 × 3 = 90/.test(bv2.rows[0]) && /Critical Hit \+2 × 4 = 8/.test(bv2.rows[1]) && /Combat EXP \+20% × 0.15 = 3/.test(bv2.rows[6]) && /not counted for PvE: Knowledge Gain Chance \+10%/.test(bv2.skip) && bv2.x, JSON.stringify(bv2).slice(0, 500));
  await js(`document.querySelector('#bpve-why .wx').click()`);
  await sleep(160);
  ok('✕ closes the maths panel', await js(`getComputedStyle(document.getElementById('bpve-why')).display`) === 'none');
  await js(`(() => { const s = document.getElementById('bstatsort'); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(180);
  await js(`document.querySelector('#bkinds [data-kind="All"]').click()`);
  await sleep(150);
  await js(`(() => { const r = [...document.querySelectorAll('#blist .brow')].find(x => x.querySelector('.bname').textContent === "Beast's Draught"); r.querySelector('.bcra').click(); })()`);
  await sleep(450);
  const bf8 = await js(`({ bview: document.getElementById('bview').classList.contains('on'), tab: activeTab, q: document.getElementById('q').value, hits: [...document.querySelectorAll('#list .card .name')].slice(0, 2).map(x => x.textContent) })`);
  ok('the 🔨 on a buff row closes the checklist and opens that buff\'s recipe in the crafting tab', !bf8.bview && bf8.tab === 'recipes' && bf8.q === "Beast's Draught" && bf8.hits.includes("Beast's Draught"), JSON.stringify(bf8));
  await js(`(async () => { wheelAction('buffs'); await new Promise(r => setTimeout(r, 400)); return 1; })()`);
  await sleep(250);
  const bf9on = await js(`document.getElementById('bview').classList.contains('on')`);
  await js(`document.getElementById('bview-close').click()`);
  await sleep(150);
  ok('✕ close leaves the buff checklist', bf9on && !(await js(`document.getElementById('bview').classList.contains('on')`)), 'wasOn=' + bf9on);
  await js(`(async () => { wheelAction('buffs'); await new Promise(r => setTimeout(r, 400)); return 1; })()`);
  await sleep(250);
  await js(`(() => { if (BSIDE){ BSIDE = false; bSaveSide(); renderSide(); } return 1; })()`);   // the side panel closes before the page does
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(150);
  ok('Esc closes the buff checklist too', await js(`!document.getElementById('bview').classList.contains('on') && escTimer === null`));
  const bexp = await js(`(() => { const b = exportBundle(); return { buffs: b.buffs, n: Object.keys(b.buffs || {}).length, ticks: Object.keys(BCHK).length }; })()`);
  ok('the buff ticks are part of the ⬇ Export data bundle', bexp.n > 0 && bexp.n === bexp.ticks, JSON.stringify(bexp));

  // ── 📋 tracked-buffs side panel + readable dropdowns + game stack notes for scrolls ──
  const bsn = await js(`(() => { const counts = BUFFS.filter(x => x.sn && x.sn.length).length; const sc = BUFFS.filter(x => x.g === 'scroll'); const s555 = BUFFS.find(x => x.id === '750572') || {}; const dr = BUFFS.find(x => x.id === '792') || {}; return { counts, scroll: sc.map(x => x.n), notes: sc.map(x => (x.sn || []).length), note: ((s555.sn || []).join(' | ')), dnote: ((dr.sn || []).join(' | ')).slice(0, 160) }; })()`);
  ok('buffs.json carries the game\'s own stack notes (sn, 58 buffs) — the 555% scroll says it does not stack with the 530% scrolls, a draught says elixir/draught effects do not stack',
    bsn.counts === 58 && bsn.scroll.length === 4 && bsn.notes.every(n => n > 0) && /555% Scrolls do not stack with Combat & Skill EXP 530% Scrolls/.test(bsn.note) && /do not stack with other elixir\/draught effects/.test(bsn.dnote), JSON.stringify(bsn).slice(0, 420));
  await js(`(async () => { wheelAction('buffs'); await new Promise(r => setTimeout(r, 400)); return 1; })()`);
  await sleep(350);
  const bsd0 = await js(`(() => { BSIDE = false; bSaveSide(); renderSide(); const s = document.getElementById('bside'); return { btn: !!document.getElementById('btrackbtn'), closed: !s.classList.contains('open'), n: document.getElementById('btrackn').textContent, ticks: Object.keys(BCHK).length, esc: document.querySelector('#bside-body .bside-empty') ? document.querySelector('#bside-body .bside-empty').textContent.slice(0, 30) : '' }; })()`);
  ok('the buff page has a 📋 tracked-buffs side panel button showing the tick count; the panel starts closed and off-screen',
    bsd0.btn && bsd0.closed && bsd0.n === String(bsd0.ticks) && bsd0.ticks > 0, JSON.stringify(bsd0));
  await js(`(() => { BCHK = {}; const by = n => (BUFFS.find(x => x.n === n) || {}).id; for (const nm of ['Simple Cron Meal', 'Frenzy Draught of Corruption', 'Perfume of Envy', 'Combat & Skill EXP 555% Scroll (180 min)', 'Combat & Skill EXP 530% Scroll (60 min)', "Mercenary's Experience (60 min)", 'Breath of All Creations']) { const id = by(nm); if (id) BCHK[id] = 1; } bSaveChk(); BSIDE = false; renderBuffs(); document.getElementById('btrackbtn').click(); })()`);
  await sleep(300);
  const bsd1 = await js(`(() => { const s = document.getElementById('bside'); const secs = [...s.querySelectorAll('.bside-sec')].map(x => x.textContent.trim()); return { open: s.classList.contains('open'), stored: localStorage.getItem('bdo.bside'), vis: getComputedStyle(s).visibility, head: document.getElementById('bside-n').textContent, secs, rows: s.querySelectorAll('.bside-row').length, warn: s.querySelectorAll('.bside-sec.warn').length, note: ((s.querySelector('.bside-note') || {}).textContent || '').slice(0, 150), foot: document.getElementById('bside-foot').textContent, profNote: ((document.querySelector('#bprof .bslot.bad .bnote') || {}).textContent || '').slice(0, 150), rect: Math.round(s.getBoundingClientRect().left) }; })()`);
  ok('📋 opens the side panel: 7 tracked buffs in 6 slots, the EXP scroll slot flagged ⚠ with the game\'s own note (※ … do not stack …), 1 conflict in the footer — and the profile shows the same note',
    bsd1.open && bsd1.stored === '1' && bsd1.vis === 'visible' && /7 buffs · 6 slots/.test(bsd1.head) && bsd1.rows === 7 && bsd1.warn === 1 && /EXP scroll — only the last used applies/.test(bsd1.secs.join('|')) && /do not stack/.test(bsd1.note) && /7 buffs · 6 slots · ⚠ 1 conflict/.test(bsd1.foot) && /do not stack/.test(bsd1.profNote), JSON.stringify(bsd1).slice(0, 520));
  await js(`(() => { const rows = [...document.querySelectorAll('#bside-body .bside-row')]; const r = rows.find(x => x.dataset.bside === '750298') || rows.find(x => /530%/.test(x.textContent)); if (!r) throw new Error('no 530 row — rows=' + rows.length + ' open=' + document.getElementById('bside').classList.contains('open') + ' :: ' + rows.map(x => x.dataset.bside + ':' + x.textContent.slice(0, 40)).join(' | ') + ' :: ticks=' + Object.keys(BCHK).join(',')); r.click(); })()`);
  await sleep(250);
  const bsd2 = await js(`(() => ({ ticks: Object.keys(BCHK).length, has530: BUFFS.some(x => x.n === 'Combat & Skill EXP 530% Scroll (60 min)' && BCHK[x.id]), rows: document.querySelectorAll('#bside-body .bside-row').length, warn: document.querySelectorAll('#bside-body .bside-sec.warn').length, foot: document.getElementById('bside-foot').textContent, n: document.getElementById('btrackn').textContent }))()`);
  ok('clicking a row in the side panel unticks that buff — the scroll conflict clears (6 buffs · 6 slots · all stack ✔)',
    bsd2.ticks === 6 && !bsd2.has530 && bsd2.rows === 6 && bsd2.warn === 0 && /all stack/.test(bsd2.foot) && bsd2.n === '6', JSON.stringify(bsd2));
  await js(`(() => { try { Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => { window.__bclip = t; return Promise.resolve(); } }, configurable: true }); } catch {} document.getElementById('bside-copy').click(); })()`);
  await sleep(250);
  const bsd3 = await js(`({ clip: window.__bclip || '', toast: document.getElementById('toast').textContent })`);
  ok('⧉ in the side panel copies the tracked buffs as a grouped list (slot headers + Name (duration))',
    /— Food \/ Meal —/.test(bsd3.clip) && /Simple Cron Meal \(120 min\)/.test(bsd3.clip) && /Frenzy Draught of Corruption \(20 min\)/.test(bsd3.clip) && /Copied 6 tracked buff/.test(bsd3.toast), JSON.stringify(bsd3).slice(0, 320));
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(200);
  const bsd4 = await js(`({ sideOpen: document.getElementById('bside').classList.contains('open'), viewOn: document.getElementById('bview').classList.contains('on'), stored: localStorage.getItem('bdo.bside') })`);
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(200);
  const bsd5 = await js(`({ viewOn: document.getElementById('bview').classList.contains('on'), esc: escTimer === null })`);
  ok('Esc closes the side panel first (the buff page stays), a second Esc closes the page',
    !bsd4.sideOpen && bsd4.viewOn && bsd4.stored === '0' && !bsd5.viewOn, JSON.stringify({ bsd4, bsd5 }));
  // readable dropdowns
  await js(`(async () => { wheelAction('buffs'); await new Promise(r => setTimeout(r, 400)); return 1; })()`);
  await sleep(300);
  const bdd = await js(`(() => { const sel = document.querySelector('#bpve-grid .bpve-sel'); const stat = document.getElementById('bstatsort'); const grid = document.getElementById('bpve-grid'); const cs = getComputedStyle(sel), gt = getComputedStyle(stat); const opt = sel.querySelector('option'); const oc = getComputedStyle(opt); return { selFont: cs.fontSize, selScheme: cs.colorScheme, statFont: gt.fontSize, statScheme: gt.colorScheme, statW: Math.round(stat.getBoundingClientRect().width), selW: Math.round(sel.getBoundingClientRect().width), cols: getComputedStyle(grid).gridTemplateColumns.split(' ').length, optBg: oc.backgroundColor, optColor: oc.color, optCount: sel.options.length, full: sel.options[sel.options.length - 1].textContent.length }; })()`);
  ok('the dropdowns are readable: single-column loadout pickers at 10.4 px (332 px wide, full name + ⚔ score option text), sort picker at 10.6 px / ≥140 px, both with color-scheme dark and explicit dark option colours',
    bdd.selFont === '10.4px' && bdd.selScheme === 'dark' && bdd.statFont === '10.6px' && bdd.statScheme === 'dark' && bdd.statW >= 140 && bdd.selW > 300 && bdd.cols === 1 && bdd.optBg !== 'rgba(0, 0, 0, 0)' && bdd.optColor !== 'rgb(0, 0, 0)', JSON.stringify(bdd));
  await js(`(() => { BSIDE = false; bSaveSide(); renderSide(); return 1; })()`);

  // ── 📈 price modal (90-day history + order book from arsha) + 🖼 icons + item tooltips ──
  await js(`(() => { BCHK = { '664': 1 }; bSaveChk(); renderBuffs(); return 1; })()`);
  await sleep(260);
  await js(`(() => { const r = document.querySelector('#blist .brow[data-id="664"]'); r.querySelector('.bchart').click(); return 1; })()`);
  await sleep(500);
  const pm1 = await js(`(() => { const m = document.getElementById('pmodal'); const sv = m.querySelector('#pm-chart svg'); const path = m.querySelector('.pmpath'); return { on: m.classList.contains('on'), name: document.getElementById('pm-name').textContent, sub: document.getElementById('pm-sub').textContent, stats: document.getElementById('pm-stats').textContent, svg: !!sv, pts: path ? Math.round(path.getAttribute('d').split('L').length) : 0, orders: [...m.querySelectorAll('.pm-ord')].map(x => x.querySelector('.pr').textContent + '/' + x.querySelector('.n').textContent), bars: m.querySelectorAll('.pm-ord .bar i').length, note: document.getElementById('pm-note').textContent.slice(0, 120), ico: m.querySelector('#pm-ico').classList.contains('on') }; })()`);
  ok('📈 on a buff row opens the price modal: 90-day SVG price line (90 points), order book levels (158,000 → 8,626 sellers · 136,000 → 992 buyers), last price + stock from the market, the item description, and the icon',
    pm1.on && /Elixir of Amity/.test(pm1.name) && /90-day history/.test(pm1.sub) && /3 order levels/.test(pm1.sub) && pm1.svg && pm1.pts === 90 && pm1.orders.length === 3 && pm1.orders[0] === '158,000/8,626 sellers' && pm1.orders[2] === '136,000/992 buyers' && pm1.bars === 3 && /Last/.test(pm1.stats) && /380,000/.test(pm1.stats) && /An elixir with a practical function/.test(pm1.note) && pm1.ico, JSON.stringify(pm1).slice(0, 520));
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(160);
  const pm2 = await js(`({ modal: document.getElementById('pmodal').classList.contains('on'), view: document.getElementById('bview').classList.contains('on') })`);
  ok('Esc closes the price modal first — the buff page stays', !pm2.modal && pm2.view, JSON.stringify(pm2));
  // icons load for the visible rows
  await sleep(500);
  const bi0 = await js(`({ icons: document.querySelectorAll('#blist img.iico.bico').length, loaded: document.querySelectorAll('#blist img.iico.bico.on').length, src: (document.querySelector('#blist img.iico.bico.on') || {}).src || '' })`);
  ok('buff rows get their 🖼 item icon (fetched in batches through the main-process cache, 18 px, data URL)',
    bi0.icons > 50 && bi0.loaded > 0 && /^data:image\//.test(bi0.src), JSON.stringify(bi0).slice(0, 240));
  // hover an icon → item text card
  await js(`(() => { const im = document.querySelector('#blist img.iico.bico[data-ico="664"]'); const r = im.getBoundingClientRect(); im.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: Math.round(r.left) + 4, clientY: Math.round(r.top) + 4 })); return 1; })()`);
  await sleep(350);
  const bi1 = await js(`(() => { const t = document.getElementById('tip'); return { show: t.classList.contains('show'), for: t.dataset.for, txt: t.textContent.replace(/[ \t]+/g, ' ').slice(0, 200) }; })()`);
  ok('hovering an item icon shows the item tooltip card (name · category · weight · description · base price) from the API — Elixir of Amity',
    bi1.show && bi1.for === 'i664' && /Elixir of Amity/.test(bi1.txt) && /Consumable/.test(bi1.txt) && /0.20 wt/.test(bi1.txt) && /An elixir with a practical function/.test(bi1.txt) && /1,744/.test(bi1.txt), JSON.stringify(bi1));
  await js(`(() => { const im = document.querySelector('#blist img.iico.bico[data-ico="664"]'); im.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })); return 1; })()`);
  await sleep(120);
  ok('moving the mouse off the icon hides the tooltip again', await js(`!document.getElementById('tip').classList.contains('show')`));
  await js(`(() => { BCHK = {}; bSaveChk(); renderBuffs(); closeBuffs(); return 1; })()`);
  // card 📈 + card/material icons on the recipes tab
  await js(`(() => { switchTab('recipes'); setChip('All'); el.q.value = 'Elixir of Amity'; runSearch(); return 1; })()`);
  await sleep(400);
  const pm3 = await js(`(() => { const c = document.querySelector('#list .card'); return { cardIco: !!c.querySelector('img.iico.cardico'), matIcos: c.querySelectorAll('.matrow img.iico.mico').length, btn: !!c.querySelector('.cardchart'), pid: (c.querySelector('.cardchart') || {}).dataset ? c.querySelector('.cardchart').dataset.chart : '' }; })()`);
  ok('recipe cards carry the item icon, a 🖼 icon on every material row and a 📈 chart button',
    pm3.cardIco && pm3.matIcos >= 4 && pm3.btn && pm3.pid === '664', JSON.stringify(pm3));
  await js(`document.querySelector('#list .card .cardchart').click()`);
  await sleep(450);
  const pm4 = await js(`(() => { const m = document.getElementById('pmodal'); return { on: m.classList.contains('on'), name: document.getElementById('pm-name').textContent, pts: m.querySelector('.pmpath') ? Math.round(m.querySelector('.pmpath').getAttribute('d').split('L').length) : 0, stats: document.getElementById('pm-stats').textContent.slice(0, 80), cardIcoOn: document.querySelector('#list .card img.iico.cardico').classList.contains('on') }; })()`);
  ok('the 📈 button on a recipe card opens the same modal for the product (Elixir of Amity, 90 points) and the card icon is loaded',
    pm4.on && pm4.name === 'Elixir of Amity' && pm4.pts === 90 && /Last/.test(pm4.stats) && pm4.cardIcoOn, JSON.stringify(pm4));
  await js(`document.getElementById('pm-close').click()`);
  await sleep(160);
  ok('✕ closes the price modal', await js(`!document.getElementById('pmodal').classList.contains('on')`));
  await js(`(() => { el.q.value = ''; runSearch(); return 1; })()`);

  await js(`applyModeUI('compact'); document.querySelector('#wheel .whl[data-act="craft"]').click()`);
  await sleep(300);
  ok('Craft segment opens the panel on the recipes tab', await js(`document.querySelector('#list').style.display === 'block' && document.querySelector('#grind').classList.contains('on') === false && document.body.dataset.mode === 'panel'`));
  await js(`switchTab('recipes')`);

  const pin0 = await js(`pinned`);
  await js(`applyModeUI('compact'); document.querySelector('#wheel .whl[data-act="pin"]').click()`);
  ok('Pin segment flips pinned state', (await js(`pinned`)) === !pin0 && lastPinned === !pin0, 'was=' + pin0);
  await js(`applyModeUI('panel')`);

  ok('Wheel no longer has track / favs / hide segments', await js(`!document.querySelector('#wheel .whl[data-act="tracker"]') && !document.querySelector('#wheel .whl[data-act="favs"]') && !document.querySelector('#wheel .whl[data-act="hide"]')`));

  lastMode = null;
  await js(`applyModeUI('panel'); document.querySelector('#wheelbtn').click()`);
  ok('header ◉ button collapses to the radial wheel', (await js(`document.body.dataset.mode`)) === 'compact' && lastMode === 'compact', 'mode=' + lastMode);
  await js(`applyModeUI('panel')`);

  const wbGeo = await js(`(() => { const b = document.getElementById('wheelbtn'); const r = b.getBoundingClientRect(); const hd = document.querySelector('header').getBoundingClientRect(); return { first: document.querySelector('header').firstElementChild.id, left: Math.round(r.left), top: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.left + r.width / 2), cy: Math.round(r.top + r.height / 2), headCx: Math.round(hd.left + hd.width / 2), title: b.title, headOverflow: document.querySelector('header').scrollWidth > document.querySelector('header').clientWidth + 1 }; })()`);
  ok('the ◉ radial-menu icon sits in the TOP-LEFT corner of the header (first element, round 34 px) and its tooltip says it turns back to the radial menu (Ctrl+Shift+O)',
    wbGeo.first === 'wheelbtn' && wbGeo.left <= 10 && wbGeo.top <= 12 && wbGeo.w === 34 && wbGeo.h === 34 && wbGeo.cx < 40 && wbGeo.cx < wbGeo.headCx - 40 && /radial menu/i.test(wbGeo.title) && /Ctrl\+Shift\+O/.test(wbGeo.title) && !wbGeo.headOverflow, JSON.stringify(wbGeo));

  // ── 🎨 themes / skins ──────────────────────────────────────
  const skReg = await js(`({ ids: SKINS.map(s => s.id).join(','), n: document.querySelectorAll('#skinpick .skinbtn').length })`);
  ok('three skins registered (dark / light / sweetina) and listed in ⚙ → Theme', skReg.ids === 'dark,light,sweetina' && skReg.n === 3, JSON.stringify(skReg));
  const skinVars = () => js(`(() => { const cs = getComputedStyle(document.documentElement); return { accent: cs.getPropertyValue('--accent').trim(), bg: cs.getPropertyValue('--bg-rgb').trim(), txt: cs.getPropertyValue('--txt').trim(), attr: document.documentElement.dataset.skin || '' }; })()`);
  await js(`applySkin('dark')`);
  const skD = await skinVars();
  ok('Dark Gold: gold accent #e8b02e on navy', skD.accent === '#e8b02e' && skD.bg === '12,16,25' && skD.txt === '#e9e4d6', JSON.stringify(skD));
  await js(`applySkin('light')`);
  const skL = await skinVars();
  const skLs = await js(`({ on: (document.querySelector('#skinpick .skinbtn.on') || {}).dataset ? document.querySelector('#skinpick .skinbtn.on').dataset.skin : '', stored: localStorage.getItem('bdo.skin'), appBg: getComputedStyle(document.getElementById('app')).backgroundImage })`);
  ok('Light Paper: dark-gold ink on warm paper, picker highlights it and it persists', skL.accent === '#a86a00' && skL.bg === '247,243,234' && skL.txt === '#1f2430' && skLs.on === 'light' && skLs.stored === 'light' && skLs.appBg.includes('253, 251, 246'), JSON.stringify({ skL, skLs: { on: skLs.on, stored: skLs.stored, bg: skLs.appBg.slice(0, 60) } }));
  await js(`applySkin('sweetina')`);
  const skS = await skinVars();
  ok('Sweetina Twitch: dark pink #ff4fa3 on deep plum', skS.accent === '#ff4fa3' && skS.bg === '26,10,30' && skS.txt === '#fbe9f5', JSON.stringify(skS));
  ok('Sweetina skin brands the window twitch.tv/sweetiina (title + header)',
    (await js(`document.title`)) === 'twitch.tv/sweetiina' && (await js(`document.querySelector('header h1').textContent`)).startsWith('TWITCH.TV/SWEETIINA'));
  const skGlow = await js(`(() => { const cs = getComputedStyle(document.getElementById('app')); const h1 = getComputedStyle(document.querySelector('header h1')); const hd = getComputedStyle(document.querySelector('header'), '::after'); const hub = getComputedStyle(document.getElementById('whl-hub')); const halo = getComputedStyle(document.querySelector('.whl-halo')); const pink = 'rgba(255, 79, 163'; return { appAnim: cs.animationName, appDur: cs.animationDuration, insetGlow: cs.boxShadow.includes('inset') && cs.boxShadow.includes(pink), h1Shadow: h1.textShadow, sweep: hd.animationName, sweepBg: hd.backgroundImage.includes('255, 150, 205') || hd.backgroundImage.includes('255, 225, 242'), hubGlow: hub.boxShadow.includes(pink), haloGlow: halo.boxShadow.includes(pink) }; })()`);
  ok('Sweetiina skin has the light glow: pulsing pink inner light on the panel, neon title, light glint sweeping the header, glowing wheel halo/hub',
    skGlow.appAnim === 'sweetGlow' && skGlow.insetGlow && skGlow.h1Shadow.includes('rgba(255, 79, 163') && skGlow.sweep === 'sweetSweep' && skGlow.sweepBg && skGlow.hubGlow && skGlow.haloGlow, JSON.stringify(skGlow));
  const skHead = await js(`(() => { const h1 = document.querySelector('header h1'); const sm = document.querySelector('header h1 small'); return { size: parseFloat(getComputedStyle(h1).fontSize), small: getComputedStyle(sm).display, txt: h1.textContent.trim(), overflow: h1.scrollWidth > h1.clientWidth + 1 }; })()`);
  ok('Sweetiina skin: the "7,978 recipes · BDOCodex" sub-line is hidden and the skin name is bigger (14 px)',
    skHead.small === 'none' && skHead.size >= 13.5 && /TWITCH\.TV\/SWEETIINA/.test(skHead.txt), JSON.stringify(skHead));
  const skWheelGlow = await js(`(() => { applyModeUI('compact'); const segs = (el) => { const s = getComputedStyle(el).boxShadow; const out = []; let cur = '', d = 0; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && d === 0) { out.push(cur); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur); return out; }; const leak = (el) => segs(el).filter(p => p.includes('255, 79, 163') && !p.includes('inset')).length; const halo = document.querySelector('.whl-halo'); const hub = document.getElementById('whl-hub'); const whls = [...document.querySelectorAll('#wheel .whl')]; const r = halo.getBoundingClientRect(); const res = { haloLeak: leak(halo), hubLeak: leak(hub), whlLeak: whls.map(leak).reduce((a, b) => a + b, 0), haloW: Math.round(r.width), win: innerWidth, haloBg: getComputedStyle(halo).backgroundImage.includes('255, 79, 163'), hubInset: getComputedStyle(hub).boxShadow.includes('inset') }; applyModeUI('panel'); return res; })()`);
  ok('on the Sweetiina radial menu the pink glow stays INSIDE the wheel — no outer pink box-shadow to get clipped into a square behind it',
    skWheelGlow.haloLeak === 0 && skWheelGlow.hubLeak === 0 && skWheelGlow.whlLeak === 0 && skWheelGlow.haloBg && skWheelGlow.hubInset, JSON.stringify(skWheelGlow));
  await js(`applySkin('dark')`);
  const skNoGlow = await js(`(() => { const cs = getComputedStyle(document.getElementById('app')); const h1 = getComputedStyle(document.querySelector('header h1')); return { appAnim: cs.animationName, h1: h1.textShadow, sweep: getComputedStyle(document.querySelector('header'), '::after').animationName }; })()`);
  ok('the glow belongs to the Sweetiina skin only — dark skin has no glow animation or pink shadow',
    skNoGlow.appAnim === 'none' && !String(skNoGlow.h1).includes('255, 79, 163') && skNoGlow.sweep !== 'sweetSweep', JSON.stringify(skNoGlow));
  const dkHead = await js(`(() => { const h1 = document.querySelector('header h1'); return { size: parseFloat(getComputedStyle(h1).fontSize), small: getComputedStyle(document.querySelector('header h1 small')).display }; })()`);
  ok('other skins keep the "N recipes · BDO Codex" sub-line and the normal 10.4 px title', dkHead.small !== 'none' && dkHead.size < 11.5, JSON.stringify(dkHead));
  ok('other skins keep the original name BDO Self Compagnon (title + header)',
    (await js(`document.title`)) === 'BDO Self Compagnon' && (await js(`document.querySelector('header h1').textContent`)).startsWith('BDO SELF COMPAGNON'));
  await js(`document.querySelector('#skinpick .skinbtn[data-skin="light"]').click()`);
  await sleep(120);
  ok('clicking a skin button in ⚙ Theme applies it', (await skinVars()).accent === '#a86a00' && /Light Paper/.test(await js(`document.getElementById('toast').textContent`)));
  await js(`applySkin('dark')`);
  await sleep(80);

  // ── 🔌 Twitch: settings section, Link Twitch (web login), overlay commands ──
  const twUi = await js(`({ link: !!document.querySelector('#tw-link'), cid: !!document.querySelector('#tw-cid'), chan: !!document.querySelector('#tw-chan'),
    cmds: (document.querySelector('.tw-cmds') || {}).textContent || '', state: document.getElementById('tw-state').textContent, btn: document.getElementById('tw-link').textContent,
    hint: document.getElementById('tw-hint').textContent })`);
  ok('⚙ has a 🔌 Twitch section with Client ID box, Link button, channel box and command list',
    twUi.link && twUi.cid && twUi.chan && /!price/.test(twUi.cmds) && /!recipe/.test(twUi.cmds) && /!loot/.test(twUi.cmds) && /!mod theme/.test(twUi.cmds) && /localhost:17563\/twitch/.test(twUi.hint),
    JSON.stringify({ link: twUi.link, cid: twUi.cid, chan: twUi.chan, cmds: twUi.cmds.slice(0, 60) }));
  ok('Twitch starts unlinked: ⚪ not linked + 🔗 Link Twitch button', /not linked/.test(twUi.state) && /Link Twitch/.test(twUi.btn), twUi.state + ' | ' + twUi.btn);
  const cidMask = await js(`(() => { const c = document.getElementById('tw-cid'); const b = document.getElementById('tw-cidshow'); c.value = 'abc123clientid0001'; const t0 = c.type; b.click(); const s1 = { t: c.type, l: b.textContent, on: b.classList.contains('on'), press: b.getAttribute('aria-pressed') }; b.click(); const s2 = { t: c.type, l: b.textContent, on: b.classList.contains('on'), press: b.getAttribute('aria-pressed') }; const v = c.value; c.value = ''; return { t0, s1, s2, v, btn: !!b, inWrap: !!b.closest('.tw-cidwrap') }; })()`);
  ok('Twitch Client ID is masked by default; a Show button reveals it and flips to Hide',
    cidMask.t0 === 'password' && cidMask.btn && cidMask.inWrap && cidMask.s1.t === 'text' && cidMask.s1.l === 'Hide' && cidMask.s1.on && cidMask.s1.press === 'true' && cidMask.s2.t === 'password' && cidMask.s2.l === 'Show' && !cidMask.s2.on && cidMask.s2.press === 'false' && cidMask.v === 'abc123clientid0001', JSON.stringify(cidMask));
  await js(`document.getElementById('tw-cid').value = ''; document.getElementById('tw-link').click()`);
  await sleep(120);
  ok('Link with no Client ID → asks for the Client ID instead of calling Twitch',
    /Client ID/.test(await js(`document.getElementById('toast').textContent`)) && twConnectArg === null, 'arg=' + JSON.stringify(twConnectArg));
  await js(`document.getElementById('tw-cid').value = 'abc123clientid0001'; document.getElementById('tw-link').click()`);
  await sleep(200);
  ok('Link Twitch uses the web-login flow (login window opened, pending state shown)',
    twConnectArg === 'abc123clientid0001' && (await js(`document.getElementById('toast').textContent`)).includes('login window opened'));
  await js(`renderTwitch({ state: 'pending', login: '', channel: '', clientId: 'abc123clientid0001', url: 'https://id.twitch.tv/oauth2/authorize?x=1' })`);
  ok('pending login shows ⏳ status and flips the button to ⛓ Unlink',
    /log in in the Twitch window/.test(await js(`document.getElementById('tw-state').textContent`)) && (await js(`document.getElementById('tw-link').textContent`)).includes('Unlink'));
  await js(`renderTwitch({ state: 'connected', login: 'sweetina', channel: 'sweetina', clientId: 'abc123clientid0001' })`);
  ok('connected shows 🟢 login · #channel', (await js(`document.getElementById('tw-state').textContent`)) === '🟢 sweetina · #sweetina');
  await js(`document.getElementById('tw-link').click()`);
  await sleep(150);
  ok('clicking ⛓ Unlink disconnects Twitch', twDiscCount === 1 && /not linked/.test(await js(`document.getElementById('tw-state').textContent`)));
  await js(`(() => { const c = document.getElementById('tw-chan'); c.value = 'StreamerCH'; c.dispatchEvent(new Event('change')); })()`);
  await sleep(150);
  ok('typing a channel in ⚙ Twitch sends it to the main process', twLastChannel === 'StreamerCH', 'ch=' + twLastChannel);
  // mod-only !mod commands arrive from the main process as overlay:cmd
  win.webContents.send('overlay:cmd', { type: 'theme', value: 'light' });
  await sleep(150);
  ok('!mod theme light applies the Light Paper skin', (await skinVars()).accent === '#a86a00');
  win.webContents.send('overlay:cmd', { type: 'opacity', value: 50 });
  await sleep(150);
  ok('!mod opacity 50 sets the window opacity to 0.5', lastOpacity === 0.5, 'op=' + lastOpacity);
  win.webContents.send('overlay:cmd', { type: 'mode', value: 'compact' });
  await sleep(150);
  ok('!mod wheel switches the overlay to the radial wheel', (await js(`document.body.dataset.mode`)) === 'compact' && lastMode === 'compact', 'mode=' + lastMode);
  win.webContents.send('overlay:cmd', { type: 'mode', value: 'panel' });
  await sleep(120);
  win.webContents.send('overlay:cmd', { type: 'lock', value: true });
  await sleep(150);
  ok('!mod lock forces click-through (locked)', (await js(`locked`)) === true);
  await js(`toggleLock(false)`);
  win.webContents.send('twitch:ask', { id: 4242, cmd: 'loot', arg: '' });
  await sleep(200);
  ok('!loot makes the renderer answer with the grind session summary',
    twAnswer && twAnswer.id === 4242 && /No grind session|silver/.test(String(twAnswer.text || '')), JSON.stringify(twAnswer));
  // 👋 !AppHi → the overlay emotes
  win.webContents.send('overlay:cmd', { type: 'emote', value: { kind: 'hi', who: 'viewer1' } });
  await sleep(200);
  const emo = await js(`(() => { const e = document.querySelector('#emote .emo'); if (!e) return null; const l = document.getElementById('emote'); return { ico: (e.querySelector('.e-ico') || {}).textContent, nm: (e.querySelector('.e-nm') || {}).textContent, anim: getComputedStyle(e).animationName, layerPE: getComputedStyle(l).pointerEvents, fixed: getComputedStyle(l).position, parentIsBody: l.parentElement === document.body }; })()`);
  ok('!AppHi makes the overlay emote: 👋 burst with "Hi viewer1!" on a click-through layer outside #app (works in the wheel too)',
    !!emo && emo.ico === '👋' && emo.nm === 'Hi viewer1!' && emo.anim === 'emoPop' && emo.layerPE === 'none' && emo.fixed === 'fixed' && emo.parentIsBody, JSON.stringify(emo));
  const emoStack = await js(`(() => { showEmote('hi', 'a'); showEmote('hi', 'b'); showEmote('hi', 'c'); showEmote('hi', 'd'); return document.querySelectorAll('#emote .emo').length; })()`);
  ok('emote burst is capped at 3 on screen at once', emoStack === 3, 'n=' + emoStack);
  await js(`document.getElementById('emote').innerHTML = ''; showEmote('hi', 'tester');`);
  await sleep(3650);
  ok('the emote disappears by itself after ~3.4 s', await js(`document.querySelectorAll('#emote .emo').length === 0`));

  await js(`applySkin('dark'); setOpacity(1);`);
  await sleep(80);

  // ── ✕ hides to the tray, Esc ×2 quits for real ───────────────
  await js(`document.activeElement && document.activeElement.blur && document.activeElement.blur()`);
  ok('renderer has the quit bridge for Esc ×2 (same path as tray Quit)', (await js(`typeof window.overlay.quit`)) === 'function', 'quit=' + (await js(`typeof window.overlay.quit`)));
  const hid0 = hiddenCount, quit0 = quitCount;
  await js(`document.querySelector('#closebtn').click()`);
  await sleep(150);
  ok('header ✕ hides to the system tray instead of quitting', hiddenCount === hid0 + 1 && quitCount === quit0, 'hide=' + hiddenCount + ' quit=' + quitCount);
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`);
  await sleep(120);
  ok('double Esc quits the app for real (not just hides)', hiddenCount === hid0 + 1 && quitCount === quit0 + 1, 'hide=' + hiddenCount + ' quit=' + quitCount);
  ok('✕ tooltip explains it closes to the tray, Esc ×2 quits', await js(`/tray/i.test(document.querySelector('#closebtn').title) && /Esc twice/.test(document.querySelector('#closebtn').title)`));

  // Esc ×2 must also quit while an input is focused (1st Esc clears the search, 2nd quits)
  const quit1 = quitCount;
  await js(`(() => { const q = document.querySelector('#q'); q.value = 'steel'; q.focus(); runSearch(); })()`);
  await sleep(220);
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(60);
  const qCleared = await js(`document.querySelector('#q').value`);
  await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(140);
  ok('Esc clears the search, the second Esc quits even from the search box', qCleared === '' && quitCount === quit1 + 1, 'cleared=' + JSON.stringify(qCleared) + ' quit=' + (quitCount - quit1));

  // ── ⛏ grind tracker ─────────────────────────────────────────
  await js(`switchTab('recipes')`);
  await js(`switchTab('grind')`);
  await sleep(150);
  ok('Grind module still answers switchTab (dormant while its tab is hidden)', await js(`document.querySelector('#grind').classList.contains('on') && document.body.dataset.mode === 'panel'`));
  await sleep(500);
  ok('Grind catalog loaded from data/grinditems.json', (await js(`Object.keys(GRCAT).length`)) > 5000, 'items=' + (await js(`Object.keys(GRCAT).length`)));
  await js(`(() => { localStorage.removeItem('bdo.grind'); localStorage.removeItem('bdo.grind.hist'); GR = { spot:'', t0:null, t1:null, items:[], trash:null }; GRHIST = []; grSave(); renderGrind(); })()`);
  await js(`(() => { const q = document.querySelector('#gr-q'); q.value = 'Caphras'; q.dispatchEvent(new Event('input', {bubbles:true})); })()`);
  await sleep(120);
  ok('Typing a drop name shows priced suggestions', await js(`document.querySelectorAll('#gr-sug .gr-sugb').length > 0 && /Caphras/i.test(document.querySelector('#gr-sug .gr-sugname').textContent)`));
  await js(`(() => { const b = [...document.querySelectorAll('#gr-sug .gr-sugb')].find(x => x.dataset.id === '721003'); if (b) b.click(); })()`);
  await sleep(450);
  ok('Picking a suggestion adds the drop and pulls its live market price', await js(`GR.items.length === 1 && GR.items[0].id === '721003' && GR.items[0].price === 820000 && GR.items[0].qty === 1`), 'items=' + JSON.stringify(await js(`GR.items`)));
  await js(`document.querySelector('#gr-list .gr-step[data-step="1"]').click()`);
  ok('+ button raises the quantity', (await js(`GR.items[0].qty`)) === 2);
  ok('Total silver = qty × price', (await js(`document.querySelector('#gr-total').textContent`)) === '1.64M', 'total=' + (await js(`document.querySelector('#gr-total').textContent`)));
  await js(`document.querySelector('#gr-list .gr-star').click()`);
  ok('★ marks the trash-loot item', await js(`GR.trash === '721003' && document.querySelector('#gr-list .gr-row').classList.contains('trash')`));
  await js(`document.querySelector('#gr-list .gr-val').click()`);
  ok('Clicking a row value opens the price editor', await js(`!!document.querySelector('#gr-list .gr-priceinp')`));
  await js(`(() => { const i = document.querySelector('#gr-list .gr-priceinp'); i.value = '1000000'; i.dispatchEvent(new Event('blur')); })()`);
  ok('Edited price is saved and the totals follow', await js(`GR.items[0].price === 1000000 && document.querySelector('#gr-total').textContent === '2.00M'`), 'total=' + (await js(`document.querySelector('#gr-total').textContent`)));
  await js(`document.querySelector('#gr-toggle').click()`);
  ok('Start begins the session timer', await js(`grRunning() && document.querySelector('#gr-toggle').classList.contains('running')`));
  await sleep(1300);
  ok('Timer ticks while running', (await js(`document.querySelector('#gr-timer').textContent`)) !== '00:00:00', 't=' + (await js(`document.querySelector('#gr-timer').textContent`)));
  ok('silver / h appears once time is running', (await js(`document.querySelector('#gr-rate').textContent`)) !== '—');
  await js(`document.querySelector('#gr-toggle').click()`);
  ok('Pause freezes the timer', await js(`!grRunning() && GR.t1 > GR.t0`));
  await js(`document.querySelector('#gr-save').click()`);
  ok('Save session adds a history row', await js(`GRHIST.length === 1 && document.querySelectorAll('#gr-hist .gr-hrow').length === 1`));
  ok('Grind session persists in localStorage', await js(`(() => { const s = JSON.parse(localStorage.getItem('bdo.grind')||'{}'); return s.items && s.items.length === 1 && s.items[0].price === 1000000; })()`));
  await js(`document.querySelector('#gr-new').click()`);
  ok('New session clears drops + timer', await js(`GR.items.length === 0 && GR.t0 === null && document.querySelector('#gr-total').textContent === '0'`));
  await js(`grAdd('16002')`);
  await sleep(450);
  ok('Adding a drop swaps in its live in-game market price', await js(`GR.items.find(i => i.id === '16002').price === 118000 && !!GRMK['16002']`), 'price=' + (await js(`GR.items.find(i => i.id === '16002').price`)));
  await js(`(() => { GR.items.find(i => i.id === '16002').price = 1; grSave(); renderGrind(); })()`);
  await js(`document.querySelector('#gr-market').click()`);
  await sleep(450);
  ok('⟳ Market re-prices the session from the Central Market', (await js(`GR.items.find(i => i.id === '16002').price`)) === 118000);
  ok('Market-priced rows carry a Central Market tooltip', await js(`/Central Market/.test(document.querySelector('#gr-list .gr-val').title)`));
  await js(`grNewSession()`);

  // ── 📷 chat capture ─────────────────────────────────────────
  ok('Chat parser: loot verb + item + count', await js(`(() => { const p = grParseLine('You obtained Caphras Stone x3.'); return !!p && p.id === '721003' && p.qty === 3; })()`));
  ok('Chat parser: survives OCR spacing ("Caph ras Stone")', await js(`(() => { const p = grParseLine('Caph ras Stone - obtained x2'); return !!p && p.id === '721003' && p.qty === 2; })()`));
  ok('Chat parser: French loot line ("recu ... x5")', await js(`(() => { const p = grParseLine('Vous avez recu Memory Fragment x5'); return !!p && p.id === '44195' && p.qty === 5; })()`));
  ok('Chat parser: ignores lines without a loot verb or unknown items', await js(`grParseLine('Caphras Stone') === null && grParseLine('You got some random thing') === null`));
  await js(`grNewSession(); CAP.prev = [];`);
  await js(`document.querySelector('#gr-cap').click()`);
  await sleep(350);
  ok('📷 opens the chat-capture modal with the window list', await js(`document.querySelector('#capmodal').classList.contains('on') && document.querySelectorAll('#cap-src option').length === 2 && document.querySelector('#cap-src').selectedIndex === 0`), 'opts=' + (await js(`document.querySelectorAll('#cap-src option').length`)));
  await js(`document.querySelector('#cap-grab').click()`);
  await sleep(350);
  ok('Grab loads a frame and pre-selects the chat area', await js(`!!CAP.frame && !!CAP.rect && document.querySelector('#cap-sel').style.display === 'block'`));
  await js(`document.querySelector('#cap-use').click()`);
  await sleep(120);
  ok('Save area stores the capture region', await js(`!!(GR.cap && GR.cap.src === 'window:1:0' && GR.cap.rect && GR.cap.rect.w > 0 && GR.cap.rect.h > 0)`));
  await js(`document.querySelector('#cap-test').click()`);
  await sleep(350);
  ok('Test OCR previews recognized drops without adding them', await js(`/Caphras Stone x2/.test(document.querySelector('#cap-log').textContent) && GR.items.length === 0`), 'log=' + (await js(`document.querySelector('#cap-log').textContent.slice(0, 60)`)));
  await js(`grChatScanNow(false)`);
  await sleep(250);
  ok('Chat scan adds the loot read from the chat box', await js(`(GR.items.find(i => i.id === '721003') || {}).qty === 2`), JSON.stringify(await js(`GR.items`)));
  await js(`grChatScanNow(false)`);
  await sleep(250);
  ok('Re-reading the same chat frame does not double count', await js(`GR.items.length === 1 && GR.items[0].qty === 2`));
  await js(`grChatScan(['You got Caphras Stone x2.', 'You got Memory Fragment.'])`);
  ok('Only newly appended chat lines are counted', await js(`GR.items.find(i => i.id === '44195').qty === 1 && GR.items.find(i => i.id === '721003').qty === 2`), JSON.stringify(await js(`GR.items`)));
  await js(`grChatLive(true)`);
  ok('▶ Read chat starts the live scan timer', await js(`!!CAP.timer && GR.capOn === true && document.querySelector('#cap-live').classList.contains('on')`));
  await js(`grChatLive(false)`);
  ok('■ Stop halts the live scan timer', await js(`CAP.timer === null && GR.capOn === false && !document.querySelector('#cap-live').classList.contains('on')`));
  await js(`document.querySelector('#cap-close').click()`);
  ok('Capture modal closes', await js(`!document.querySelector('#capmodal').classList.contains('on')`));
  await js(`grNewSession(); CAP.prev = []`);
  await js(`switchTab('recipes')`);
  ok('Leaving the grind view hides it again', await js(`!document.getElementById('grind').classList.contains('on')`));

  // ── craft quantity multiplier ───────────────────────────────
  await js(`setChip('All'); el.q.value = 'Melted Iron Shard'; runSearch();`);
  await sleep(350);
  const c0 = await js(`(() => { const card = document.querySelector('#list .card'); if (!card) return { none: true }; const inp = card.querySelector('.cqi'); return { inp: inp && inp.value, qty: card.querySelector('.mats .qty').textContent, row: !!card.querySelector('.craftrow'), presets: [...card.querySelectorAll('.cqp')].map(b => b.dataset.cqn).join(','), track: card.querySelector('.trackbtn').textContent }; })()`);
  ok('recipe card carries a Craft × control (input, presets 1/10/100)', c0.row && c0.inp === '1' && c0.presets === '1,10,100', JSON.stringify(c0));
  ok('materials unscaled at ×1', c0.qty === '5', c0.qty);
  await js(`document.querySelector('#list .card .cqb[data-cq="1"]').click()`);
  await sleep(180);
  const c1 = await js(`(() => { const card = document.querySelector('#list .card'); return { n: card.querySelector('.cqi').value, qty: card.querySelector('.mats .qty').textContent, track: card.querySelector('.trackbtn').textContent, scaled: card.querySelector('.matrow').classList.contains('scaled'), stored: localStorage.getItem('bdo.craftn') || '' }; })()`);
  ok('+ bumps the craft count to ×2 and doubles the materials', c1.n === '2' && c1.qty === '10' && c1.scaled, JSON.stringify(c1));
  ok('track button shows the multiplier', /×2/.test(c1.track), c1.track);
  ok('craft count is saved per recipe (bdo.craftn)', /"m1":2/.test(c1.stored), c1.stored);
  await js(`document.querySelector('#list .card .cqp[data-cqn="10"]').click()`);
  await sleep(180);
  const c2 = await js(`(() => { const card = document.querySelector('#list .card'); return { n: card.querySelector('.cqi').value, qty: card.querySelector('.mats .qty').textContent, out: card.querySelector('.cqout').textContent, track: card.querySelector('.trackbtn').textContent, on: card.querySelector('.cqp.on').dataset.cqn }; })()`);
  ok('10 preset → ×10 craft, 50 Iron Ore, preset highlighted', c2.n === '10' && c2.qty === '50' && c2.on === '10', JSON.stringify(c2));
  ok('card shows what the batch produces', /10 crafts/.test(c2.out) && /Melted Iron Shard/.test(c2.out), c2.out);
  // typing a number applies on change
  await js(`(() => { const i = document.querySelector('#list .card .cqi'); i.value = '3'; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(180);
  ok('typing 3 into the box rescales to ×3', (await js(`document.querySelector('#list .card .mats .qty').textContent`)) === '15');
  // track button adds the scaled quantities
  const qBefore = await js(`tracker.groups['m1'] ? tracker.groups['m1'].mats['4001'].qty : 0`);
  await js(`document.querySelector('#list .card .trackbtn').click()`);
  await sleep(200);
  const qAfter = await js(`tracker.groups['m1'].mats['4001'].qty`);
  ok('＋ Track materials adds the scaled amount (5 × 3 = 15)', qAfter === qBefore + 15, qBefore + ' → ' + qAfter);
  ok('toast names the batch size', /×3/.test(await js(`document.getElementById('toast').textContent`)), await js(`document.getElementById('toast').textContent`));
  // craft tree scales sub-recipes to cover the need
  await js(`setChip('All'); el.q.value = 'Tin Ingot'; runSearch();`);
  await sleep(350);
  await js(`document.querySelector('#list .card .cqp[data-cqn="10"]').click()`);
  await sleep(180);
  ok('Tin Ingot ×10 needs 100 Melted Tin Shard', (await js(`document.querySelector('#list .card .mats .qty').textContent`)) === '100');
  await js(`document.querySelector('#list .card .mplus').click()`);
  await sleep(200);
  const tr = await js(`(() => { const w = document.querySelector('#list .card .subwrap'); if (!w) return { none: true }; return { title: w.querySelector('.subtitle').textContent, need: w.querySelector('.submake.need') ? w.querySelector('.submake.need').textContent : '', qty: w.querySelector('.submats .qty') ? w.querySelector('.submats .qty').textContent : '', scaledRows: w.querySelectorAll('.matrow.scaled').length }; })()`);
  ok('craft tree shows the need and scales the sub-recipe quantities', /need 100/.test(tr.title) && tr.scaledRows > 0 && tr.qty !== '5', JSON.stringify(tr));
  ok('sub-recipe says how many crafts cover the need', /×\d+(–\d+)? crafts/.test(tr.need), tr.need);
  // expanding a recipe lists the ⛏ base materials for ONE craft, and a range-yield gets an honest craft count
  await js(`setChip('All'); el.q.value = 'Fury Draught'; runSearch();`);
  await sleep(360);
  await js(`(() => { const c = document.querySelector('#list .card[data-id="m6592"]'); const row = [...c.querySelectorAll('.mats .matrow')].find(r => r.dataset.name === 'Elixir of Fury'); row.querySelector('.mplus').click(); return 1; })()`);
  await sleep(260);
  const b1 = await js(`(() => { const c = document.querySelector('#list .card[data-id="m6592"]'); const w = c.querySelector('.subwrap'); return { base: (w.querySelector('.subbase') || {}).textContent || '', need: (w.querySelector('.submake.need') || {}).textContent || '', mats: [...w.querySelectorAll('.submats .matrow')].map(x => x.querySelector('.qty').textContent + ' ' + x.dataset.name).join(' | '), title: (w.querySelector('.subbase') || {}).title || '' }; })()`);
  ok('expanding Elixir of Fury (need 30) lists the ⛏ base materials for ONE craft: 4 Bear Blood · 4 Dwarf Mushroom · 3 Bottle of River Water · 1 Ash Sap (Purified Water expanded to its own base)',
    b1.base === '⛏ Base for 1 craft: 4 Bear Blood · 4 Dwarf Mushroom · 3 Bottle of River Water · 1 Ash Sap' && /ONE craft/.test(b1.title), JSON.stringify(b1).slice(0, 520));
  ok('a 1~4 yield recipe shows an honest craft range for the need (need 30 → ×8–30 crafts) and the scaled direct mats stay as before (120 Dwarf Mushroom, 90 Purified Water)',
    /need 30 → ×8–30 crafts/.test(b1.need) && /120 Dwarf Mushroom/.test(b1.mats) && /90 Purified Water/.test(b1.mats), JSON.stringify(b1).slice(0, 300));
  const b2 = await js(`(() => { const st = RECIPES.find(r => r.n === 'Steel' && (r.m || []).some(m => m.n === 'Melted Iron Shard')); return baseMatsFor(st, 1).map(b => b.qty + ' ' + b.name).join(', '); })()`);
  ok('baseMatsFor() walks every level down to gatherable mats — Steel for 1 craft = 25 Iron Ore, 5 Coal', b2 === '25 Iron Ore, 5 Coal', b2);
  await js(`(() => { el.q.value = 'Harmony Draught'; setChip('All'); runSearch(); return 1; })()`);
  await sleep(360);
  await js(`(() => { const c = document.querySelector('#list .card[data-id="m6682"]'); const row = [...c.querySelectorAll('.mats .matrow')].find(r => r.dataset.name === 'Fury Draught'); row.querySelector('.mplus').click(); return 1; })()`);
  await sleep(260);
  const b3 = await js(`(() => { const c = document.querySelector('#list .card[data-id="m6682"]'); const w = c.querySelector('.subwrap'); const sb = w.querySelector('.subbase'); return { has: !!sb, head: (sb ? sb.textContent : '').slice(0, 90), more: sb ? (sb.querySelector('.sbmore') || {}).textContent || '' : '', lines: sb ? (sb.title || '').split(String.fromCharCode(10)).length : 0 }; })()`);
  ok('a two-level expansion lists the full base list for 1 craft (top 8 shown + "+N more", the rest in the tooltip)',
    b3.has && /^⛏ Base for 1 craft: 360 Bottle of River Water/.test(b3.head) && /^\+\d+ more$/.test(b3.more) && b3.lines > 10, JSON.stringify(b3));
  await js(`(() => { el.q.value = ''; runSearch(); return 1; })()`);
  // gear dismantles (Heating a sword into a Trace of Nature) are not a crafting route — base lists must not ask for gear
  const sv = await js(`(() => { const s = salvageOnly(); const idOf = n => { for (const r of RECIPES) for (const o of (r.o || [])) if (o.n === n) return o.id; return ''; }; return { trace: s.isSalvage(idOf('Trace of Nature')), melody: s.isSalvage(idOf('Melody of the Stars')), yona: s.isSalvage(idOf("Yona's Fragment")), shard: s.isSalvage(idOf('Melted Iron Shard')), dried: s.isSalvage(idOf('Dried Amberjack')), pepper: s.isSalvage(idOf('Red Pepper Powder')) }; })()`);
  ok('gear dismantles flagged salvage-only: Trace of Nature / Melody of the Stars / Yona\'s Fragment yes — Melted Iron Shard / Dried Amberjack / Red Pepper Powder no',
    sv.trace && sv.melody && sv.yona && !sv.shard && !sv.dried && !sv.pepper, JSON.stringify(sv));
  const ab = await js(`(() => { const r = RECIPES.find(x => x.id === 'm1863'); return baseMatsFor(r, 1).map(b => b.qty + ' ' + b.name); })()`);
  ok('base materials never walk into gear: Abyssal Brass Ingot → Trace of Nature stays a base material (7), no Longsword',
    ab.includes('7 Trace of Nature') && !/Longsword|Longbow|Gauntlet|Amulet|Longsword|Staff/.test(ab.join(' ')), ab.join(', ').slice(0, 300));
  const edania = await js(`(() => { tracker = { v: 2, groups: {}, base: {} }; addRecipeToTracker(RECIPES.find(x => x.id === 'm7680'), 1); const rows = trackerBaseList(); const names = rows.map(x => x.name); return { n: rows.length, gear: names.filter(n => /Longsword|Longbow|Staff|Gauntlet|Amulet|Florang|Hwando|Power Pole|Sacramentum|Kriegsmesser|Crossbow|Blade|Shortsword|Revolvers|Crescent/.test(n)).length, trace: (rows.find(x => x.name === 'Trace of Nature') || {}).qty || 0 }; })()`);
  ok('[Party] Harmony Draught - Edania (×1): base list has 0 gear items, Trace of Nature as a base material, 48 rows',
    edania.gear === 0 && edania.trace > 0 && edania.n === 48, JSON.stringify(edania));
  const tp = await js(`(() => { const d = document.createElement('div'); d.innerHTML = subPanelHTML('5960', 'Trace of Nature', 0, [], 30); document.body.appendChild(d); const out = { title: d.querySelector('.subtitle').textContent, none: (d.querySelector('.subnone') || {}).textContent || '', recs: d.querySelectorAll('.subrec').length, more: !!d.querySelector('.showall') }; d.remove(); return out; })()`);
  ok('expanding Trace of Nature lists no dismantle recipe: "0 recipes · 404 gear dismantles hidden" + ⛏ Not craftable note',
    /0 recipes/.test(tp.title) && /404 gear dismantles hidden/.test(tp.title) && tp.recs === 0 && !tp.more && /Not craftable/.test(tp.none), JSON.stringify(tp));
  await js(`(() => { tracker = { v: 2, groups: {}, base: {} }; saveTracker(); return 1; })()`);
  // "other ways to make this" follow the card's Craft ×N as well (not one craft's ingredients)
  await js(`setChip('All'); el.q.value = 'Cacao Chocolate'; runSearch();`);
  await sleep(340);
  const w0 = await js(`(() => { const card = document.querySelector('#list .card[data-id="m1082"]'); if (!card) return { none: true }; card.querySelector('.cqp[data-cqn="10"]').click(); return 1; })()`);
  await sleep(200);
  await js(`(() => { const card = document.querySelector('#list .card[data-id="m1082"]'); card.querySelector('.waysbtn').click(); return 1; })()`);
  await sleep(240);
  const w1 = await js(`(() => { const card = document.querySelector('#list .card[data-id="m1082"]'); const way = card.querySelector('.wayslist .way'); if (!way) return { none: true }; return { mats: [...way.querySelectorAll('.matrow')].map(r => r.querySelector('.qty').textContent + ' ' + r.dataset.name).join(' | '), need: [...way.querySelectorAll('.matrow')].map(r => r.dataset.need).join(','), track: way.querySelector('.trackbtn').textContent, mult: way.querySelector('.trackbtn').dataset.mult }; })()`);
  ok('"other ways" are scaled with the card\'s Craft ×10 too — the alternate recipe lists ×10 ingredients (100 Cacao Powder · 20 Mineral Water · 10 Sugar), not one craft\'s',
    /^100 \[Event\] Cacao Powder \| 20 Mineral Water \| 10 Sugar$/.test(w1.mats) && w1.need === '100,20,10' && /×10/.test(w1.track) && w1.mult === '10', JSON.stringify(w1));
  await js(`setCraftN('m1082', 1);`);
  // clean up the multiplier so later checks see base numbers
  await js(`setCraftN('m1', 1); setCraftN('m8', 1);`);
  await js(`el.q.value = ''; runSearch();`);
  await sleep(200);



  // ── "can be replaced by": no extra icon — the info lives inside the ⓘ item description ──
  await js(`setChip('All'); el.q.value = 'Oatmeal'; runSearch();`);
  await sleep(400);
  const subInfo = await js(`(() => {
    const card = document.querySelector('#list .card'); if (!card) return { none: true };
    const rows = [...card.querySelectorAll('.mats .matrow')].map(r => ({ n: r.dataset.name, ico: !!r.querySelector('.subico'), desc: !!r.querySelector('.descbtn[data-mat="1"]') }));
    const cf = card.querySelector('.mats .matrow[data-name="Corn Flour"]');
    return { rows, anyIco: document.querySelectorAll('.subico').length, cfDesc: !!(cf && cf.querySelector('.descbtn[data-mat="1"]')), milkDesc: !!card.querySelector('.mats .matrow[data-name="Milk"] .descbtn[data-mat="1"]') };
  })()`);
  ok('no extra replacement icon next to materials (the 🔁 chip was removed) — every material keeps just its ⓘ description button',
    !subInfo.none && subInfo.anyIco === 0 && subInfo.rows.every(r => r.ico === false) && subInfo.rows.every(r => r.desc) && subInfo.cfDesc && subInfo.milkDesc, JSON.stringify({ anyIco: subInfo.anyIco, rows: subInfo.rows.slice(0, 4) }));
  await js(`document.querySelector('#list .card .mats .matrow[data-name="Corn Flour"] .descbtn').click()`);
  await sleep(150);
  const subDesc = await js(`({ show: document.getElementById('tip').classList.contains('show'), html: document.getElementById('tip').textContent })`);
  ok('the Corn Flour item description ends with "🔁 Can be replaced by: Barley Flour, Potato Flour, Sweet Potato Flour, Wheat Flour"',
    subDesc.show && /Can be replaced by/.test(subDesc.html) && /Wheat Flour/.test(subDesc.html) && /Barley Flour/.test(subDesc.html) && subDesc.html.length > 40, subDesc.html.slice(-140));
  await js(`document.body.click()`);
  await js(`el.q.value = ''; runSearch();`);
  await sleep(200);

  // ── blood rows always show their replacements (symmetric blood groups in matsubs.json) ──
  const bloodData = await js(`(() => { const s = subsOf('6202') || []; const l = subsOf('6208') || []; const all = Object.values(MAT_SUBS); const self = all.filter(v => v && (v.subs || []).includes(v.n)).length; const keys = all.filter(v => v && /(^|\\s)Blood$/.test(v.n || '')).length; return { sheep: s, lizard: l, self, keys }; })()`);
  ok('every blood item now carries its blood group (Sheep Blood → Deer/Goat/Llama/Ox/Pig/Waragon, Lizard Blood → Bat/Cobra/Kuku Bird/Worm), none lists itself',
    bloodData.sheep.length === 6 && bloodData.sheep.includes('Deer Blood') && bloodData.lizard.length === 4 && bloodData.lizard.includes('Bat Blood') && bloodData.self === 0 && bloodData.keys >= 14, JSON.stringify(bloodData));

  await js(`setChip('All'); el.q.value = 'Elixir of Seal'; runSearch();`);
  await sleep(450);
  const bloodRow = await js(`(() => { const r = document.querySelector('#list .card .mats .matrow[data-name="Wolf Blood"]'); if (!r) return { none: true }; const ms = r.querySelector('.msub'); return { txt: ms ? ms.textContent : '', title: ms ? ms.title : '' }; })()`);
  ok('a blood material row shows its replacements right beside the name (or Cheetah Dragon Blood, Flamingo Blood, Rhino Blood)',
    !bloodRow.none && bloodRow.txt === 'or Cheetah Dragon Blood, Flamingo Blood, Rhino Blood' && /Blood group/.test(bloodRow.title), JSON.stringify(bloodRow));

  await js(`el.q.value = 'Marnibass'; runSearch();`);
  await sleep(450);
  const sheep = await js(`(() => { const r = document.querySelector('#list .card .mats .matrow[data-name="Sheep Blood"]'); if (!r) return { none: true }; const ms = r.querySelector('.msub'); r.querySelector('.descbtn').click(); const tip = document.getElementById('tip').textContent; document.body.click(); return { msub: ms ? ms.textContent : '', tip: tip.slice(-140) }; })()`);
  ok('Sheep Blood (the one that had no replacement before) lists its group inline and in the ⓘ description',
    !sheep.none && sheep.msub === 'or Deer Blood, Goat Blood, Llama Blood, Ox Blood, Pig Blood, Waragon Blood' && /Can be replaced by/.test(sheep.tip) && /Deer Blood/.test(sheep.tip), JSON.stringify(sheep));

  const panBlood = await js(`pHaveFor({ n: 'Deer Blood', id: '6201' }, new Map([['sheep blood', 5]]))`);
  ok('the pantry counts a replacement blood as covering the recipe (Sheep Blood covers Deer Blood)', panBlood === 5, String(panBlood));
  await js(`el.q.value = ''; runSearch();`);
  await sleep(200);

  // ── cursor wake rule (main.js hoverStep): a hidden game cursor must NEVER wake the overlay ──
  {
    const msrc = fs.readFileSync(path.join(__dirname, 'main.js'), 'utf8');
    const cut = (name) => { const i = msrc.indexOf('function ' + name + '('); if (i < 0) return ''; let d = 0; for (let k = msrc.indexOf('{', i); k < msrc.length; k++) { if (msrc[k] === '{') d++; else if (msrc[k] === '}') { d--; if (d === 0) return msrc.slice(i, k + 1); } } return ''; };
    const fns = cut('hoverHitRadius') + '\n' + cut('hoverTest') + '\n' + cut('hoverStep');
    ok('main.js defines the cursor-wake latch (hoverStep) with the compact rule + the hidden-cursor guard', /function hoverStep\(st, pt, b, now, compact, visible\)/.test(fns) && /if \(!compact\)/.test(fns) && /if \(visible === false\)/.test(fns));
    ok('main.js polls the OS cursor visibility (PowerShell GetCursorInfo helper) and feeds it to the hover poll', /GetCursorInfo/.test(msrc) && /function startCursorWatch\(/.test(msrc) && /startCursorWatch\(\);/.test(msrc) && /stopCursorWatch\(\);/.test(msrc) && /hoverStep\(hoverState, pt, b, Date.now\(\), mode === 'compact', cursorGate \? cursorShown : true\)/.test(msrc));
    const env = { wheelOpen: false, mode: 'compact', COMPACT_HUB_R: 46 };
    const api = new Function('env', 'with (env) {' + fns + '\nreturn { hoverStep }; }')(env);
    const hb = { x: 0, y: 0, width: 200, height: 200 };      // compact: hub circle r=46 at 100,100
    const fresh = () => ({ prev: null, wasInside: false, armed: false, moveAt: 0 });
    let st = fresh();
    const parked = [api.hoverStep(st, { x: 100, y: 100 }, hb, 1000, true), api.hoverStep(st, { x: 100, y: 100 }, hb, 1040, true)];
    ok('a hidden cursor parked inside the hub never wakes the overlay (no enter-from-outside, no motion)', parked.every(x => x === false), JSON.stringify(parked));
    st = fresh();
    const jitter = [api.hoverStep(st, { x: 100, y: 100 }, hb, 1000, true), api.hoverStep(st, { x: 103, y: 101 }, hb, 1040, true), api.hoverStep(st, { x: 99, y: 102 }, hb, 1080, true), api.hoverStep(st, { x: 101, y: 99 }, hb, 1120, true)];
    ok('a re-centred game cursor jittering inside the circle never wakes the overlay (it never came from outside)', jitter.every(x => x === false), JSON.stringify(jitter));
    st = fresh();
    const enter = [api.hoverStep(st, { x: 10, y: 10 }, hb, 1000, true), api.hoverStep(st, { x: 60, y: 100 }, hb, 1040, true), api.hoverStep(st, { x: 60, y: 100 }, hb, 1080, true), api.hoverStep(st, { x: 5, y: 5 }, hb, 1120, true), api.hoverStep(st, { x: 60, y: 100 }, hb, 1160, true)];
    ok('a real cursor moving in from outside wakes the hub, stays awake while inside, sleeps again when it leaves', enter[0] === false && enter[1] === true && enter[2] === true && enter[3] === false && enter[4] === true, JSON.stringify(enter));
    st = fresh(); env.mode = 'panel';
    const panel = [api.hoverStep(st, { x: 5, y: 5 }, hb, 1000, false), api.hoverStep(st, { x: 5, y: 5 }, hb, 1040, false)];
    ok('panel mode keeps the simple rule: cursor inside the panel rectangle = interactive', panel.every(x => x === true), JSON.stringify(panel));
    // hidden OS cursor (BDO camera look): the panel must sleep even with the parked cursor inside it
    st = fresh(); env.mode = 'panel';
    const hidPanel = [api.hoverStep(st, { x: 5, y: 5 }, hb, 1000, false, false), api.hoverStep(st, { x: 5, y: 5 }, hb, 1040, false, false), api.hoverStep(st, { x: 8, y: 9 }, hb, 1080, false, false)];
    ok('a hidden cursor inside the crafting panel never wakes it (camera keeps turning)', hidPanel.every(x => x === false), JSON.stringify(hidPanel));
    ok('as soon as the cursor shows again the panel wakes normally', api.hoverStep(st, { x: 8, y: 9 }, hb, 1120, false, true) === true);
    st = fresh(); env.mode = 'compact';
    const hidCompact = [api.hoverStep(st, { x: 10, y: 10 }, hb, 1000, true, false), api.hoverStep(st, { x: 60, y: 100 }, hb, 1040, true, false), api.hoverStep(st, { x: 60, y: 100 }, hb, 1080, true, false)];
    ok('an entry while the cursor is hidden does not arm the hub either, and the latch stays clean', hidCompact.every(x => x === false) && st.armed === false, JSON.stringify(hidCompact) + ' armed=' + st.armed);
    ok('once the cursor is visible again a real entry arms the hub as before', api.hoverStep(st, { x: 5, y: 5 }, hb, 1120, true, true) === false && api.hoverStep(st, { x: 60, y: 100 }, hb, 1160, true, true) === true);
  }

  console.log('\n===== OVERLAY SELF-TEST =====');
  for (const r of results) console.log((r.pass ? 'PASS' : 'FAIL') + '  ' + r.name + (r.extra ? '   [' + r.extra + ']' : ''));
  const failed = results.filter(r => !r.pass).length;
  console.log('=============================');
  console.log(failed === 0 ? 'ALL ' + results.length + ' CHECKS PASSED' : failed + ' of ' + results.length + ' FAILED');

  app.exit(failed === 0 ? 0 : 1);
});
