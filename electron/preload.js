// The bridge between the window (a web page, which may not touch your files)
// and the main process (which may). The page can call only what is listed here.
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('braid', {
  store: (method, ...args) => ipcRenderer.invoke('store', method, args),
  projects: () => ipcRenderer.invoke('projects'),
  openRecent: () => ipcRenderer.invoke('open-recent'),
  openProject: (id) => ipcRenderer.invoke('open-project', id),
  createProject: (name) => ipcRenderer.invoke('create-project', name),
  renameProject: (id, name) => ipcRenderer.invoke('rename-project', id, name),
  deleteProject: (id) => ipcRenderer.invoke('delete-project', id),
  showProjects: () => ipcRenderer.send('show-projects'),
  settings: () => ipcRenderer.invoke('settings'),
  setSetting: (key, value) => ipcRenderer.invoke('set-setting', key, value),
  exportBook: (options) => ipcRenderer.invoke('export', options),
  update: () => ipcRenderer.send('update'),
  languages: () => ipcRenderer.invoke('languages'),
  setLanguage: (code, on) => ipcRenderer.send('set-language', code, on),
  menus: () => ipcRenderer.invoke('menus'),
  runMenu: (menu, index) => ipcRenderer.send('run-menu', menu, index),
  toggleFullScreen: () => ipcRenderer.send('toggle-full-screen'),
  saveFailed: (failed) => ipcRenderer.send('save-failed', failed),
  onCommand: (fn) => {
    const listener = (_event, command, value) => fn(command, value)
    ipcRenderer.on('command', listener)
    return () => ipcRenderer.off('command', listener)
  },
  // The main process asks "is everything saved?" before closing, and waits for the answer.
  onSaveNow: (fn) =>
    ipcRenderer.on('save-now', async (_event, token) => {
      let ok = false
      try { ok = await fn() } catch (error) { console.error(error) }
      ipcRenderer.send('saved-now', token, ok)
    }),
})
