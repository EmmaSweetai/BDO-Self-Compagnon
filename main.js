const { app, BrowserWindow, ipcMain, globalShortcut, screen, shell, dialog, Tray, Menu, nativeImage, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile, spawnSync } = require('child_process');

let win = null;
let locked = false;       // true = always click-through (game gets every click)
let opacity = 1;
let pinned = true;        // true = always on top (pin)
let interactive = false;  // current DOM click-through state
let pollTimer = null;
let mode = 'compact';     // 'compact' = radial wheel, 'panel' = full crafting window
let tray = null;

// ── one overlay only ────────────────────────────────────────────────
// A second copy (e.g. the single-file exe started while the folder app is
// already open) quits straight away instead of leaving a second wheel around.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
}
app.on('second-instance', () => {
  if (win && !win.isDestroyed()) { try { win.showInactive(); } catch { /* ignore */ } }
});

// Hard quit — used by the tray menu Quit item (the only way to exit the app).
// Drops the tray icon, destroys the window and exits the process for real
// (never lingers in the background and never falls back to the radial wheel).
function quitApp() {
  try { saveSettings(); } catch { /* ignore */ }
  try { if (tray) { tray.destroy(); tray = null; } } catch { /* ignore */ }
  try { globalShortcut.unregisterAll(); } catch { /* ignore */ }
  try { stopHoverPolling(); } catch { /* ignore */ }
  try { if (win && !win.isDestroyed()) { win.removeAllListeners('close'); win.destroy(); win = null; } } catch { /* ignore */ }
  app.exit(0);
}

const WIDTH = 440;
const HEIGHT = 820;
const COMPACT = 200;      // compact radial-wheel window (square)

// ── persisted settings (window position + opacity) ─────────────────
let settingsPath = null;
let settings = { bounds: null, opacity: 1 };
let saveTimer = null;

function loadSettings() {
  settingsPath = path.join(app.getPath('userData'), 'overlay-settings.json');
  try {
    const s = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    if (s && typeof s === 'object') settings = Object.assign(settings, s);
  } catch { /* first run */ }
  if (typeof settings.opacity === 'number') {
    opacity = Math.min(1, Math.max(0.25, settings.opacity));
  }
  pinned = settings.pinned !== false;
  mode = settings.mode === 'panel' ? 'panel' : 'compact';
}

function saveSettingsSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSettings, 400);
}

function saveSettings() {
  if (!win || win.isDestroyed() || !settingsPath) return;
  try {
    const b = win.getBounds();
    if (mode === 'compact') settings.compactBounds = b; else settings.bounds = b;
    settings.opacity = opacity;
    settings.pinned = pinned;
    settings.mode = mode;
    fs.writeFileSync(settingsPath, JSON.stringify(settings));
  } catch { /* non-fatal */ }
}

// ── Update: newer program from update.json (local or online), else refresh the recipe data ──
const crypto = require('crypto');
// fallback update host (this PC on the LAN) — used when no update-source.json exists
// or when the configured source is unreachable (e.g. a stale 127.0.0.1 left on another PC)
const DEFAULT_MANIFEST = 'https://github.com/EmmaSweetai/BDO-Self-Compagnon/releases/latest/download/update.json';

function cmpVer(a, b) {
  const pa = String(a || '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '').split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function findPython() {
  for (const exe of ['python', 'py', 'python3']) {
    try {
      const r = spawnSync(exe, ['--version'], { encoding: 'utf8', timeout: 5000 });
      if (r && r.status === 0) return exe;
    } catch { /* try next */ }
  }
  return null;
}

// where the app lives on disk: the folder (dev/portable folder) or the folder holding the .exe (packaged)
function appDir() {
  try { return app.isPackaged ? path.dirname(app.getPath('exe')) : __dirname; } catch { return __dirname; }
}

// online manifest URL: env → update-source.json beside the app → update-source.json in userData
function getManifestUrl() {
  if (process.env.BDO_UPDATE_MANIFEST) return process.env.BDO_UPDATE_MANIFEST;
  const candidates = [];
  try { candidates.push(path.join(appDir(), 'update-source.json')); } catch {}
  try { candidates.push(path.join(app.getPath('userData'), 'update-source.json')); } catch {}
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const j = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (j && j.manifest) return String(j.manifest);
      }
    } catch { /* ignore a broken config file */ }
  }
  return null;
}

function httpGetBuffer(url, { timeout = 20000, maxBytes = 1024 * 1024, redirects = 5 } = {}) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? require('https') : require('http');
    const req = mod.get(url, { headers: { 'User-Agent': 'bdo-crafting-overlay/' + app.getVersion() } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(httpGetBuffer(new URL(res.headers.location, url).toString(), { timeout, maxBytes, redirects: redirects - 1 }));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const chunks = []; let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) { req.destroy(new Error('response too large')); return; }
        chunks.push(c);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.setTimeout(timeout, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

function httpDownload(url, dest, { timeout = 300000, redirects = 5 } = {}) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('https:') ? require('https') : require('http');
    const req = mod.get(url, { headers: { 'User-Agent': 'bdo-crafting-overlay/' + app.getVersion() } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        return resolve(httpDownload(new URL(res.headers.location, url).toString(), dest, { timeout, redirects: redirects - 1 }));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const out = fs.createWriteStream(dest);
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve(fs.statSync(dest).size)));
      out.on('error', reject);
      res.on('error', reject);
    });
    req.setTimeout(timeout, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

// the running exe can't overwrite itself → let a detached .bat swap the files after exit, then relaunch
function scheduleApply(zipPath) {
  const DIR = appDir();
  const q = (s) => String(s).replace(/'/g, "''");
  const bat = path.join(os.tmpdir(), 'bdo-overlay-update.bat');
  const relaunch = app.isPackaged
    ? `start "" "${process.execPath}"`
    : `start "" "${path.join(DIR, 'Start BDO Overlay.bat')}"`;
  fs.writeFileSync(bat,
    '@echo off\r\n' +
    'timeout /t 2 /nobreak >nul\r\n' +
    `powershell -NoProfile -Command "Expand-Archive -LiteralPath '${q(zipPath)}' -DestinationPath '${q(DIR)}' -Force"\r\n` +
    relaunch + '\r\n');
  spawn('cmd', ['/c', bat], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.exit(0), 900);
}

// single-file build: the running .exe can't overwrite itself → a detached .bat swaps the new exe
// in after exit, relaunches it, then removes the previous exe
function scheduleExeApply(newExe, dstName) {
  const DIR = appDir();
  const dst = path.join(DIR, dstName);
  const oldExe = app.isPackaged ? process.execPath : '';
  const bat = path.join(os.tmpdir(), 'bdo-overlay-exe-update.bat');
  const same = oldExe && path.resolve(oldExe).toLowerCase() === path.resolve(dst).toLowerCase();
  fs.writeFileSync(bat,
    '@echo off\r\n' +
    'timeout /t 2 /nobreak >nul\r\n' +
    `move /Y "${newExe}" "${dst}" >nul\r\n` +
    `start "" "${dst}"\r\n` +
    (!same && oldExe ? `timeout /t 5 /nobreak >nul\r\ndel /F /Q "${oldExe}" >nul 2>nul\r\n` : '') +
    'del "%~f0" >nul 2>nul\r\n');
  spawn('cmd', ['/c', bat], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.exit(0), 900);
}

ipcMain.handle('update:run', async () => {
  const DIR = appDir();
  const cur = app.getVersion();
  const say = (m) => { if (win && !win.isDestroyed()) win.webContents.send('update:status', m); };

  // 1) find a manifest: update.json beside the app, else the online update-source URL
  let man = null, manUrl = null, source = 'none';
  const localMan = path.join(DIR, 'update.json');
  try {
    if (fs.existsSync(localMan)) { man = JSON.parse(fs.readFileSync(localMan, 'utf8')); source = 'local'; }
  } catch { /* broken local manifest → try online */ }
  if (!man) {
    const urls = [];
    const m0 = getManifestUrl();
    if (m0) urls.push(m0);
    if (DEFAULT_MANIFEST && !urls.includes(DEFAULT_MANIFEST)) urls.push(DEFAULT_MANIFEST);
    const tried = [];
    for (const u of urls) {
      try {
        say('Checking for updates…');
        const buf = await httpGetBuffer(u, { timeout: 8000 });
        man = JSON.parse(buf.toString('utf8'));
        manUrl = u;
        source = 'online';
        break;
      } catch (e) {
        tried.push(u + ' → ' + String((e && e.message) || e).slice(0, 60));
      }
    }
    if (!man) return { ok: false, error: 'manifest-unreachable', detail: (tried.join(' | ') || 'no update source configured').slice(0, 240), version: cur };
  }

  // 2) a newer version offered → fetch + verify + apply
  if (man && man.version && cmpVer(man.version, cur) > 0) {
    // packaged single-file build + manifest offers an exe → replace the exe itself
    const exeInfo = man.exe && (typeof man.exe === 'string' ? { name: man.exe } : man.exe);
    if (app.isPackaged && exeInfo) {
      const exeName = String(exeInfo.name || ('BDO-Self-Compagnon-' + man.version + '.exe')).replace(/[\\/:*?"<>|]/g, '_');
      const exeUrl = exeInfo.url || man.exeUrl || (manUrl ? new URL(exeName, manUrl).toString() : '');
      if (!exeUrl) return { ok: false, error: 'bad-manifest', version: cur };
      const tmpExe = path.join(os.tmpdir(), 'bdo-overlay-new-' + String(man.version).replace(/[^\w.-]/g, '') + '.exe');
      try {
        say('Downloading v' + man.version + '…');
        await httpDownload(exeUrl, tmpExe);
        if (exeInfo.sha256 && sha256File(tmpExe).toLowerCase() !== String(exeInfo.sha256).toLowerCase()) {
          try { fs.unlinkSync(tmpExe); } catch {}
          return { ok: false, error: 'bad-hash', version: cur };
        }
        say('Installing v' + man.version + '…');
      } catch (e) {
        return { ok: false, error: 'download-failed', detail: String(e.message || e).slice(0, 160), version: cur };
      }
      scheduleExeApply(tmpExe, exeName);
      return { ok: true, updated: true, version: man.version, mode: 'exe', file: exeName };
    }
    let zipPath = '';
    try {
      const localZip = man.zip && source === 'local' ? path.resolve(DIR, man.zip) : '';
      if (localZip && fs.existsSync(localZip)) {
        zipPath = localZip;
        say('Installing v' + man.version + '…');
      } else {
        const url = man.url || (man.zip && manUrl ? new URL(man.zip, manUrl).toString() : '');
        if (!url) return { ok: false, error: 'bad-manifest', version: cur };
        zipPath = path.join(os.tmpdir(), 'bdo-overlay-' + String(man.version).replace(/[^\w.-]/g, '') + '.zip');
        say('Downloading v' + man.version + '…');
        await httpDownload(url, zipPath);
        if (man.sha256 && sha256File(zipPath).toLowerCase() !== String(man.sha256).toLowerCase()) {
          try { fs.unlinkSync(zipPath); } catch {}
          return { ok: false, error: 'bad-hash', version: cur };
        }
        say('Installing v' + man.version + '…');
      }
    } catch (e) {
      return { ok: false, error: 'download-failed', detail: String(e.message || e).slice(0, 160), version: cur };
    }
    scheduleApply(zipPath);
    return { ok: true, updated: true, version: man.version };
  }

  // 3) up to date (or no manifest) → re-scrape the recipe database (folder version only)
  if (app.isPackaged) return { ok: false, error: 'no-source', version: cur, checked: source };
  const py = findPython();
  if (!py) return { ok: false, error: 'no-python', version: cur, checked: source };
  say('Refreshing recipe data from BDOCodex…');
  return await new Promise((resolve) => {
    execFile(py, ['build_data.py', '--fetch'], { cwd: DIR, timeout: 300000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          const detail = (String(stdout || '') + ' ' + String(stderr || '')).replace(/\s+/g, ' ').trim() || String(err.message || '');
          resolve({ ok: false, error: 'refresh-failed', detail: detail.slice(-220), version: cur });
        } else resolve({ ok: true, refreshed: true, version: cur, log: String(stdout || '').slice(-240) });
      });
  });
});

// ── Export / import user data (tracker, favourites, edited materials) ──
ipcMain.handle('data:export', async (_e, payload) => {
  try {
    const stamp = new Date().toISOString().slice(0, 10);
    const r = await dialog.showSaveDialog(win, {
      title: 'Export BDO overlay data',
      defaultPath: path.join(app.getPath('documents'), `bdo-overlay-data-${stamp}.json`),
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(r.filePath, JSON.stringify(payload, null, 1));
    return { ok: true, path: r.filePath };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
});

ipcMain.handle('data:import', async () => {
  try {
    const r = await dialog.showOpenDialog(win, {
      title: 'Import BDO overlay data',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    const data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    return { ok: true, path: r.filePaths[0], data };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
});

// ── Pin (always on top) ─────────────────────────────────────────────
function applyPinned(v, notify) {
  pinned = !!v;
  if (win && !win.isDestroyed()) {
    if (pinned) {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } else {
      win.setAlwaysOnTop(false);
    }
    if (notify) win.webContents.send('overlay:pinned', pinned);
  }
  saveSettingsSoon();
  if (tray) refreshTray();
}

// ── Window modes: compact radial wheel ↔ full crafting panel ────────
function workAreaFor(x, y) {
  try { return screen.getDisplayNearestPoint({ x, y }).workArea; }
  catch { return screen.getPrimaryDisplay().workArea; }
}

function clampToWork(b, wa) {
  return {
    x: Math.max(wa.x, Math.min(b.x, wa.x + wa.width - b.width)),
    y: Math.max(wa.y, Math.min(b.y, wa.y + wa.height - b.height)),
    width: b.width,
    height: b.height,
  };
}

function applyMode(next, notify) {
  next = next === 'panel' ? 'panel' : 'compact';
  if (!win || win.isDestroyed()) { mode = next; return; }
  const cur = win.getBounds();
  if (mode === next) {
    if (notify) win.webContents.send('overlay:mode', mode);
    return;
  }
  if (mode === 'compact') settings.compactBounds = cur; else settings.bounds = cur;
  mode = next;
  const wa = workAreaFor(cur.x + cur.width / 2, cur.y + cur.height / 2);
  let b;
  if (mode === 'compact') {
    // collapse to the wheel at the panel's top-right corner
    b = clampToWork({ x: cur.x + cur.width - COMPACT, y: cur.y, width: COMPACT, height: COMPACT }, wa);
    win.setMinimumSize(COMPACT, COMPACT);
  } else {
    // expand the panel to the left of the wheel, top edges aligned
    const w = Math.min(WIDTH, wa.width), h = Math.min(HEIGHT, wa.height - 20);
    b = clampToWork({ x: cur.x + cur.width - w, y: cur.y, width: w, height: h }, wa);
    win.setMinimumSize(340, 380);
  }
  win.setBounds(b);
  if (mode === 'compact') settings.compactBounds = b; else settings.bounds = b;
  if (notify) win.webContents.send('overlay:mode', mode);
  saveSettingsSoon();
  if (tray) refreshTray();
}

// ── Tray icon: recover the overlay when it is hidden / behind windows ─
function showOverlay(focus) {
  if (!win || win.isDestroyed()) return;
  if (!win.isVisible()) {
    if (focus) win.show(); else win.showInactive();
  } else if (focus) {
    win.show();
  }
  win.moveTop();
  if (pinned) win.setAlwaysOnTop(true, 'screen-saver');
}

function refreshTray() {
  if (!tray) return;
  try {
    const template = [
      { label: mode === 'compact' ? 'Open crafting panel' : 'Back to radial menu', click: () => { showOverlay(false); applyMode(mode === 'compact' ? 'panel' : 'compact', true); } },
      { label: 'Radial menu (compact)', click: () => { showOverlay(false); applyMode('compact', true); } },
      { label: 'Bring to front', click: () => showOverlay(true) },
      { type: 'separator' },
      { label: 'Always on top (pin)', type: 'checkbox', checked: pinned, click: (mi) => applyPinned(!!mi.checked, true) },
      { label: 'Hide (Ctrl+Shift+H)', click: () => { if (win && !win.isDestroyed() && win.isVisible()) win.hide(); } },
      { type: 'separator' },
      { label: 'Quit', click: () => quitApp() },
    ];
    tray.setContextMenu(Menu.buildFromTemplate(template));
    tray.setToolTip('BDO Self Compagnon v' + app.getVersion() + (pinned ? ' · pinned' : ''));
  } catch { /* best effort */ }
}

function createTray() {
  try {
    const iconPath = path.join(__dirname, 'assets', 'tray.png');
    if (!fs.existsSync(iconPath)) return;
    tray = new Tray(nativeImage.createFromPath(iconPath));
    tray.on('click', () => {
      if (win && !win.isDestroyed() && win.isVisible()) showOverlay(true);
      else showOverlay(false);
    });
    tray.on('double-click', () => {
      showOverlay(true);
      if (mode !== 'panel') applyMode('panel', true);
    });
    refreshTray();
  } catch { /* tray is optional */ }
}

function validBounds(b) {
  if (!b || typeof b.x !== 'number' || typeof b.y !== 'number') return false;
  const displays = screen.getAllDisplays();
  return displays.some(d => {
    const wa = d.workArea;
    return b.x + b.width > wa.x + 60 && b.x < wa.x + wa.width - 60 &&
           b.y >= wa.y && b.y < wa.y + wa.height - 80;
  });
}

function createWindow() {
  const wa = screen.getPrimaryDisplay().workArea;
  const h = Math.min(HEIGHT, wa.height - 60);
  const useSaved = validBounds(settings.bounds);
  const useCompact = validBounds(settings.compactBounds);

  let bx, by, bw, bh;
  if (mode === 'compact') {
    bw = bh = COMPACT;
    bx = useCompact ? settings.compactBounds.x : wa.x + wa.width - COMPACT - 24;
    by = useCompact ? settings.compactBounds.y : wa.y + 40;
  } else {
    bw = useSaved ? settings.bounds.width : WIDTH;
    bh = useSaved ? settings.bounds.height : h;
    bx = useSaved ? settings.bounds.x : wa.x + wa.width - WIDTH - 24;
    by = useSaved ? settings.bounds.y : wa.y + 40;
  }
  const minSize = mode === 'compact' ? COMPACT : 340;

  win = new BrowserWindow({
    width: bw,
    height: bh,
    x: bx,
    y: by,
    minWidth: minSize,
    minHeight: mode === 'compact' ? COMPACT : 380,
    icon: path.join(__dirname, 'assets', 'tray.png'),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: true,
    skipTaskbar: true,
    alwaysOnTop: pinned,
    show: false,
    fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  if (pinned) {
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }

  // Start click-through: the game keeps every click until the cursor moves
  // over the panel (see startHoverPolling).
  win.setIgnoreMouseEvents(true, { forward: true });
  interactive = false;

  win.loadFile('index.html');

  win.once('ready-to-show', () => {
    win.showInactive(); // never steal focus from the game on launch
    win.setOpacity(opacity);
    startHoverPolling();
  });

  win.on('closed', () => {
    win = null;
    stopHoverPolling();
  });

  win.on('moved', saveSettingsSoon);
  win.on('resized', () => {
    saveSettingsSoon();
    // the radial wheel stays a fixed small square — a resize (or a stray drag on its edge) snaps back
    if (mode === 'compact') {
      const b = win.getBounds();
      if (b.width !== COMPACT || b.height !== COMPACT) {
        win.setBounds({ x: b.x, y: b.y, width: COMPACT, height: COMPACT });
      }
    }
  });
  win.on('close', saveSettings);
}

// ── Hover activation ────────────────────────────────────────────────
// Poll the cursor against the window rect. If the cursor is over the panel
// and the overlay is not locked, stop ignoring mouse events so the UI can be
// clicked; otherwise stay click-through. This works even over CSS drag
// regions (where Windows swallows mousemove).
function setInteractive(on) {
  if (!win || win.isDestroyed()) return;
  if (locked) on = false;
  if (on === interactive) return;
  interactive = on;
  if (on) {
    win.setIgnoreMouseEvents(false);
  } else {
    win.setIgnoreMouseEvents(true, { forward: true });
  }
}

function startHoverPolling() {
  stopHoverPolling();
  pollTimer = setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    if (locked) { setInteractive(false); return; }
    const pt = screen.getCursorScreenPoint();
    const b = win.getBounds();
    let inside;
    if (mode === 'compact') {
      // circular hit area: the transparent corners of the square stay click-through
      const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
      inside = Math.hypot(pt.x - cx, pt.y - cy) <= Math.min(b.width, b.height) / 2 - 1;
    } else {
      inside = pt.x >= b.x + 2 && pt.x <= b.x + b.width - 2 &&
               pt.y >= b.y + 2 && pt.y <= b.y + b.height - 2;
    }
    setInteractive(inside);
  }, 80);
}

function stopHoverPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}

// ── Hotkeys (editable in ⚙ Settings → Keybinds) ─────────────────────
const KEY_DEFAULTS = {
  lock:   'CommandOrControl+Shift+B',
  hide:   'CommandOrControl+Shift+H',
  opUp:   'CommandOrControl+Shift+Up',
  opDown: 'CommandOrControl+Shift+Down',
  pin:    'CommandOrControl+Shift+P',
  panel:  'CommandOrControl+Shift+O',
  reload: 'CommandOrControl+Shift+R',
};
let keys = Object.assign({}, KEY_DEFAULTS);      // accelerator per action

// Ctrl / Cmd → CommandOrControl in accelerators
function normAccel(a) {
  let s = String(a || '').trim();
  if (!s) return '';
  s = s.replace(/\b(Ctrl|Control)\b/gi, 'CommandOrControl').replace(/\bCmd\b/gi, 'CommandOrControl');
  return s;
}

const KEY_ACTIONS = {
  lock: () => {                                   // lock (click-through) / unlock (interactive)
    locked = !locked;
    if (win && !win.isDestroyed()) {
      win.webContents.send('overlay:locked', locked);
      if (locked) setInteractive(false);
    }
  },
  hide: () => {                                   // show / hide
    if (!win) return;
    if (win.isVisible()) win.hide(); else { win.showInactive(); }
  },
  opUp: () => {                                   // opacity up
    opacity = Math.min(1, +(opacity + 0.1).toFixed(2));
    if (win) { win.setOpacity(opacity); win.webContents.send('overlay:opacity', opacity); }
    saveSettingsSoon();
  },
  opDown: () => {                                 // opacity down
    opacity = Math.max(0.25, +(opacity - 0.1).toFixed(2));
    if (win) { win.setOpacity(opacity); win.webContents.send('overlay:opacity', opacity); }
    saveSettingsSoon();
  },
  pin: () => { applyPinned(!pinned, true); },     // pin / unpin (always on top)
  panel: () => {                                  // open the crafting panel / collapse back to the wheel
    if (win && !win.isVisible()) win.showInactive();
    applyMode(mode === 'compact' ? 'panel' : 'compact', true);
  },
  reload: () => { win && win.webContents.reload(); },
};

// register every action's current accelerator; returns the actions that failed
function applyHotkeys() {
  try { globalShortcut.unregisterAll(); } catch {}
  const failed = [];
  for (const act of Object.keys(KEY_DEFAULTS)) {
    const acc = keys[act];
    if (!acc) { failed.push(act); continue; }
    try {
      if (!globalShortcut.register(acc, KEY_ACTIONS[act])) failed.push(act);
    } catch { failed.push(act); }
  }
  return failed;
}

function registerHotkeys() {
  keys = Object.assign({}, KEY_DEFAULTS, (settings.keys && typeof settings.keys === 'object') ? settings.keys : {});
  return applyHotkeys();
}

app.disableHardwareAcceleration();

app.whenReady().then(() => {
  loadSettings();
  createWindow();
  registerHotkeys();
  createTray();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('will-quit', () => { globalShortcut.unregisterAll(); stopHoverPolling(); });
app.on('window-all-closed', () => app.quit());

// ── IPC ──────────────────────────────────────────────────────────────
ipcMain.handle('data:recipes', () => {
  const file = path.join(__dirname, 'data', 'recipes.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
});

// item descriptions for the hover tooltip: { itemId: "text" } (built by build_descriptions.py)
let descCache = null;
ipcMain.handle('data:descriptions', () => {
  if (descCache) return descCache;
  try {
    const file = path.join(__dirname, 'data', 'descriptions.json');
    if (fs.existsSync(file)) descCache = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { /* no descriptions file → empty map */ }
  return descCache || {};
});

// grind tracker catalog: { itemId: [name, grade, buyPrice, sellPrice] } (built by build_prices.py)
let grindCache = null;
ipcMain.handle('data:grinditems', () => {
  if (grindCache) return grindCache;
  try {
    const file = path.join(__dirname, 'data', 'grinditems.json');
    if (fs.existsSync(file)) grindCache = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { /* no catalog → empty map */ }
  return grindCache || {};
});

// live Central Market prices (community API arsha.io — cached ~30 min, no key).
// One request for a comma-separated id list; returns { id: { price, min, max, last, base, stock, ts } }.
ipcMain.handle('market:prices', async (_e, ids) => {
  const list = (Array.isArray(ids) ? ids : []).map(String).filter(x => /^\d+$/.test(x)).slice(0, 80);
  const out = {};
  if (!list.length) return out;
  const region = String((settings && settings.marketRegion) || process.env.BDO_MARKET_REGION || 'na').toLowerCase();
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 9000);
    const r = await fetch(`https://api.arsha.io/v2/${encodeURIComponent(region)}/item?id=${list.join(',')}`, { signal: ctl.signal, headers: { Accept: 'application/json' } });
    clearTimeout(to);
    if (r.ok) {
      const arr = await r.json();
      for (const j of (Array.isArray(arr) ? arr : [arr])) {
        if (!j || j.id == null) continue;
        out[String(j.id)] = {
          // last transaction is the most stable "market price"; min listing can be an outlier, base is the Kama/vendor reference
          price: j.lastSoldPrice || j.priceMin || j.basePrice || 0,
          min: j.priceMin || 0, max: j.priceMax || 0, last: j.lastSoldPrice || 0,
          base: j.basePrice || 0, stock: j.currentStock || 0, ts: Date.now(),
        };
      }
    }
  } catch { /* offline / API down → caller keeps the BDOCodex price */ }
  return out;
});

// ── 📷 chat capture: window screenshots + Windows OCR ────────────────
ipcMain.handle('cap:sources', async () => {
  try {
    const srcs = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 400, height: 240 }, fetchWindowIcons: false });
    return srcs.map(s => ({ id: s.id, name: s.name, thumb: s.thumbnail.isEmpty() ? '' : s.thumbnail.toDataURL() }));
  } catch { return []; }
});

ipcMain.handle('cap:frame', async (_e, sourceId) => {
  try {
    const list = await desktopCapturer.getSources({ types: ['window', 'screen'], thumbnailSize: { width: 1920, height: 1080 }, fetchWindowIcons: false });
    const s = list.find(x => x.id === sourceId);
    if (!s || s.thumbnail.isEmpty()) return null;
    const sz = s.thumbnail.getSize();
    return { dataURL: s.thumbnail.toDataURL(), w: sz.width, h: sz.height };
  } catch { return null; }
});

// the OCR script lives inside app.asar when packaged — powershell.exe cannot read asar paths,
// so copy it out to userData once (re-copy when it changes)
function ocrScriptPath() {
  const bundled = path.join(__dirname, 'assets', 'ocr.ps1');
  try {
    const src = fs.readFileSync(bundled, 'utf8');
    const dst = path.join(app.getPath('userData'), 'ocr.ps1');
    let cur = '';
    try { cur = fs.readFileSync(dst, 'utf8'); } catch { /* missing */ }
    if (cur !== src) fs.writeFileSync(dst, src);
    return dst;
  } catch { return bundled; }
}

function runOcrPng(file) {
  return new Promise((resolve) => {
    const script = ocrScriptPath();
    let out = '';
    let p;
    try {
      p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Path', file], { windowsHide: true });
    } catch { resolve([]); return; }
    p.stdout.on('data', (d) => { out += d.toString('utf8'); });
    p.on('close', () => {
      try { const j = JSON.parse(String(out).trim() || '[]'); resolve(Array.isArray(j) ? j : [j]); } catch { resolve([]); }
    });
    p.on('error', () => resolve([]));
  });
}

// OCR the given frame, optionally cropped to rect (fractions of the frame: { x, y, w, h })
ipcMain.handle('cap:ocr', async (_e, dataURL, rect) => {
  try {
    let img = nativeImage.createFromDataURL(String(dataURL || ''));
    if (img.isEmpty()) return { ok: false, lines: [] };
    if (rect && rect.w > 0 && rect.h > 0) {
      const sz = img.getSize();
      const x = Math.max(0, Math.min(sz.width - 8, Math.round(sz.width * Math.max(0, rect.x))));
      const y = Math.max(0, Math.min(sz.height - 8, Math.round(sz.height * Math.max(0, rect.y))));
      const w = Math.max(8, Math.min(sz.width - x, Math.round(sz.width * rect.w)));
      const h = Math.max(8, Math.min(sz.height - y, Math.round(sz.height * rect.h)));
      img = img.crop({ x, y, width: w, height: h });
      // small crops are upscaled 2x so the OCR engine gets readable glyphs
      if (img.getSize().width < 900) img = img.resize({ width: Math.round(img.getSize().width * 2), quality: 'best' });
    }
    const file = path.join(app.getPath('userData'), 'cap-ocr.png');
    fs.writeFileSync(file, img.toPNG());
    const lines = await runOcrPng(file);
    return { ok: true, lines };
  } catch (e) { return { ok: false, lines: [], error: String((e && e.message) || e) }; }
});

// keybinds: read / change / reset the global hotkeys
ipcMain.handle('keys:get', () => ({ keys: { ...keys }, defaults: { ...KEY_DEFAULTS } }));
ipcMain.handle('keys:set', (_e, act, accel) => {
  if (!KEY_DEFAULTS[act]) return { ok: false, error: 'unknown-action' };
  const prev = keys[act];
  keys[act] = normAccel(accel);
  const failed = applyHotkeys();
  if (failed.includes(act)) {                       // already taken by Windows/another app → roll back
    keys[act] = prev;
    applyHotkeys();
    return { ok: false, error: 'in-use', keys: { ...keys } };
  }
  settings.keys = { ...keys };
  saveSettings();
  return { ok: true, keys: { ...keys }, failed };
});
ipcMain.handle('keys:reset', () => {
  keys = { ...KEY_DEFAULTS };
  settings.keys = { ...keys };
  applyHotkeys();
  saveSettings();
  return { ok: true, keys: { ...keys } };
});

ipcMain.handle('overlay:getState', () => ({ locked, opacity, pinned, mode, version: app.getVersion() }));

ipcMain.on('overlay:reload', () => { if (win && !win.isDestroyed()) win.webContents.reload(); });

ipcMain.on('overlay:setPinned', (_e, v) => applyPinned(v, true));

// the renderer already switched its own UI; just resize the OS window
ipcMain.on('overlay:setMode', (_e, m) => applyMode(m, false));

ipcMain.on('overlay:hide', () => { if (win && !win.isDestroyed() && win.isVisible()) win.hide(); });
// Esc ×2 in the overlay = full quit (same path as the tray menu's Quit)
ipcMain.on('overlay:quit', () => quitApp());

// dragging the radial wheel: move the window by the cursor delta
ipcMain.on('overlay:moveBy', (_e, dx, dy) => {
  if (!win || win.isDestroyed()) return;
  const b = win.getBounds();
  const nx = Math.round(Number(dx) || 0), ny = Math.round(Number(dy) || 0);
  if (!nx && !ny) return;
  win.setBounds({ x: b.x + nx, y: b.y + ny, width: b.width, height: b.height });
});

ipcMain.on('overlay:setLocked', (_e, v) => {
  locked = !!v;
  if (win && !win.isDestroyed()) win.webContents.send('overlay:locked', locked);
  if (locked) setInteractive(false);
});

ipcMain.on('overlay:setOpacity', (_e, v) => {
  opacity = Math.min(1, Math.max(0.25, Number(v) || 1));
  if (win) win.setOpacity(opacity);
  saveSettingsSoon();
});

// open BDOCodex pages (item / recipe "where to find") in the default browser
ipcMain.on('overlay:openExternal', (_e, url) => {
  try {
    const u = new URL(String(url));
    const okHost = u.hostname === 'bdocodex.com' || u.hostname.endsWith('.bdocodex.com') ||
                   u.hostname === 'playblackdesert.com' || u.hostname.endsWith('.playblackdesert.com');
    if (u.protocol === 'https:' && okHost) {
      shell.openExternal(u.toString());
    }
  } catch { /* ignore malformed urls */ }
});
