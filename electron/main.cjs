const { app, BrowserWindow, ipcMain, dialog, session, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { analyzeFile, sha256File, closeExiftool } = require('./extract.cjs');
const { analyzeEvidence, caseFindings, timelineEvents } = require('./findings.cjs');
const { saveCase, openCase } = require('./casefile.cjs');
const { detectConnections } = require('./connections.cjs');

const isDev = !!process.env.MR_DEV_URL;
let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 900, minWidth: 980, minHeight: 640, title: 'Metadata Reviewer', backgroundColor: '#f6f5f2', icon: path.join(__dirname, '..', 'dist', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  if (isDev) win.loadURL(process.env.MR_DEV_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  // No navigation away from the app, no new windows.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}

app.whenReady().then(() => {
  // Offline by design: block every network request from the app's pages.
  session.defaultSession.webRequest.onBeforeRequest((details, cb) => {
    const ok = details.url.startsWith('file:') || details.url.startsWith('data:') || details.url.startsWith('blob:') ||
      details.url.startsWith('devtools:') || (isDev && details.url.startsWith(process.env.MR_DEV_URL.replace(/\/$/, '')));
    cb({ cancel: !ok });
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  if (!isDev) Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [{ role: 'quit' }] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  ]));
  if (process.argv.includes('--self-test')) return selfTest();
  createWindow();
});

// `Metadata Reviewer --self-test` reads the bundled demo files and prints a summary, then quits.
async function selfTest() {
  const dir = app.isPackaged ? path.join(process.resourcesPath, 'demo') : path.join(__dirname, '..', 'demo');
  const lines = [];
  for (const f of fs.readdirSync(dir)) {
    const ev = await analyzeFile(path.join(dir, f)); ev.addedAt = new Date().toISOString();
    lines.push(`${f}: type=${ev.type} fields=${Object.keys(ev.exif).length} findings=${analyzeEvidence(ev).length}${ev.exifError ? ' EXIFTOOL ERROR ' + ev.exifError : ''}`);
  }
  const out = lines.join('\n');
  console.log(out);
  try { fs.writeFileSync(path.join(app.getPath('temp'), 'metadata-reviewer-self-test.txt'), out); } catch {}
  await closeExiftool(); app.exit(0);
}
app.on('window-all-closed', async () => { await closeExiftool(); app.quit(); });

ipcMain.handle('pick-evidence', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Add evidence', properties: ['openFile', 'multiSelections'] });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('analyze', async (_e, paths) => {
  const out = [];
  for (const p of paths) {
    try { out.push(await analyzeFile(p)); } catch (e) { out.push({ path: p, name: path.basename(p), error: String(e.message || e) }); }
  }
  return out;
});
ipcMain.handle('findings', (_e, ev) => analyzeEvidence(ev));
ipcMain.handle('case-findings', (_e, list) => caseFindings(list));
ipcMain.handle('timeline', (_e, list) => timelineEvents(list));
ipcMain.handle('connections', (_e, list) => detectConnections(list));
ipcMain.handle('verify-hash', async (_e, p) => { try { return await sha256File(p); } catch { return null; } });
ipcMain.handle('hash-text', (_e, t) => crypto.createHash('sha256').update(String(t)).digest('hex'));

ipcMain.handle('save-case-as', async (_e, caseObj, passphrase, suggested) => {
  const r = await dialog.showSaveDialog(win, { title: 'Save encrypted case', defaultPath: suggested || 'case.mrcase', filters: [{ name: 'Metadata Reviewer case', extensions: ['mrcase'] }] });
  if (r.canceled) return null;
  await saveCase(r.filePath, caseObj, passphrase);
  return r.filePath;
});
ipcMain.handle('save-case', async (_e, file, caseObj, passphrase) => { await saveCase(file, caseObj, passphrase); return file; });
ipcMain.handle('pick-case-file', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Open case', properties: ['openFile'], filters: [{ name: 'Metadata Reviewer case', extensions: ['mrcase'] }] });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.handle('open-case-file', async (_e, file, passphrase) => {
  try { return { ok: true, file, data: await openCase(file, passphrase) }; } catch (e) { return { ok: false, error: e.message }; }
});

ipcMain.handle('export-report', async (_e, html, suggested) => {
  const r = await dialog.showSaveDialog(win, { title: 'Export report', defaultPath: suggested || 'report.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }, { name: 'HTML', extensions: ['html'] }] });
  if (r.canceled) return null;
  if (r.filePath.toLowerCase().endsWith('.html')) { fs.writeFileSync(r.filePath, html); return r.filePath; }
  const pdfWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  await pdfWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  const pdf = await pdfWin.webContents.printToPDF({ printBackground: true, pageSize: 'Letter', margins: { marginType: 'default' } });
  pdfWin.destroy();
  fs.writeFileSync(r.filePath, pdf);
  return r.filePath;
});

ipcMain.handle('load-demo', async () => {
  const dir = app.isPackaged ? path.join(process.resourcesPath, 'demo') : path.join(__dirname, '..', 'demo');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => !f.startsWith('.')).map((f) => path.join(dir, f));
});
