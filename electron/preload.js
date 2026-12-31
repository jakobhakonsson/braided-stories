// The bridge between the window (a web page, which may not touch your files)
// and the main process (which may). The page can call only what is listed here.
const { contextBridge, ipcRenderer, webFrame } = require('electron')

contextBridge.exposeInMainWorld('braid', {
  store: (method, ...args) => ipcRenderer.invoke('store', method, args),
  /** Which of these words are not in the dictionaries. This and the next are answered here, without the main process. */
  misspelled: (words) => words.filter((word) => webFrame.isWordMisspelled(word)),
  /** The words you added yourself, which `misspelled` does not know about. */
  addedWords: () => ipcRenderer.invoke('added-words'),
  spellingSuggestions: (word) => webFrame.getWordSuggestions(word),
  /** The answer to the command 'word-at': the misspelled word that was right-clicked, or null. */
  wordAt: (found) => ipcRenderer.send('word-at', found),
  projects: () => ipcRenderer.invoke('projects'),
  tryFiles: (id) => ipcRenderer.invoke('try-files', id),
  naming: () => ipcRenderer.invoke('naming'),
  openRecent: () => ipcRenderer.invoke('open-recent'),
  openProject: (id) => ipcRenderer.invoke('open-project', id),
  createProject: (name) => ipcRenderer.invoke('create-project', name),
  renameProject: (id, name) => ipcRenderer.invoke('rename-project', id, name),
  deleteProject: (id) => ipcRenderer.invoke('delete-project', id),
  /** Answers with what went wrong, or null. */
  chooseSaveFolder: (id) => ipcRenderer.invoke('choose-save-folder', id),
  openProjectFolder: (id, which) => ipcRenderer.invoke('open-project-folder', id, which),
  showProjects: () => ipcRenderer.send('show-projects'),
  settings: () => ipcRenderer.invoke('settings'),
  setSetting: (key, value) => ipcRenderer.invoke('set-setting', key, value),
  /** Asks for files, and shows them in the import window. `placed`: suggest putting them in the book. */
  importFiles: (placed) => ipcRenderer.send('import', placed),
  exportBook: (options) => ipcRenderer.invoke('export', options),
  /** Resolves to the parts of a proofread Word file, or null when none was chosen. */
  openProof: () => ipcRenderer.invoke('open-proof'),
  backUp: () => ipcRenderer.invoke('back-up'),
  setDark: (dark) => ipcRenderer.send('set-dark', dark),
  update: () => ipcRenderer.send('update'),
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
      try {
        ok = await fn()
      } catch (error) {
        console.error(error)
      }
      ipcRenderer.send('saved-now', token, ok)
    }),
})
