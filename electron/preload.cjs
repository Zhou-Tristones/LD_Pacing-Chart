const { contextBridge, ipcRenderer } = require('electron');

const desktopApi = {
  getState: () => ipcRenderer.invoke('desktop:get-state'),
  pickWorkingDirectory: () => ipcRenderer.invoke('desktop:pick-working-directory'),
  setWorkingDirectory: (directory) => ipcRenderer.invoke('desktop:set-working-directory', directory),
  setViewMode: (mode) => ipcRenderer.invoke('desktop:set-view-mode', mode),
  listProjects: () => ipcRenderer.invoke('desktop:list-projects'),
  readProject: (fileName) => ipcRenderer.invoke('desktop:read-project', fileName),
  saveNewProject: (project, desiredName) =>
    ipcRenderer.invoke('desktop:save-new-project', { project, desiredName }),
  saveProject: (fileName, project) =>
    ipcRenderer.invoke('desktop:save-project', { fileName, project }),
  saveProjectSync: (fileName, project) => {
    const result = ipcRenderer.sendSync('desktop:save-project-sync', { fileName, project });
    if (result && result.ok === false) throw new Error(result.error || '保存失败');
  },
  saveProjectAs: (desiredName, project) =>
    ipcRenderer.invoke('desktop:save-project-as', { desiredName, project }),
  renameProject: (fileName, newTitle) =>
    ipcRenderer.invoke('desktop:rename-project', { fileName, newTitle }),
  moveToTrash: (fileName) => ipcRenderer.invoke('desktop:move-to-trash', fileName),
  listTrash: () => ipcRenderer.invoke('desktop:list-trash'),
  restoreFromTrash: (trashId) => ipcRenderer.invoke('desktop:restore-from-trash', trashId),
  deletePermanently: (trashId) => ipcRenderer.invoke('desktop:delete-permanently', trashId),
  emptyTrash: () => ipcRenderer.invoke('desktop:empty-trash'),
  pickImportFiles: () => ipcRenderer.invoke('desktop:pick-import-files'),
  getLaunchFile: () => ipcRenderer.invoke('desktop:get-launch-file'),
  onExternalFile: (callback) => {
    const handler = (_event, file) => callback(file);
    ipcRenderer.on('desktop:external-file', handler);
    return () => ipcRenderer.removeListener('desktop:external-file', handler);
  },
  openWorkingDirectory: () => ipcRenderer.invoke('desktop:open-working-directory'),
  showInFolder: (fileName) => ipcRenderer.invoke('desktop:show-in-folder', fileName),
};

contextBridge.exposeInMainWorld('pacingDesktop', desktopApi);
