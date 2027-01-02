const { app, BrowserWindow, ipcMain, globalShortcut, screen, shell, dialog, Tray, Menu, nativeImage, desktopCapturer } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn, execFile, spawnSync } = require('child_process');

let win = null;
let locked = false;       // true = always click-through (game gets every click)
let opacity = 1;
let pinned = true;        // true = always on top (pin)
let interactive = false;  // current DOM click-through state
let hoverState = { prev: null, wasInside: false, armed: false, moveAt: 0 };   // cursor-wake latch (see hoverStep)
let pollTimer = null;
const COMPACT_HUB_R = 46; // compact + wheel CLOSED: only the hub circle (76px ⌀ + halo) reacts to the mouse
let wheelOpen = false;    // compact + wheel OPEN: the whole ring circle reacts (sent by the renderer)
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
const ICON_ANCHOR = { x: 24, y: 24 }; // centre of the ◉ radial-menu button inside the panel (top-left corner) — the panel/wheel toggle pivots on it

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

// where the app lives on disk: the folder (dev/portable folder) or the folder holding the .exe (packaged).
// NOTE: an electron-builder "portable" exe unpacks itself into %TEMP% and runs from there, so
// app.getPath('exe') is the TEMP copy — the real file the user launched is PORTABLE_EXECUTABLE_FILE.
function launcherExe() {
  try {
    if (app.isPackaged) return process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  } catch {}
  return process.execPath;
}

function appDir() {
  try {
    if (!app.isPackaged) return __dirname;
    return path.dirname(launcherExe());
  } catch { return __dirname; }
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
  const oldExe = app.isPackaged ? launcherExe() : '';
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
// The radial wheel (compact mode) is ALWAYS pinned on top — it is the floating hub over the game.
// `pinned` (the 📌 toggle / Ctrl+Shift+P / tray checkbox) still governs the full crafting panel;
// the wheel ignores it and snaps back to always-on-top in compact mode.
function effectivePin() { return mode === 'compact' ? true : pinned; }
function applyTopLevel() {
  if (!win || win.isDestroyed()) return;
  if (effectivePin()) {
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } else {
    win.setAlwaysOnTop(false);
  }
}
function applyPinned(v, notify) {
  pinned = !!v;
  if (win && !win.isDestroyed()) {
    applyTopLevel();
    if (notify) win.webContents.send('overlay:pinned', effectivePin());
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
    applyTopLevel();
    if (notify) win.webContents.send('overlay:mode', mode);
    return;
  }
  if (mode === 'compact') settings.compactBounds = cur; else settings.bounds = cur;
  mode = next;
  const wa = workAreaFor(cur.x + cur.width / 2, cur.y + cur.height / 2);
  let b;
  if (mode === 'compact') {
    // collapse: the wheel is centred on the panel's ◉ radial-menu icon, so the hub lands where the icon was
    const icx = cur.x + ICON_ANCHOR.x, icy = cur.y + ICON_ANCHOR.y;
    b = clampToWork({ x: Math.round(icx - COMPACT / 2), y: Math.round(icy - COMPACT / 2), width: COMPACT, height: COMPACT }, wa);
    win.setMinimumSize(COMPACT, COMPACT);
  } else {
    // expand: the panel is anchored AT the radial-menu icon — its ◉ sits exactly where the wheel hub was
    const hx = cur.x + cur.width / 2, hy = cur.y + cur.height / 2;
    const w = Math.min(WIDTH, wa.width), h = Math.min(HEIGHT, wa.height - 20);
    b = clampToWork({ x: Math.round(hx - ICON_ANCHOR.x), y: Math.round(hy - ICON_ANCHOR.y), width: w, height: h }, wa);
    win.setMinimumSize(340, 380);
  }
  win.setBounds(b);
  if (mode === 'compact') settings.compactBounds = b; else settings.bounds = b;
  applyTopLevel();                                   // wheel (compact) → always on top; panel → the 📌 pref
  if (notify) {
    win.webContents.send('overlay:mode', mode);
    win.webContents.send('overlay:pinned', effectivePin());
  }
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
  if (effectivePin()) win.setAlwaysOnTop(true, 'screen-saver');
}

function refreshTray() {
  if (!tray) return;
  try {
    const template = [
      { label: mode === 'compact' ? 'Open crafting panel' : 'Back to radial menu', click: () => { showOverlay(false); applyMode(mode === 'compact' ? 'panel' : 'compact', true); } },
      { label: 'Radial menu (compact)', click: () => { showOverlay(false); applyMode('compact', true); } },
      { label: 'Bring to front', click: () => showOverlay(true) },
      { type: 'separator' },
      { label: mode === 'compact' ? 'Always on top — wheel is always pinned' : 'Always on top (pin)', type: 'checkbox', checked: effectivePin(), enabled: mode !== 'compact', click: (mi) => applyPinned(!!mi.checked, true) },
      { label: 'Hide (Ctrl+Shift+H)', click: () => { if (win && !win.isDestroyed() && win.isVisible()) win.hide(); } },
      { type: 'separator' },
      { label: 'Quit', click: () => quitApp() },
    ];
    tray.setContextMenu(Menu.buildFromTemplate(template));
    tray.setToolTip('BDO Self Compagnon v' + app.getVersion() + (effectivePin() ? ' · pinned' : ''));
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
    alwaysOnTop: effectivePin(),
    show: false,
    fullscreenable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  if (effectivePin()) {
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

// where the cursor counts as "over the overlay":
//   panel          → the whole window rectangle (minus a 2px border)
//   compact closed → a small circle around the hub only (the transparent square stays click-through)
//   compact open   → the full wheel circle
function hoverHitRadius(b) {
  return wheelOpen ? Math.min(b.width, b.height) / 2 - 1 : COMPACT_HUB_R;
}

function hoverTest(pt, b) {
  if (mode === 'compact') {
    const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
    return Math.hypot(pt.x - cx, pt.y - cy) <= hoverHitRadius(b);
  }
  return pt.x >= b.x + 2 && pt.x <= b.x + b.width - 2 &&
         pt.y >= b.y + 2 && pt.y <= b.y + b.height - 2;
}

// Should the cursor wake the overlay? A hidden game cursor (camera / mouse-look) is never moved in
// from outside: it sits still or is re-centred by the game, so it must NOT count as hovering.
// `st` carries prev / wasInside / armed / moveAt; armed latches true when the cursor ENTERS the hit
// area from outside within 300 ms of moving, and resets when it leaves. Panel mode (a real window
// rectangle, not a wheel hub floating over the game) keeps the simple "inside = interactive" rule.
function hoverStep(st, pt, b, now, compact, visible) {
  const inside = hoverTest(pt, b);
  const moved = !!st.prev && (pt.x !== st.prev.x || pt.y !== st.prev.y);
  if (moved) st.moveAt = now;
  // the OS cursor is hidden → the game is turning the camera with a parked, invisible cursor:
  // never wake (a parked cursor over the crafting panel would steal the mouse and the camera
  // would stop turning). Resets the latch so a later real entry is needed for the hub.
  if (visible === false) { st.armed = false; st.wasInside = inside; st.prev = pt; return false; }
  if (!compact) { st.prev = pt; st.wasInside = inside; return inside; }
  const recent = now - (st.moveAt || 0) <= 300;
  if (!inside) st.armed = false;
  else if (!st.wasInside && recent) st.armed = true;   // came in from outside, really moving
  st.wasInside = inside;
  st.prev = pt;
  return !!st.armed;
}

function startHoverPolling() {
  stopHoverPolling();
  hoverState = { prev: null, wasInside: false, armed: false, moveAt: 0 };
  pollTimer = setInterval(() => {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    if (locked) { hoverState.armed = false; setInteractive(false); return; }
    const pt = screen.getCursorScreenPoint();
    const b = win.getBounds();
    setInteractive(hoverStep(hoverState, pt, b, Date.now(), mode === 'compact', cursorGate ? cursorShown : true));
  }, 40);
}

function stopHoverPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}

// ── hidden game cursor (BDO camera look) ────────────────────────────
// While the camera is being turned BDO hides the OS cursor and parks it where it was. When that
// parked point sits over the crafting panel, the overlay used to grab the mouse and the camera
// stopped turning. A tiny PowerShell helper polls GetCursorInfo(CURSOR_SHOWING); while the cursor
// is hidden the poll keeps the overlay click-through (hoverStep gets visible=false). If the helper
// never sees a shown cursor on this machine the gate stays off and the old rule applies.
let cursorShown = true;
let cursorGate = false;      // true once the helper really saw the cursor → the signal is usable here
let cursorProc = null;
let cursorRetry = null;
const CURSOR_PS = [
  'Add-Type @"',
  'using System; using System.Runtime.InteropServices;',
  'public class BdoCur {',
  '  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }',
  '  [StructLayout(LayoutKind.Sequential)] public struct CURSORINFO { public int cbSize; public int flags; public IntPtr hCursor; public POINT pt; }',
  '  [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CURSORINFO c);',
  '  public static int Shown() { var c = new CURSORINFO(); c.cbSize = Marshal.SizeOf(typeof(CURSORINFO)); if (!GetCursorInfo(ref c)) return -1; return (c.flags & 1) != 0 ? 1 : 0; }',
  '}',
  '"@',
  '$n = 0',
  'while ($true) { try { [Console]::Out.WriteLine([BdoCur]::Shown()) } catch { }; Start-Sleep -Milliseconds 50; $n++; if (($n % 20) -eq 0) { if (-not (Get-Process -Id __PPID__ -ErrorAction SilentlyContinue)) { break } } }',
].join('\n').replace('__PPID__', String(process.pid));

function startCursorWatch() {
  if (process.platform !== 'win32' || cursorProc) return;
  try {
    const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', CURSOR_PS],
      { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    cursorProc = p;
    let buf = '';
    p.stdout.on('data', (d) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const ln of lines) {
        const v = parseInt(ln.trim(), 10);
        if (v === 1) { cursorShown = true; cursorGate = true; }
        else if (v === 0) cursorShown = false;
      }
    });
    const drop = () => {
      if (cursorProc === p) { cursorProc = null; cursorShown = true; cursorGate = false; }
      if (!cursorRetry) cursorRetry = setTimeout(() => { cursorRetry = null; startCursorWatch(); }, 4000);
    };
    p.on('exit', drop);
    p.on('error', drop);
  } catch { cursorProc = null; }
}

function stopCursorWatch() {
  if (cursorRetry) { clearTimeout(cursorRetry); cursorRetry = null; }
  if (cursorProc) { try { cursorProc.kill(); } catch { /* ignore */ } cursorProc = null; }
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
  pin: () => { if (mode === 'compact') { applyPinned(pinned, true); return; } applyPinned(!pinned, true); },  // pin / unpin the panel (the wheel is always pinned)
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
  twLoad();
  startCursorWatch();     // OS cursor visibility → the overlay sleeps while the game hides the cursor
  createWindow();
  registerHotkeys();
  createTray();
  if (TW.token && TW.login) twChatConnect();   // auto-rejoin chat when a Twitch account is already linked
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('will-quit', () => { globalShortcut.unregisterAll(); stopHoverPolling(); stopCursorWatch(); });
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

// "can be replaced by" per material: { items: { itemId: { n, b, subs: [names] } } } (build_matsubs.py)
let matsubsCache = null;
ipcMain.handle('data:matsubs', () => {
  if (matsubsCache) return matsubsCache;
  try {
    const file = path.join(__dirname, 'data', 'matsubs.json');
    if (fs.existsSync(file)) matsubsCache = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { /* no matsubs file → empty */ }
  return (matsubsCache && matsubsCache.items) || {};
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

// PvE infinite combo reference: {source, updated, classes:[{id,title,spec,sub,src,lo,hi,variants:[…]}]}
// built by build_pvecombos.py from the class combo pages in C:/Users/peter/sites
let pveCache = null;
ipcMain.handle('data:pvecombos', () => {
  if (pveCache) return pveCache;
  try {
    const file = path.join(__dirname, 'data', 'pvecombos.json');
    if (fs.existsSync(file)) pveCache = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { /* no pve file → empty */ }
  return pveCache || { source: '', updated: '', classes: [] };
});

// 💪 buff checklist catalogue: {count, source, items:[{id,n,k,dur,e}]} (built by build_buffs.py)
let buffsCache = null;
ipcMain.handle('data:buffs', () => {
  if (buffsCache) return buffsCache;
  try {
    const file = path.join(__dirname, 'data', 'buffs.json');
    if (fs.existsSync(file)) buffsCache = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { /* no buffs file → empty */ }
  return buffsCache || { count: 0, items: [] };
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

// ── 📈 price history (90 days) + order book — same arsha.io cache, different endpoints ─────────────
// GetMarketPriceInfo → { history: { epochMs: price } } ; GetBiddingInfoList → { orders: [{price, sellers, buyers}] }
const MK_CACHE = new Map();     // key → { ts, data }
function mkRegion(){
  return String((settings && settings.marketRegion) || process.env.BDO_MARKET_REGION || 'na').toLowerCase();
}
async function arshaCached(pathname, ttlMs){
  const key = mkRegion() + '|' + pathname;
  const hit = MK_CACHE.get(key);
  if (hit && Date.now() - hit.ts < ttlMs) return hit.data;
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 9000);
    const r = await fetch(`https://api.arsha.io/v2/${encodeURIComponent(mkRegion())}/${pathname}`,
      { signal: ctl.signal, headers: { Accept: 'application/json', 'User-Agent': 'BDOSelfCompagnon (overlay)' } });
    clearTimeout(to);
    if (!r.ok) return hit ? hit.data : null;
    const j = await r.json();
    MK_CACHE.set(key, { ts: Date.now(), data: j });
    return j;
  } catch { return hit ? hit.data : null; }
}
ipcMain.handle('market:history', async (_e, id, sid) => {
  const item = String(id || '').replace(/[^\d]/g, '');
  if (!item) return null;
  const j = await arshaCached(`GetMarketPriceInfo?id=${item}&sid=${+sid || 0}&lang=en`, 6 * 3600e3);
  if (!j) return null;
  const h = j.history || {};
  const points = Object.keys(h)
    .map(k => [+k, +h[k]])
    .filter(p => isFinite(p[0]) && isFinite(p[1]) && p[1] > 0)
    .sort((a, b) => a[0] - b[0]);
  return { id: item, name: j.name || '', points };
});
ipcMain.handle('market:orders', async (_e, id, sid) => {
  const item = String(id || '').replace(/[^\d]/g, '');
  if (!item) return null;
  const j = await arshaCached(`GetBiddingInfoList?id=${item}&sid=${+sid || 0}&lang=en`, 10 * 60e3);
  if (!j) return null;
  const orders = (j.orders || [])
    .map(o => ({ price: +o.price || 0, sellers: +o.sellers || 0, buyers: +o.buyers || 0 }))
    .filter(o => o.price > 0)
    .sort((a, b) => b.price - a.price);
  return { id: item, name: j.name || '', orders };
});

// ── 🖼 item icons + tooltips (api.blackdesertmarket.com — free, no key) ─────────────────────────────
// /item/{id}/icon → PNG (cached on disk under userData/icons so a restart needs no network)
// /item/{id}/{enh}/tooltip → { name, category, weight, sections:[{id,name,values}] }
const ICON_MEM = new Map();     // id → data URL
const TIP_MEM = new Map();      // "id:enh" → simplified tooltip
function iconDir(){
  const d = path.join(app.getPath('userData'), 'icons');
  try { fs.mkdirSync(d, { recursive: true }); } catch { /* ignore */ }
  return d;
}
async function fetchIcon(id){
  if (ICON_MEM.has(id)) return ICON_MEM.get(id);
  const file = path.join(iconDir(), id + '.png');
  try {
    if (fs.existsSync(file)){
      const d = 'data:image/png;base64,' + fs.readFileSync(file).toString('base64');
      ICON_MEM.set(id, d); return d;
    }
  } catch { /* ignore */ }
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 7000);
    const r = await fetch(`https://api.blackdesertmarket.com/item/${id}/icon`,
      { signal: ctl.signal, headers: { Accept: 'image/png', 'User-Agent': 'BDOSelfCompagnon (overlay)' } });
    clearTimeout(to);
    if (!r.ok) return '';
    const ct = String(r.headers.get('content-type') || '');
    if (!/^image\//.test(ct)) return '';
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 60 || buf.length > 500000) return '';
    try { fs.writeFileSync(file, buf); } catch { /* ignore */ }
    const d = 'data:' + ct.split(';')[0] + ';base64,' + buf.toString('base64');
    ICON_MEM.set(id, d); return d;
  } catch { return ''; }
}
ipcMain.handle('item:icons', async (_e, ids) => {
  const list = (Array.isArray(ids) ? ids : [ids]).map(String).filter(x => /^\d+$/.test(x)).slice(0, 60);
  const out = {};
  const queue = [];
  for (const id of list){
    if (ICON_MEM.has(id)){ out[id] = ICON_MEM.get(id); continue; }
    queue.push(id);
  }
  if (queue.length){                      // 6 requests at a time — 30 icons paint in ~1.5 s instead of 8 s
    let qi = 0;
    const worker = async () => {
      while (qi < queue.length){
        const id = queue[qi++];
        const d = await fetchIcon(id);
        if (d) out[id] = d;
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, queue.length) }, worker));
  }
  return out;
});
ipcMain.handle('item:tooltip', async (_e, id, enh) => {
  const item = String(id || '').replace(/[^\d]/g, '');
  if (!item) return null;
  const e0 = Math.max(0, parseInt(enh, 10) || 0);
  const key = item + ':' + e0;
  if (TIP_MEM.has(key)) return TIP_MEM.get(key);
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(`https://api.blackdesertmarket.com/item/${item}/${e0}/tooltip`,
      { signal: ctl.signal, headers: { Accept: 'application/json', 'User-Agent': 'BDOSelfCompagnon (overlay)' } });
    clearTimeout(to);
    if (!r.ok) return null;
    const j = await r.json();
    const d = j && j.data;
    if (!d) return null;
    const secs = Array.isArray(d.sections) ? d.sections : [];
    const val = (s) => (s && Array.isArray(s.values) ? s.values.join(' ') : '');
    const out = {
      id: item, name: String(d.name || ''),
      category: String(d.category || '').replace(/^[\s\-]+/, '').trim(),
      weight: String(d.weight || ''),
      desc: val(secs.find(s => s.id === 'description')),
      price: val(secs.find(s => s.id === 'price')),
      trade: String((secs.find(s => s.id === 'personalTransaction') || {}).name || ''),
      sections: secs.filter(s => !['description', 'price', 'personalTransaction'].includes(s.id))
        .slice(0, 4).map(s => ({ n: String(s.name || ''), v: val(s) })),
    };
    TIP_MEM.set(key, out);
    return out;
  } catch { return null; }
});

// ── 🔌 Twitch chat integration ───────────────────────────────────────────────────────
// Device-code login (public client, no secret) → IRC over WebSocket (chat:read + chat:edit).
// Viewer commands:  !price <item>   !recipe <item>   !loot
// Mod/broadcaster:  !mod theme <dark|light|sweetina> · panel · wheel · pin · opacity <25-100> · lock · unlock · help
// Settings/token: %APPDATA%\bdo-crafting-overlay\twitch.json
const TW_SCOPES = 'chat:read chat:edit';
let TW = { clientId: '', token: '', refresh: '', login: '', userId: '', channel: '', expiresAt: 0 };
let twSocket = null, twAuth = null, twAsk = null, twAskId = 0, twItemIndex = null, twRecipeCache = null;
let twState = { state: 'off', userCode: '', url: '', error: '' };

function twPath() { return path.join(app.getPath('userData'), 'twitch.json'); }
function twLoad() { try { const j = JSON.parse(fs.readFileSync(twPath(), 'utf8')); if (j && typeof j === 'object') Object.assign(TW, j); } catch { /* first run */ } }
function twSave() { try { fs.writeFileSync(twPath(), JSON.stringify(TW, null, 2)); } catch { /* ignore */ } }
function twPayload() {
  return { state: twState.state, login: TW.login, channel: TW.channel || TW.login, clientId: TW.clientId,
           userCode: twState.userCode, url: twState.url, error: twState.error, hasToken: !!TW.token };
}
function twPush(patch) {
  Object.assign(twState, patch || {});
  try { if (win && !win.isDestroyed()) win.webContents.send('twitch:status', twPayload()); } catch {}
  return twPayload();
}
async function twPost(url, form) {
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(form).toString() });
  let j = {}; try { j = await r.json(); } catch {}
  return { status: r.status, ok: r.ok, json: j || {} };
}
async function twStartAuth(clientId) {
  clientId = String(clientId || TW.clientId || '').trim();
  if (!/^[a-z0-9]{10,40}$/i.test(clientId)) return { ok: false, error: 'Paste the Client ID from dev.twitch.tv (about 30 characters)' };
  TW.clientId = clientId; twSave();
  let r;
  try { r = await twPost('https://id.twitch.tv/oauth2/device', { client_id: clientId, scopes: TW_SCOPES }); }
  catch (e) { return { ok: false, error: 'Twitch unreachable: ' + String(e.message || e).slice(0, 80) }; }
  if (!r.ok || !r.json.device_code) return { ok: false, error: (r.json && r.json.message) || ('Twitch refused the request (' + r.status + ')') };
  const d = r.json;
  twAuth = { deviceCode: d.device_code, interval: Math.max(2, d.interval || 5), until: Date.now() + (d.expires_in || 1800) * 1000 };
  twPush({ state: 'pending', userCode: d.user_code, url: d.verification_uri || 'https://www.twitch.tv/activate', error: '' });
  twPollLoop(twAuth);
  return { ok: true, userCode: d.user_code, url: d.verification_uri || 'https://www.twitch.tv/activate' };
}
async function twPollLoop(a) {
  while (twAuth === a && Date.now() < a.until) {
    await new Promise(r => setTimeout(r, a.interval * 1000));
    if (twAuth !== a) return;
    let r = { ok: false, json: {} };
    try {
      r = await twPost('https://id.twitch.tv/oauth2/token', { client_id: TW.clientId, scopes: TW_SCOPES,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: a.deviceCode });
    } catch { continue; }
    if (r.ok && r.json.access_token) {
      TW.token = r.json.access_token; TW.refresh = r.json.refresh_token || '';
      TW.expiresAt = Date.now() + (r.json.expires_in || 0) * 1000;
      twAuth = null; twSave();
      twPush({ state: 'connecting', userCode: '', error: '' });
      await twIdentify();
      return;
    }
    if (/expired|invalid/i.test(String((r.json && r.json.message) || ''))) break;
  }
  if (twAuth === a) { twAuth = null; twPush({ state: 'off', userCode: '', error: 'code expired — press Connect again' }); }
}

// ── "Link Twitch" = web login (Authorization Code + PKCE, public client, no secret) ──
// Opens the Twitch consent page in the default browser; Twitch redirects to the loopback
// listener below (register this exact URL as the app's Redirect URL in dev.twitch.tv).
const TW_REDIRECT_PORT = 17563;
const TW_REDIRECT_URI = `http://localhost:${TW_REDIRECT_PORT}/twitch`;
let twWeb = null;   // { server, state, verifier, timer }
let twAuthWin = null;   // in-app login window ("new tab") that shows Twitch's consent page

function twCloseAuthWindow() {
  try { if (twAuthWin && !twAuthWin.isDestroyed()) { twAuthWin.removeAllListeners('closed'); twAuthWin.close(); } } catch {}
  twAuthWin = null;
}
function twCloseAuthWindowSoon(ms) { setTimeout(() => twCloseAuthWindow(), ms == null ? 1100 : ms); }
// The login runs in its own window instead of the system browser: it opens the Twitch consent
// page, the redirect to http://localhost:17563/twitch lands in this same window (our loopback
// server answers with the result page) and the window closes itself once the account is linked.
function twOpenAuthWindow(url) {
  twCloseAuthWindow();
  try {
    const w = new BrowserWindow({
      width: 470, height: 780, minWidth: 360, minHeight: 520,
      title: 'Link Twitch — BDO Self Compagnon', autoHideMenuBar: true,
      backgroundColor: '#10151f', show: true, center: true,
      // the game (and our own screen-saver-level overlay) would hide a plain window — keep the
      // login popup above everything and focused so it can't open "behind" BDO
      alwaysOnTop: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, partition: 'persist:twitch-auth' },
    });
    twAuthWin = w;
    try { w.setAlwaysOnTop(true, 'screen-saver'); w.center(); w.show(); w.focus(); } catch {}
    w.on('closed', () => {
      if (twAuthWin === w) twAuthWin = null;
      if (twWeb) { twCloseWebAuth(); twPush({ state: 'off', userCode: '', url: '', error: 'login window closed — press Link Twitch again' }); }
    });
    // links that want a new window (help pages, …) open in the system browser instead
    w.webContents.setWindowOpenHandler(({ url: u }) => {
      if (/^https:\/\/([a-z0-9-]+\.)*twitch\.tv\//i.test(u)) return { action: 'allow' };
      try { shell.openExternal(u); } catch {}
      return { action: 'deny' };
    });
    w.loadURL(url).catch(() => {});
    return true;
  } catch { twAuthWin = null; return false; }
}

function twB64url(buf) { return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function twCloseWebAuth() {
  if (!twWeb) return;
  try { clearTimeout(twWeb.timer); twWeb.server.close(); } catch {}
  twWeb = null;
}
function twResultPage(res, title, msg) {
  const html = `<!doctype html><meta charset="utf-8"><title>BDO Self Compagnon — Twitch</title>
<body style="font-family:Segoe UI,system-ui,sans-serif;background:#10151f;color:#e9e4d6;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
<div style="text-align:center;max-width:420px"><div style="font-size:44px">${title.includes('✓') ? '🔗' : '⚠️'}</div>
<h2 style="color:#e8b02e;margin:10px 0">${title}</h2><p style="color:#c3cddd">${msg}</p>
<p style="color:#8d9ab0;font-size:12px">You can close this tab and go back to the overlay.</p></div>`;
  try { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' }); res.end(html); } catch {}
}
async function twStartWebAuth(clientId) {
  clientId = String(clientId || TW.clientId || '').trim();
  if (!/^[a-z0-9]{10,40}$/i.test(clientId)) return { ok: false, error: 'Paste the Client ID from dev.twitch.tv (about 30 characters)' };
  TW.clientId = clientId; twSave();
  twCloseWebAuth(); twCloseAuthWindow(); twAuth = null;
  const state = twB64url(crypto.randomBytes(16));
  const verifier = twB64url(crypto.randomBytes(32));
  const challenge = twB64url(crypto.createHash('sha256').update(verifier).digest());
  const authUrl = 'https://id.twitch.tv/oauth2/authorize?' + new URLSearchParams({
    client_id: clientId, redirect_uri: TW_REDIRECT_URI, response_type: 'code', scope: TW_SCOPES,
    state, code_challenge: challenge, code_challenge_method: 'S256',
  }).toString();
  const pending = { server: null, state, verifier, timer: null, used: false };
  const server = http.createServer(async (req, res) => {
    let u; try { u = new URL(req.url, 'http://localhost'); } catch { try { res.writeHead(400); res.end(); } catch {} return; }
    if (u.pathname !== '/twitch') { try { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not the callback'); } catch {} return; }
    if (pending.used) return;
    pending.used = true;
    const err = u.searchParams.get('error');
    const code = u.searchParams.get('code');
    const st = u.searchParams.get('state');
    if (err || !code || st !== pending.state) {
      twResultPage(res, '⚠️ Twitch login not completed', err === 'access_denied' ? 'You declined access. Press Link Twitch again.' : 'The login response was not valid. Press Link Twitch again.');
      twCloseWebAuth(); twCloseAuthWindowSoon();
      twPush({ state: 'off', userCode: '', url: '', error: err === 'access_denied' ? 'login cancelled' : 'login failed — try again' });
      return;
    }
    let r;
    try {
      r = await twPost('https://id.twitch.tv/oauth2/token', { client_id: TW.clientId, code,
        grant_type: 'authorization_code', redirect_uri: TW_REDIRECT_URI, code_verifier: pending.verifier });
    } catch (e) {
      twResultPage(res, '⚠️ Twitch unreachable', 'Could not reach Twitch to finish the login.');
      twCloseWebAuth(); twCloseAuthWindowSoon(); twPush({ state: 'error', error: 'Twitch unreachable' });
      return;
    }
    if (!r.ok || !r.json.access_token) {
      const m = (r.json && r.json.message) || ('token exchange failed (' + r.status + ')');
      twResultPage(res, '⚠️ Twitch login failed', String(m));
      twCloseWebAuth(); twCloseAuthWindowSoon(); twPush({ state: 'error', error: String(m).slice(0, 120) });
      return;
    }
    TW.token = r.json.access_token; TW.refresh = r.json.refresh_token || '';
    TW.expiresAt = Date.now() + (r.json.expires_in || 0) * 1000;
    twSave();
    twResultPage(res, '✓ Twitch linked', 'The overlay is now joined to your chat. This window closes by itself.');
    twCloseWebAuth(); twCloseAuthWindowSoon(1800);
    twPush({ state: 'connecting', userCode: '', url: '', error: '' });
    await twIdentify();
  });
  try {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(TW_REDIRECT_PORT, '127.0.0.1', resolve); });
  } catch (e) {
    return { ok: false, error: 'port ' + TW_REDIRECT_PORT + ' is in use — close the other overlay window and retry' };
  }
  pending.server = server;
  pending.timer = setTimeout(() => {
    if (twWeb === pending) { twCloseWebAuth(); twCloseAuthWindowSoon(0); twPush({ state: 'off', error: 'login timed out — press Link Twitch again' }); }
  }, 5 * 60 * 1000);
  twWeb = pending;
  if (!process.env.BDO_TWITCH_NO_BROWSER) {
    // login in its own app window ("new tab"); if that can't open, fall back to the system browser
    if (!twOpenAuthWindow(authUrl)) { try { shell.openExternal(authUrl); } catch {} }
  }
  twPush({ state: 'pending', userCode: '', url: authUrl, error: '' });
  return { ok: true, url: authUrl };
}
async function twIdentify() {
  try {
    const r = await fetch('https://api.twitch.tv/helix/users', { headers: { Authorization: 'Bearer ' + TW.token, 'Client-Id': TW.clientId } });
    if (!r.ok) { twPush({ state: 'error', error: r.status === 401 ? 'Twitch rejected the token — connect again' : ('Helix ' + r.status) }); return; }
    const j = await r.json();
    const u = j && j.data && j.data[0];
    if (!u) { twPush({ state: 'error', error: 'could not read the Twitch user' }); return; }
    TW.login = u.login; TW.userId = u.id; twSave();
    twChatConnect();
  } catch (e) { twPush({ state: 'error', error: String(e.message || e).slice(0, 100) }); }
}
function twChatClose() { try { if (twSocket) { twSocket.onclose = null; twSocket.close(); } } catch {} twSocket = null; }
function twChatConnect() {
  twChatClose();
  if (!TW.token || !TW.login) { twPush({ state: 'off' }); return; }
  twPush({ state: 'connecting', error: '', userCode: '' });
  let ws;
  try { ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443'); } catch (e) { twPush({ state: 'error', error: 'WebSocket is unavailable' }); return; }
  twSocket = ws;
  ws.onopen = () => {
    try {
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      ws.send('PASS oauth:' + TW.token);
      ws.send('NICK ' + TW.login);
    } catch {}
  };
  ws.onmessage = (ev) => {
    for (const line of String(ev.data || '').split('\r\n')) if (line) twOnLine(ws, line);
  };
  ws.onclose = () => { if (twSocket === ws) { twSocket = null; if (twState.state === 'connected') twPush({ state: 'off', error: 'chat disconnected' }); } };
  ws.onerror = () => { if (twSocket === ws) twPush({ state: 'error', error: 'chat connection failed' }); };
}
function twParse(line) {
  const out = { tags: {}, prefix: '', cmd: '', params: [], trailing: '' };
  let rest = line;
  if (rest[0] === '@') {
    const sp = rest.indexOf(' '); const raw = rest.slice(1, sp); rest = rest.slice(sp + 1);
    for (const kv of raw.split(';')) { const i = kv.indexOf('='); if (i > 0) out.tags[kv.slice(0, i)] = kv.slice(i + 1); }
  }
  if (rest[0] === ':') { const sp = rest.indexOf(' '); out.prefix = rest.slice(1, sp); rest = rest.slice(sp + 1); }
  const sp = rest.indexOf(' '); out.cmd = sp < 0 ? rest : rest.slice(0, sp);
  let params = sp < 0 ? '' : rest.slice(sp + 1);
  const ci = params.indexOf(' :');
  if (ci >= 0) { out.trailing = params.slice(ci + 2); params = params.slice(0, ci); }
  out.params = params.split(' ').filter(Boolean);
  return out;
}
function twSay(text) {
  const chan = (TW.channel || TW.login || '').toLowerCase();
  if (!twSocket || !chan || !text) return;
  try { twSocket.send(`PRIVMSG #${chan} :${String(text).replace(/[\r\n]+/g, ' ').slice(0, 450)}`); } catch {}
}
function twOnLine(ws, line) {
  if (line.startsWith('PING')) { try { ws.send('PONG' + line.slice(4)); } catch {} return; }
  const m = twParse(line);
  if (m.cmd === '001') {
    const chan = (TW.channel || TW.login || '').toLowerCase();
    try { ws.send('JOIN #' + chan); } catch {}
    twPush({ state: 'connected', error: '', userCode: '' });
  } else if (m.cmd === 'PRIVMSG') {
    const nick = String(m.prefix || '').split('!')[0];
    twOnChat({ nick, channel: String(m.params[0] || '').replace(/^#/, ''), text: m.trailing || '', tags: m.tags });
  } else if (m.cmd === 'NOTICE' && /login authentication failed/i.test(m.trailing || '')) {
    twPush({ state: 'error', error: 'Twitch login rejected — connect again' });
  }
}
function twGrindData() { try { if (!grindCache) grindCache = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'grinditems.json'), 'utf8')); } catch {} return grindCache || {}; }
function twRecipes() { try { if (!twRecipeCache) twRecipeCache = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'recipes.json'), 'utf8')).recipes || []; } catch {} return twRecipeCache || []; }
function twFindItem(q) {
  const key = String(q || '').trim().toLowerCase();
  if (!key) return null;
  if (!twItemIndex) {
    twItemIndex = new Map();
    for (const [id, v] of Object.entries(twGrindData())) if (Array.isArray(v) && v[0]) twItemIndex.set(String(v[0]).toLowerCase(), { id: String(id), name: String(v[0]) });
    for (const r of twRecipes()) for (const o of (r.o || [])) if (o && o.id && o.n && !twItemIndex.has(String(o.n).toLowerCase())) twItemIndex.set(String(o.n).toLowerCase(), { id: String(o.id), name: String(o.n) });
  }
  if (twItemIndex.has(key)) return twItemIndex.get(key);
  for (const [k, v] of twItemIndex) if (k.includes(key)) return v;
  return null;
}
async function twPriceReply(q) {
  const it = twFindItem(q);
  if (!it) return `Hmm, no item called "${String(q).slice(0, 40)}" in the library.`;
  let price = null;
  try {
    const region = String((settings && settings.marketRegion) || process.env.BDO_MARKET_REGION || 'na').toLowerCase();
    const r = await fetch(`https://api.arsha.io/v2/${encodeURIComponent(region)}/item?id=${it.id}`, { headers: { Accept: 'application/json' } });
    if (r.ok) {
      const j = await r.json(); const row = Array.isArray(j) ? j[0] : j;
      if (row) price = { p: row.lastSoldPrice || row.priceMin || row.basePrice || 0, stock: row.currentStock || 0 };
    }
  } catch { /* offline */ }
  if (!price || !price.p) return `⚒ ${it.name}: no live Central Market price right now (id ${it.id}).`;
  return `⚒ ${it.name} — Central Market ${Math.round(price.p).toLocaleString('en-US')} silver (last sale), stock ${Number(price.stock).toLocaleString('en-US')} · id ${it.id}`;
}
function twRecipeReply(q) {
  const key = String(q || '').trim().toLowerCase();
  if (!key) return 'Usage: !recipe <item> — e.g. !recipe steel';
  const list = twRecipes();
  let r = list.find(x => String(x.n || '').toLowerCase() === key) || list.find(x => String(x.n || '').toLowerCase().startsWith(key)) || list.find(x => String(x.n || '').toLowerCase().includes(key));
  if (!r) return `No recipe called "${String(q).slice(0, 40)}".`;
  const mats = (r.m || []).map(m => `${m.qr || m.q || '?'}× ${m.n}`).join(' + ');
  const out = (r.o && r.o[0] && r.o[0].qr && r.o[0].qr !== '1') ? ` → makes ${r.o[0].qr}` : '';
  return `📜 ${r.n} (${r.t}${r.lv && r.lv !== 'Beginner 0' ? ', ' + r.lv : ''}): ${mats || 'no materials listed'}${out}`;
}
function twAskRenderer(cmd, arg) {
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) return resolve(null);
    const id = ++twAskId;
    const done = (text) => { clearTimeout(t); if (twAsk && twAsk.id === id) twAsk = null; resolve(text); };
    const t = setTimeout(() => done(null), 1500);
    twAsk = { id, resolve: done };
    win.webContents.send('twitch:ask', { id, cmd, arg });
  });
}
ipcMain.on('twitch:answer', (_e, p) => { if (twAsk && p && p.id === twAsk.id) twAsk.resolve(String((p && p.text) || '')); });
let twLastEmote = 0;   // chat-emote throttle (ms) — one overlay emote per 2.5 s
function twOverlayCmd(type, value) { try { if (win && !win.isDestroyed()) win.webContents.send('overlay:cmd', { type, value }); } catch {} }

async function twOnChat(msg) {
  const text = String(msg.text || '').trim();
  if (!text.startsWith('!')) return;
  const sp = text.indexOf(' ');
  const cmd = (sp < 0 ? text : text.slice(0, sp)).toLowerCase();
  const arg = sp < 0 ? '' : text.slice(sp + 1).trim();
  const isMod = msg.tags.mod === '1' || /(^|,)(broadcaster|moderator)\//.test(String(msg.tags.badges || ''));
  try {
    if (cmd === '!price') { twSay(await twPriceReply(arg)); return; }
    if (cmd === '!recipe') { twSay(twRecipeReply(arg)); return; }
    if (cmd === '!loot') {
      const ans = await twAskRenderer('loot', arg);
      twSay(ans || 'No grind session is running right now.');
      return;
    }
    if (cmd === '!apphi') {
      // chat greeting → the overlay emotes (👋) for a few seconds; throttled so chat spam can't flood it
      const who = String((msg.tags && (msg.tags['display-name'] || msg.tags.login)) || msg.nick || 'chat').slice(0, 24);
      if (Date.now() - twLastEmote < 2500) return;
      twLastEmote = Date.now();
      twOverlayCmd('emote', { kind: 'hi', who, text: arg ? String(arg).slice(0, 60) : '' });
      twSay('👋 Hi ' + who + '!');
      return;
    }
    if (cmd === '!mod') {
      if (!isMod) { twSay('⛔ only the broadcaster and mods can use !mod'); return; }
      const bits = arg.split(/\s+/).filter(Boolean);
      const sub = (bits[0] || 'help').toLowerCase();
      const val = bits.slice(1).join(' ');
      if (sub === 'theme') {
        const id = val.toLowerCase();
        if (!['dark', 'light', 'sweetina'].includes(id)) { twSay('Usage: !mod theme dark | light | sweetina'); return; }
        twOverlayCmd('theme', id); twSay('🎨 theme → ' + id); return;
      }
      if (sub === 'panel' || sub === 'wheel' || sub === 'compact') { twOverlayCmd('mode', sub === 'panel' ? 'panel' : 'compact'); twSay('🪟 mode → ' + (sub === 'panel' ? 'panel' : 'radial wheel')); return; }
      if (sub === 'pin') { const on = !/^(off|no|0)$/.test(val.toLowerCase()); twOverlayCmd('pin', on); twSay(on ? '📌 pinned' : '📌 unpinned'); return; }
      if (sub === 'opacity') { const n = Math.max(25, Math.min(100, parseInt(val, 10) || 0)); if (!n) { twSay('Usage: !mod opacity 25-100'); return; } twOverlayCmd('opacity', n); twSay('👁 opacity → ' + n + '%'); return; }
      if (sub === 'lock') { twOverlayCmd('lock', true); twSay('🔒 locked (click-through)'); return; }
      if (sub === 'unlock') { twOverlayCmd('lock', false); twSay('🔓 unlocked'); return; }
      twSay('!mod: theme dark|light|sweetina · panel · wheel · pin [on|off] · opacity 25-100 · lock · unlock');
    }
  } catch (e) { /* never let a chat command crash the overlay */ }
}

ipcMain.handle('twitch:state', () => twPayload());
ipcMain.handle('twitch:connect', async (_e, clientId) => twStartWebAuth(clientId));
ipcMain.handle('twitch:disconnect', () => {
  twAuth = null; twCloseWebAuth(); twCloseAuthWindow(); twChatClose();
  TW.token = ''; TW.refresh = ''; TW.login = ''; TW.userId = ''; TW.expiresAt = 0; twSave();
  twPush({ state: 'off', userCode: '', url: '', error: '' });
  return twPayload();
});
ipcMain.handle('twitch:channel', (_e, ch) => {
  TW.channel = String(ch || '').replace(/^#/, '').trim().toLowerCase(); twSave();
  if (twState.state === 'connected' && twSocket) { try { twSocket.send('JOIN #' + (TW.channel || TW.login)); } catch {} }
  twPush({});
  return twPayload();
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

function runOcrPng(file, boxes) {
  return new Promise((resolve) => {
    const script = ocrScriptPath();
    let out = '';
    let p;
    const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Path', file];
    if (boxes) args.push('-Boxes');                    // one {t,x,y,w,h} object per line
    try {
      p = spawn('powershell.exe', args, { windowsHide: true });
    } catch { resolve([]); return; }
    p.stdout.on('data', (d) => { out += d.toString('utf8'); });
    p.on('close', () => {
      try { const j = JSON.parse(String(out).trim() || '[]'); resolve(Array.isArray(j) ? j : [j]); } catch { resolve([]); }
    });
    p.on('error', () => resolve([]));
  });
}

// OCR the given frame, optionally cropped to rect (fractions of the frame: { x, y, w, h })
// opts.boxes → each line comes back with its bounding box (used by the storage scanner)
ipcMain.handle('cap:ocr', async (_e, dataURL, rect, opts) => {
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
    const lines = await runOcrPng(file, !!(opts && opts.boxes));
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

ipcMain.handle('overlay:getState', () => ({ locked, opacity, pinned, alwaysOnTop: effectivePin(), wheelAlwaysOnTop: true, mode, version: app.getVersion() }));
// the renderer reports when the radial wheel is opened / closed (compact hover area changes)
ipcMain.on('overlay:wheel', (_e, on) => { wheelOpen = !!on; });
// debug: what the mouse-trigger area currently is (used by tests / troubleshooting)
ipcMain.handle('overlay:hoverDebug', () => {
  const b = win && !win.isDestroyed() ? win.getBounds() : null;
  const pt = screen.getCursorScreenPoint();
  return {
    mode, wheelOpen, locked, interactive,
    cursor: pt, bounds: b,
    radius: b ? hoverHitRadius(b) : 0,
    inside: b ? hoverTest(pt, b) : false,
  };
});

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
