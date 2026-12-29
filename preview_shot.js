// Renders the overlay UI to a PNG for a quick visual check of the merged cards.
// Usage: electron preview_shot.js [query] [outfile]
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

const query = process.argv[2] || 'Beer';
const out = process.argv[3] || path.join(__dirname, 'preview.png');

app.disableHardwareAcceleration();
app.setPath('userData', path.join(__dirname, '.test-userdata'));

app.whenReady().then(async () => {
  ipcMain.handle('data:recipes', () => JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'recipes.json'), 'utf8')));
  ipcMain.handle('overlay:getState', () => ({ locked: false, opacity: 1 }));
  ipcMain.on('overlay:setLocked', () => {});
  ipcMain.on('overlay:setOpacity', () => {});
  ipcMain.on('overlay:quit', () => {});

  const win = new BrowserWindow({
    width: 440, height: 820, show: true, frame: false, backgroundColor: '#0b0f17',
    x: 40, y: 40, skipTaskbar: true, focusable: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  await win.loadFile('index.html');
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  for (let i = 0; i < 100; i++) { if (await js('typeof RECIPES !== "undefined" && RECIPES.length > 0')) break; await sleep(100); }
  await js('localStorage.clear()');
  await js(`(() => { const q = document.getElementById('q'); q.value = ${JSON.stringify(query)}; q.dispatchEvent(new Event('input')); })()`);
  await sleep(300);
  console.log('DEBUG q=', await js('document.getElementById("q").value'),
              'filtered=', await js('filtered.length'),
              'cards=', await js(`document.querySelectorAll('#list .card').length`),
              'waysbtn=', await js(`document.querySelectorAll('#list .card .waysbtn').length`));
  // expand the first "other ways" toggle if there is one
  await js(`(() => { const b = document.querySelector('#list .card .waysbtn'); if (b) b.click(); })()`);
  await sleep(400);
  console.log('after click waysbtn: ways=', await js(`document.querySelectorAll('#list .card .way').length`));

  if (process.argv[4] === 'settings'){
    await js(`(() => { const b = document.querySelector('#setbtn'); if (b) b.click(); })()`);
    await sleep(200);
  }
  if (process.argv[4] === 'edit'){
    await js(`(() => { const b = document.querySelector('#list .card .editbtn'); if (b) b.click(); })()`);
    await sleep(250);
    await js(`(() => { const c = document.querySelector('#list .card .medit'); if (c) { c.querySelector('.med-add').click(); } })()`);
    await sleep(150);
  }
  const img = await win.webContents.capturePage();
  fs.writeFileSync(out, img.toPNG());
  console.log('saved', out, img.getSize());
  app.exit(0);
});
