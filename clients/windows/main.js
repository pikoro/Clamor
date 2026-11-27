const { app, BrowserWindow, protocol, net, session, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const WEB_ROOT = path.join(__dirname, 'web');

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    title: 'Clamor',
    backgroundColor: '#1e1f22',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.ico'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.loadURL('app://clamor/index.html');
}

app.whenReady().then(() => {
  // Grant WebRTC media & notification permissions for Clamor voice/video
  const allowedPerms = new Set([
    'media',
    'audioCapture',
    'videoCapture',
    'display-capture',
    'notifications',
    'clipboard-read',
    'clipboard-sanitized-write',
  ]);
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(allowedPerms.has(permission));
  });

  // Serve bundled frontend over app://clamor with SPA fallback
  protocol.handle('app', (request) => {
    const reqUrl = new URL(request.url);
    let relPath = decodeURIComponent(reqUrl.pathname || '/');
    if (relPath === '/' || relPath === '') relPath = '/index.html';
    const fullPath = path.normalize(path.join(WEB_ROOT, relPath));
    if (!fullPath.startsWith(WEB_ROOT)) {
      return new Response('Forbidden', { status: 403 });
    }
    const target = fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()
      ? fullPath
      : path.join(WEB_ROOT, 'index.html');
    return net.fetch(pathToFileURL(target).toString());
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
