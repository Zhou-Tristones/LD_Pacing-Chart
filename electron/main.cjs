const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const library = require('./library.cjs');

let mainWindow = null;
let pendingOpenPath = null;

function findOpenFileArg(argv) {
  for (const arg of argv.slice(1)) {
    if (typeof arg !== 'string') continue;
    if (!/\.(pchart|json)$/i.test(arg)) continue;
    const candidate = path.resolve(arg);
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // ignore non-file argv entries
    }
  }
  return null;
}

function context() {
  const userData = app.getPath('userData');
  const documentsDir = app.getPath('documents');
  const version = app.getVersion();
  return { userData, documentsDir, version };
}

function currentWorkingDirectory(userData) {
  const state = library.getState(userData, app.getPath('documents'), app.getVersion());
  return state.hasWorkingDirectory ? state.workingDirectory : null;
}

function readPendingExternalFile(filePath) {
  const userData = app.getPath('userData');
  return library.readExternalFile(currentWorkingDirectory(userData), filePath);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    show: false,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#0a101b',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });
  Menu.setApplicationMenu(null);

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
}

function registerIpc() {
  ipcMain.handle('desktop:get-state', () => {
    const { userData, documentsDir, version } = context();
    return library.getState(userData, documentsDir, version);
  });

  ipcMain.handle('desktop:pick-working-directory', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择项目库工作目录',
      properties: ['openDirectory', 'createDirectory'],
    });
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0];
  });

  ipcMain.handle('desktop:set-working-directory', (_event, directory) => {
    const { userData, documentsDir, version } = context();
    return library.setWorkingDirectory(userData, documentsDir, version, directory);
  });

  ipcMain.handle('desktop:set-view-mode', (_event, mode) => {
    const { userData, documentsDir, version } = context();
    return library.setViewMode(userData, documentsDir, version, mode);
  });

  ipcMain.handle('desktop:list-projects', () => {
    const { userData } = context();
    const directory = currentWorkingDirectory(userData);
    return directory ? library.listProjects(directory) : [];
  });

  ipcMain.handle('desktop:read-project', (_event, fileName) => {
    const directory = currentWorkingDirectory(app.getPath('userData'));
    if (!directory) throw new Error('尚未设置工作目录');
    return library.readProject(directory, fileName);
  });

  ipcMain.handle('desktop:save-new-project', (_event, { project, desiredName }) => {
    const { userData, version } = context();
    const directory = currentWorkingDirectory(userData);
    if (!directory) throw new Error('尚未设置工作目录');
    return library.saveNewProject(directory, project, desiredName, version);
  });

  ipcMain.handle('desktop:save-project', (_event, { fileName, project }) => {
    const { userData, version } = context();
    const directory = currentWorkingDirectory(userData);
    if (!directory) throw new Error('尚未设置工作目录');
    return library.saveProject(directory, fileName, project, version);
  });

  ipcMain.on('desktop:save-project-sync', (event, { fileName, project } = {}) => {
    try {
      const { userData, version } = context();
      const directory = currentWorkingDirectory(userData);
      if (!directory) throw new Error('尚未设置工作目录');
      library.saveProject(directory, fileName, project, version);
      event.returnValue = { ok: true };
    } catch (error) {
      event.returnValue = { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('desktop:save-project-as', (_event, { desiredName, project }) => {
    const { userData, version } = context();
    const directory = currentWorkingDirectory(userData);
    if (!directory) throw new Error('尚未设置工作目录');
    return library.saveProjectAs(directory, desiredName, project, version);
  });

  ipcMain.handle('desktop:rename-project', (_event, { fileName, newTitle }) => {
    const { userData, version } = context();
    const directory = currentWorkingDirectory(userData);
    if (!directory) throw new Error('尚未设置工作目录');
    return library.renameProject(directory, fileName, newTitle, version);
  });

  ipcMain.handle('desktop:move-to-trash', (_event, fileName) => {
    const directory = currentWorkingDirectory(app.getPath('userData'));
    if (!directory) throw new Error('尚未设置工作目录');
    return library.moveToTrash(directory, fileName);
  });

  ipcMain.handle('desktop:list-trash', () => {
    const { userData } = context();
    const directory = currentWorkingDirectory(userData);
    return directory ? library.listTrash(directory) : [];
  });

  ipcMain.handle('desktop:restore-from-trash', (_event, trashId) => {
    const directory = currentWorkingDirectory(app.getPath('userData'));
    if (!directory) throw new Error('尚未设置工作目录');
    return library.restoreFromTrash(directory, trashId);
  });

  ipcMain.handle('desktop:delete-permanently', (_event, trashId) => {
    const directory = currentWorkingDirectory(app.getPath('userData'));
    if (!directory) throw new Error('尚未设置工作目录');
    library.deletePermanently(directory, trashId);
  });

  ipcMain.handle('desktop:empty-trash', () => {
    const directory = currentWorkingDirectory(app.getPath('userData'));
    if (!directory) throw new Error('尚未设置工作目录');
    library.emptyTrash(directory);
  });

  ipcMain.handle('desktop:pick-import-files', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '导入项目文件',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Pacing Chart 项目', extensions: ['pchart', 'json'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    });
    if (result.canceled) return { canceled: true, files: [] };
    const files = [];
    for (const filePath of result.filePaths) {
      try {
        const stat = fs.statSync(filePath);
        if (!stat.isFile() || stat.size > 20 * 1024 * 1024) continue;
        files.push({ sourceName: path.basename(filePath), text: fs.readFileSync(filePath, 'utf8') });
      } catch {
        // skip unreadable files and let the renderer report any remaining failure
      }
    }
    return { canceled: false, files };
  });

  ipcMain.handle('desktop:get-launch-file', () => {
    if (!pendingOpenPath) return null;
    const filePath = pendingOpenPath;
    pendingOpenPath = null;
    return readPendingExternalFile(filePath);
  });

  ipcMain.handle('desktop:open-working-directory', async () => {
    const directory = currentWorkingDirectory(app.getPath('userData'));
    if (!directory) throw new Error('尚未设置工作目录');
    const error = await shell.openPath(directory);
    if (error) throw new Error(error);
  });

  ipcMain.handle('desktop:show-in-folder', (_event, fileName) => {
    const directory = currentWorkingDirectory(app.getPath('userData'));
    if (!directory) throw new Error('尚未设置工作目录');
    shell.showItemInFolder(path.join(directory, library.ensurePchartFileName(fileName)));
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  pendingOpenPath = findOpenFileArg(process.argv);
  app.on('second-instance', (_event, argv) => {
    const filePath = findOpenFileArg(argv);
    if (filePath) {
      const payload = readPendingExternalFile(filePath);
      if (payload && mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('desktop:external-file', payload);
        return;
      }
      if (payload) pendingOpenPath = filePath;
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    if (mainWindow) {
      const payload = readPendingExternalFile(filePath);
      if (payload) mainWindow.webContents.send('desktop:external-file', payload);
    } else {
      pendingOpenPath = filePath;
    }
  });

  app.whenReady().then(() => {
    if (process.platform === 'win32') app.setAppUserModelId('com.pacingchart.studio');
    registerIpc();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
