// I-despise-pdf desktop: the offline web app in a locked-down Electron window.
const { app, BrowserWindow, desktopCapturer, dialog, ipcMain, Menu, protocol, session, shell, systemPreferences } = require('electron');
const { readFile, writeFile } = require('node:fs/promises');
const path = require('node:path');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.icc': 'application/octet-stream', '.traineddata': 'application/octet-stream',
};

const WEB_ROOT = path.join(__dirname, 'www');
const SCHEME = 'app';
const ORIGIN = `${SCHEME}://i-despise-pdf`;

// Serve the bundled files from a private, secure scheme (module workers,
// WASM and fetch() do not work from file://).
protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

// Single instance: focus the existing window instead of opening a second one.
if (!app.requestSingleInstanceLock()) app.quit();

app.on('second-instance', () => {
  const w = BrowserWindow.getAllWindows()[0];
  if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 860,
    minWidth: 380,
    minHeight: 560,
    title: 'I-despise-pdf',
    backgroundColor: '#f6f7fb',
    show: false,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  win.once('ready-to-show', () => win.show());

  // Never leave the app: external links open in the default browser, and the
  // window cannot navigate anywhere else or open new windows.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(ORIGIN)) e.preventDefault();
  });
  win.loadURL(`${ORIGIN}/index.html`);
  return win;
}

app.whenReady().then(() => {
  const ses = session.defaultSession;

  // Files are read straight from the app bundle (never via file:// requests,
  // which the offline filter below would cancel).
  protocol.handle(SCHEME, async (request) => {
    const { pathname } = new URL(request.url);
    const file = path.normalize(path.join(WEB_ROOT, decodeURIComponent(pathname)));
    if (!file.startsWith(WEB_ROOT + path.sep)) return new Response('Not found', { status: 404 });
    try {
      const body = await readFile(file);
      return new Response(body, {
        headers: {
          'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Opener-Policy': 'same-origin',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });

  // Offline guarantee: cancel every request that is not for the bundled app.
  ses.webRequest.onBeforeRequest((details, cb) => {
    const ok = details.url.startsWith(`${SCHEME}:`) || details.url.startsWith('data:') ||
      details.url.startsWith('blob:') || details.url.startsWith('devtools:') || details.url.startsWith('chrome-extension:');
    cb({ cancel: !ok });
  });
  // Only the bundled app may ask, and only for the camera and microphone (the
  // recorder, webcam photo and QR scanner tools). No location, notifications,
  // clipboard reading, MIDI, USB, etc.
  const fromApp = (url) => typeof url === 'string' && (url === ORIGIN || url.startsWith(`${ORIGIN}/`));
  ses.setPermissionRequestHandler(async (_wc, perm, cb, details) => {
    if (perm !== 'media' || !fromApp(details.requestingUrl)) return cb(false);
    const types = details.mediaTypes || [];
    if (!types.length || types.some((t) => t !== 'audio' && t !== 'video')) return cb(false);
    if (process.platform === 'darwin') {
      // macOS asks once per app; denying here keeps the web prompt consistent.
      for (const t of types) if (!(await systemPreferences.askForMediaAccess(t === 'video' ? 'camera' : 'microphone'))) return cb(false);
    }
    cb(true);
  });
  ses.setPermissionCheckHandler((_wc, perm, origin) => perm === 'media' && fromApp(origin));
  // Screen recorder: the user picks a screen or window from a native list.
  ses.setDisplayMediaRequestHandler(async (request, cb) => {
    try {
      if (!fromApp(request.securityOrigin) && !fromApp(request.frame?.url)) return cb({});
      const sources = (await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } })).slice(0, 12);
      if (!sources.length) return cb({});
      const win = BrowserWindow.fromWebContents(request.frame) || BrowserWindow.getFocusedWindow();
      const names = sources.map((s, i) => (s.id.startsWith('screen:') ? (sources.filter((x) => x.id.startsWith('screen:')).length > 1 ? `Screen ${i + 1}` : 'Entire screen') : s.name.slice(0, 60) || 'Window'));
      const { response } = await dialog.showMessageBox(win, { type: 'question', message: 'What do you want to record?', detail: 'The recording stays on this computer.', buttons: [...names, 'Cancel'], cancelId: names.length, defaultId: 0, noLink: true });
      if (response >= sources.length) return cb({});
      cb({ video: sources[response], ...(request.audioRequested && process.platform === 'win32' ? { audio: 'loopback' } : {}) });
    } catch {
      cb({});
    }
  }, { useSystemPicker: true });
  ses.setSpellCheckerDictionaryDownloadURL('https://invalid.invalid/');

  ipcMain.handle('save-file', async (event, name, bytes) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    const safe = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').slice(0, 120) || 'file';
    const ext = path.extname(safe).slice(1);
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      defaultPath: path.join(app.getPath('documents'), safe),
      filters: ext ? [{ name: ext.toUpperCase(), extensions: [ext] }, { name: 'All files', extensions: ['*'] }] : [],
    });
    if (canceled || !filePath) return null;
    await writeFile(filePath, Buffer.from(bytes));
    return filePath;
  });
  ipcMain.handle('show-in-folder', (_e, p) => { shell.showItemInFolder(p); });

  // Minimal menu: keep standard Edit shortcuts (copy/paste) and window controls.
  const isMac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]));

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// Defence in depth: refuse any attempt to attach webviews.
app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (e) => e.preventDefault());
});
