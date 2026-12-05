const { app, BrowserWindow, shell } = require('electron');
const fs = require('fs');
const path = require('path');

let mainWindow = null;
let dashboardPort = null;
let quitRequested = false;

function prepareUserData() {
  const dataDir = app.getPath('userData');
  fs.mkdirSync(dataDir, { recursive: true });
  const configPath = path.join(dataDir, 'config.json');
  if (!fs.existsSync(configPath)) {
    const examplePath = path.join(app.getAppPath(), 'config.example.json');
    fs.copyFileSync(examplePath, configPath, fs.constants.COPYFILE_EXCL);
  }
  process.env.DATA_DIR = dataDir;
  process.env.HOST = '127.0.0.1';
  process.env.PORT = '0';
  // The local desktop UI is reachable only through loopback; no dashboard
  // password is needed and the server is not exposed to the local network.
  delete process.env.NODE_ENV;
}

function createWindow() {
  if (!dashboardPort || mainWindow) return;

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 940,
    minHeight: 680,
    title: 'Bot Farm Minecraft',
    backgroundColor: '#101820',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== `http://127.0.0.1:${dashboardPort}/` && !url.startsWith(`http://127.0.0.1:${dashboardPort}/`)) {
      event.preventDefault();
      if (url.startsWith('https://') || url.startsWith('http://')) shell.openExternal(url);
    }
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL(`http://127.0.0.1:${dashboardPort}/`);
}

app.whenReady().then(() => {
  app.setName('Bot Farm Minecraft');
  prepareUserData();
  global.__botFarmDesktopServerReady = port => {
    dashboardPort = port;
    createWindow();
  };
  require('../index.js');
});

app.on('activate', createWindow);
app.on('window-all-closed', () => {
  // Keep the farm running when its window is closed. Quit from the app menu
  // or Dock to stop the bots and server cleanly. On Windows, close means quit
  // because there is no Dock indicator to show that the farm is still running.
  if (process.platform !== 'darwin') app.quit();
});
app.on('before-quit', event => {
  if (quitRequested) return;
  quitRequested = true;
  if (global.__botFarmDesktopShuttingDown) return;
  event.preventDefault();
  process.once('exit', () => app.exit(0));
  process.kill(process.pid, 'SIGTERM');
});
