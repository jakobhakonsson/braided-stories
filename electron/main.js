// The main process: owns the window, the menu, the novel's file and the backups.
const { app, BrowserWindow, Menu, ipcMain, dialog, screen, shell, nativeTheme, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { Store } = require('./store')
const { makeBackup, swapIn } = require('./backup')
const { readForImport, EXTENSIONS } = require('./importing')
const { updateCopies } = require('./copies')
const { setUpUpdates } = require('./updating')
const { collect, toDocx, toEpub, toPrintHtml } = require('./exporting')

// Tests point this somewhere else so they never touch a real novel.
if (process.env.BRAID_DATA) app.setPath('userData', process.env.BRAID_DATA)

const DATA = app.getPath('userData')
const DATABASE = path.join(DATA, 'novel.db')
const SETTINGS = path.join(DATA, 'settings.json')
const BACKUP_EVERY = 15 * 60_000

let win = null
let store = null
let closing = false
let updates = null
let saveIsFailing = false

// -- settings --------------------------------------------------------------
const settings = {
  theme: 'system',
  sidebar: true,
  panes: null,
  order: null,
  bounds: null,
  backupDir: process.env.BRAID_DATA ? path.join(DATA, 'Backups') : path.join(app.getPath('documents'), 'Braid backups'),
  wordDir: process.env.BRAID_DATA ? path.join(DATA, 'Word files') : path.join(app.getPath('documents'), 'Braid Word files'),
}
try { Object.assign(settings, JSON.parse(fs.readFileSync(SETTINGS, 'utf8'))) } catch { /* first run, or unreadable: use the defaults */ }
function setSetting(key, value) {
  settings[key] = value
  fs.mkdirSync(DATA, { recursive: true })
  fs.writeFileSync(SETTINGS + '.tmp', JSON.stringify(settings, null, 2))
  fs.renameSync(SETTINGS + '.tmp', SETTINGS)
}

// -- backups ---------------------------------------------------------------
let backupWarned = false
function backup(options) {
  try {
    const made = makeBackup(store, settings.backupDir, options)
    backupWarned = false
    return made
  } catch (error) {
    console.error('Backup failed:', error)
    if (!backupWarned && win) {
      backupWarned = true
      dialog.showMessageBox(win, {
        type: 'warning', message: 'Braid could not make a backup.',
        detail: `Your writing is still being saved, but the backup folder could not be used:\n${settings.backupDir}\n\n${error.message}\n\nYou can pick another folder in the ⋯ menu.`,
      })
    }
    return null
  }
}

async function chooseBackupFolder() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Folder for backups', properties: ['openDirectory', 'createDirectory'], defaultPath: settings.backupDir })
  if (canceled) return
  setSetting('backupDir', filePaths[0])
  backup({ force: true })
}

// -- a Word file for every character -------------------------------------------
let copying = null
const wordFolder = () => path.join(settings.wordDir, 'My novel') // a folder of its own, so there is room for more books beside it
let copyAgain = null
let copyProblem = '' // what the window was last told, so it is told once
/** Answers with null when all files are up to date, or else with what is wrong. */
async function copyToWord() {
  await copying // one at a time
  copying = (async () => {
    clearTimeout(copyAgain)
    try {
      const { blocked } = await updateCopies(store, { dir: wordFolder(), list: path.join(DATA, 'word-files.json'), orderId: settings.order })
      if (!blocked.length) return null
      return `${blocked.join(' and ')} ${blocked.length > 1 ? 'are' : 'is'} open in another program, so Braid could not update ${blocked.length > 1 ? 'them' : 'it'}.`
    } catch (error) {
      console.error('Word files failed:', error)
      return `The Word files could not be updated: ${error.message}`
    }
  })()
  const problem = await copying
  if (problem) {
    copyAgain = setTimeout(copyToWord, 60_000)
    if (problem !== copyProblem && !closing) command('toast', `${problem} It tries again every minute.`)
  }
  copyProblem = problem ?? ''
  return problem
}
/** For closing: finish the files, but do not hold anyone up for long. */
const finishCopies = () => Promise.race([copyToWord(), new Promise((r) => setTimeout(r, 20_000, null))])

async function chooseWordFolder() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { title: 'Folder for the Word files', properties: ['openDirectory', 'createDirectory'], defaultPath: settings.wordDir })
  if (canceled) return
  setSetting('wordDir', filePaths[0])
  if (!(await copyToWord())) command('toast', 'The Word files are in the new folder. The old ones are still in the old folder.')
}

async function pickBackup(parent) {
  const options = { title: 'Choose a backup', defaultPath: settings.backupDir, properties: ['openFile'], filters: [{ name: 'Braid backup', extensions: ['braid'] }] }
  const { canceled, filePaths } = await (parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options))
  return canceled ? null : filePaths[0]
}

async function restoreBackup() {
  const file = await pickBackup(win)
  if (!file) return
  const { response } = await dialog.showMessageBox(win, {
    type: 'question', buttons: ['Restore', 'Cancel'], defaultId: 1, cancelId: 1,
    message: `Replace the whole novel with “${path.basename(file, '.braid')}”?`,
    detail: 'The novel as it is now is backed up first, so you can go back.',
  })
  if (response !== 0) return
  if (!(await askWindowToSave())) return void dialog.showErrorBox('Nothing was replaced', 'Your latest changes could not be saved first.')
  if (!backup({ force: true })) return void dialog.showErrorBox('Nothing was replaced', 'The current novel could not be backed up first.')
  store.close()
  try {
    swapIn(file, DATABASE)
  } catch (error) {
    dialog.showErrorBox('That backup could not be used', `Nothing was replaced.\n\n${error.message}`)
  }
  store = new Store(DATABASE)
  win.reload()
}

// -- import and export -----------------------------------------------------
async function importFiles() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Import', properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Documents', extensions: EXTENSIONS }, { name: 'All files', extensions: ['*'] }],
  })
  if (!canceled) command('import', await Promise.all(filePaths.map(readForImport)))
}

async function printToPdf(html, page) {
  const file = path.join(app.getPath('temp'), `braid-${process.pid}-${Date.now()}.html`)
  const printer = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } })
  try {
    fs.writeFileSync(file, html)
    await printer.loadFile(file)
    return await printer.webContents.printToPDF({
      pageSize: page, generateTaggedPDF: true, generateDocumentOutline: true,
      margins: page === 'A5' ? { top: 0.75, bottom: 0.75, left: 0.7, right: 0.7 } : { top: 1, bottom: 1, left: 1, right: 1 },
      displayHeaderFooter: true, headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;text-align:center;font:9px Georgia,serif;color:#555"><span class="pageNumber"></span></div>',
    })
  } finally {
    printer.destroy()
    fs.rmSync(file, { force: true })
  }
}

async function exportBook(options) {
  const { format, page } = options
  const book = collect(store, options)
  const who = options.what.kind === 'character' ? store.overview().characters.find((c) => c.id === options.what.id).name : null
  const name = ([options.title || (who ? null : 'My book'), who].filter(Boolean).join(' - ') || 'Book').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').trim() || 'Book'
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Export', defaultPath: path.join(settings.exportDir ?? app.getPath('documents'), `${name}.${format}`),
    filters: [{ name: { docx: 'Word document', pdf: 'PDF', epub: 'E-book' }[format], extensions: [format] }],
  })
  if (canceled) return null
  const data = format === 'docx' ? await toDocx(book, { page })
    : format === 'epub' ? await toEpub(book, { language: session.defaultSession.getSpellCheckerLanguages()[0] ?? app.getLocale() })
    : await printToPdf(toPrintHtml(book, path.join(__dirname, '..', 'dist', 'assets')), page)
  try { fs.writeFileSync(filePath, data) } catch (error) {
    throw new Error(['EBUSY', 'EPERM'].includes(error.code) ? 'That file is open in another program. Close it and try again.' : error.message)
  }
  setSetting('exportDir', path.dirname(filePath))
  return path.basename(filePath)
}

// -- opening the novel -----------------------------------------------------
async function openStore() {
  fs.mkdirSync(DATA, { recursive: true })
  for (;;) {
    try {
      store = new Store(DATABASE)
      return true
    } catch (error) {
      // Never start over with an empty novel here: that would look like everything was lost.
      const { response } = await dialog.showMessageBox({
        type: 'error', buttons: ['Restore a backup…', 'Show the files', 'Quit'], defaultId: 0, cancelId: 2,
        message: 'Braid could not open your novel.', detail: `${error.message}\n\nNothing has been changed. The file is:\n${DATABASE}`,
      })
      if (response === 1) shell.showItemInFolder(DATABASE)
      if (response !== 0) return false
      const file = await pickBackup(null)
      if (!file) continue
      try { swapIn(file, DATABASE) } catch (e) { dialog.showErrorBox('That backup could not be used', e.message) }
    }
  }
}

// -- talking to the window -------------------------------------------------
const ALLOWED = new Set([
  'overview', 'content', 'createChapter', 'importChapters', 'updateChapter', 'saveContent', 'deleteChapter', 'restoreChapter',
  'snapshot', 'versions', 'versionContent', 'setFormat', 'saveComment', 'resolveComment', 'deleteComment', 'splitChapter', 'joinChapters', 'undoRearrange', 'createLink', 'setLinkNote', 'deleteLink', 'createCharacter', 'renameCharacter', 'updateCharacter', 'picture', 'deleteCharacter',
  'placeChapter', 'unplaceChapter', 'createOrder', 'renameOrder', 'deleteOrder',
])
ipcMain.handle('store', (_event, method, args) => {
  if (!ALLOWED.has(method)) throw new Error('Unknown request: ' + method)
  return store[method](...args)
})
ipcMain.handle('settings', () => settings)
ipcMain.handle('set-setting', (_event, key, value) => {
  if (['sidebar', 'panes', 'order', 'export', 'zoom', 'page'].includes(key)) setSetting(key, value)
})
ipcMain.on('toggle-full-screen', () => win.setFullScreen(!win.isFullScreen()))
ipcMain.on('save-failed', (_event, failed) => { saveIsFailing = failed })
ipcMain.on('update', () => updates.install())
ipcMain.on('open-menu', () => Menu.getApplicationMenu().popup({ window: win }))

ipcMain.handle('export', (_event, options) => exportBook(options))

const command = (name, value) => win?.webContents.send('command', name, value)

let tokens = 0
function askWindowToSave() {
  return new Promise((resolve) => {
    const token = ++tokens
    const finish = (ok) => {
      clearTimeout(timer)
      ipcMain.off('saved-now', onAnswer)
      resolve(ok)
    }
    const onAnswer = (_event, answered, ok) => { if (answered === token) finish(ok) }
    const timer = setTimeout(() => finish(false), 5000)
    ipcMain.on('saved-now', onAnswer)
    win.webContents.send('save-now', token)
  })
}

// -- menu ------------------------------------------------------------------
function setTheme(theme) {
  setSetting('theme', theme)
  nativeTheme.themeSource = theme
}

function buildMenu() {
  const names = new Intl.DisplayNames(['en'], { type: 'language' })
  const label = (code) => { try { return names.of(code) } catch { return code } }
  const languages = session.defaultSession.availableSpellCheckerLanguages
    .map((code) => ({ code, label: label(code) })).sort((a, b) => a.label.localeCompare(b.label))
  const active = session.defaultSession.getSpellCheckerLanguages()

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {
      label: 'File',
      submenu: [
        { label: 'New chapter', accelerator: 'CmdOrCtrl+N', click: () => command('new-chapter') },
        { type: 'separator' },
        { label: 'Import…', accelerator: 'CmdOrCtrl+O', click: importFiles },
        { label: 'Export…', accelerator: 'CmdOrCtrl+E', click: () => command('export') },
        { type: 'separator' },
        {
          label: 'Back up now',
          click: async () => {
            await askWindowToSave()
            const made = backup({ force: true })
            if (made) command('toast', 'Backup made')
          },
        },
        { label: 'Open backup folder', click: () => { fs.mkdirSync(settings.backupDir, { recursive: true }); shell.openPath(settings.backupDir) } },
        { label: 'Open the folder with Word files', click: async () => { await askWindowToSave(); await copyToWord(); fs.mkdirSync(wordFolder(), { recursive: true }); shell.openPath(wordFolder()) } },
        { label: 'Change the folder for Word files…', click: chooseWordFolder },
        { label: 'Change backup folder…', click: chooseBackupFolder },
        { label: 'Restore from a backup…', click: restoreBackup },
        { type: 'separator' },
        { label: 'Check for updates…', click: () => updates.check() },
        { type: 'separator' },
        { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: () => win.close() },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { label: 'Undo', accelerator: 'CmdOrCtrl+Z', registerAccelerator: false, click: () => command('undo') },
        { label: 'Redo', accelerator: 'CmdOrCtrl+Y', registerAccelerator: false, click: () => command('redo') },
        { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle', label: 'Paste without formatting' },
        { type: 'separator' },
        { label: 'Find', accelerator: 'CmdOrCtrl+F', click: () => command('find') },
        { label: 'Comment', accelerator: 'CmdOrCtrl+Shift+M', click: () => command('comment') },
        { label: 'Show or hide resolved comments', click: () => command('resolved-comments') },
        { label: 'Older versions of this chapter', accelerator: 'CmdOrCtrl+H', click: () => command('versions') },
        { label: 'Deleted chapters', click: () => command('bin') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Sidebar', accelerator: 'F9', click: () => command('toggle-sidebar') },
        { label: 'Corkboard', accelerator: 'CmdOrCtrl+Shift+B', click: () => command('board') },
        { label: 'Characters', accelerator: 'CmdOrCtrl+Shift+H', click: () => command('characters') },
        { label: 'Side by side', accelerator: 'F8', click: () => command('split') },
        { label: 'Full screen', accelerator: 'F11', click: () => win.setFullScreen(!win.isFullScreen()) },
        { type: 'separator' },
{ label: 'Larger page', accelerator: 'CmdOrCtrl+=', click: () => command('zoom-in') }, { label: 'Larger page', accelerator: 'CmdOrCtrl+Plus', visible: false, click: () => command('zoom-in') },
        { label: 'Smaller page', accelerator: 'CmdOrCtrl+-', click: () => command('zoom-out') }, { label: 'Page at 100%', accelerator: 'CmdOrCtrl+0', click: () => command('zoom-reset') },
        { type: 'separator' },
        ...[['system', 'App colours: match Windows'], ['light', 'App colours: light'], ['dark', 'App colours: dark']].map(([value, text]) => ({
          label: text, type: 'radio', checked: settings.theme === value, click: () => setTheme(value),
        })),
      ],
    },
    {
      label: 'Spelling',
      submenu: languages.map(({ code, label: text }) => ({
        label: text, type: 'checkbox', checked: active.includes(code),
        click: (item) => {
          const now = session.defaultSession.getSpellCheckerLanguages()
          session.defaultSession.setSpellCheckerLanguages(item.checked ? [...now, code] : now.filter((c) => c !== code))
        },
      })),
    },
  ]))
}

function contextMenu(_event, params) {
  if (!params.isEditable && !params.selectionText) return
  const items = []
  if (params.misspelledWord) {
    for (const word of params.dictionarySuggestions.slice(0, 5)) items.push({ label: word, click: () => win.webContents.replaceMisspelling(word) })
    if (!items.length) items.push({ label: 'No suggestions', enabled: false })
    items.push({ label: 'Add to dictionary', click: () => session.defaultSession.addWordToSpellCheckerDictionary(params.misspelledWord) }, { type: 'separator' })
  }
  items.push({ role: 'cut', enabled: params.editFlags.canCut }, { role: 'copy', enabled: params.editFlags.canCopy }, { role: 'paste', enabled: params.editFlags.canPaste }, { role: 'pasteAndMatchStyle', label: 'Paste without formatting', enabled: params.editFlags.canPaste })
  if (params.isEditable && ['none', undefined].includes(params.formControlType)) { // the text of a chapter, not a title or a search field
    const at = { x: params.x, y: params.y }
    items.push({ type: 'separator' },
      { label: 'Split: start a new chapter at this paragraph', click: () => command('split-here', at) },
      { label: 'Join with this character’s previous chapter', click: () => command('join-previous', at) },
      { label: 'Find “Chapter 1” lines and split there…', click: () => command('find-chapters', at) })
  }
  Menu.buildFromTemplate(items).popup({ window: win })
}

// -- window ----------------------------------------------------------------
const titleBar = () => ({ color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#a9a9b2' : '#5c5c66', height: 40 })

/** Where the window was last time, unless that screen is no longer connected. */
function savedBounds() {
  const b = settings.bounds
  if (!b) return {}
  const { workArea: a } = screen.getDisplayMatching(b)
  const seen = Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x) > 100 && b.y >= a.y - 20 && b.y < a.y + a.height - 60
  return seen ? b : { width: b.width, height: b.height }
}

/** An app that fails without a word is the worst kind. Say what happened, and keep a note of it. */
function cannotStart(error) {
  const log = path.join(DATA, 'error.log')
  try { fs.appendFileSync(log, `${new Date().toISOString()} ${app.getVersion()} ${error?.stack ?? error}\n`) } catch { /* the message below is enough */ }
  dialog.showErrorBox('Braid could not start', `Your writing has not been changed. It is in:\n${DATA}\n\n${error?.message ?? error}\n\nDetails: ${log}`)
  app.exit(1)
}

function showWindow() {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createWindow() {
  win = new BrowserWindow({
    width: 1200, height: 820, minWidth: 560, minHeight: 420, ...savedBounds(),
    show: false, title: 'Braid',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#101012' : '#e9e9ec',
    titleBarStyle: 'hidden', titleBarOverlay: titleBar(),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  })
  win.webContents.on('did-finish-load', () => win.webContents.setZoomLevel(0)) // earlier versions zoomed the whole window
  win.webContents.on('did-finish-load', () => updates.resend())
  win.once('ready-to-show', () => win.show())
  setTimeout(() => { if (win && !win.isVisible()) win.show() }, 8000) // never stay invisible
  win.webContents.once('did-fail-load', (_event, _code, reason) => cannotStart(new Error(`The window did not load: ${reason}`)))
  win.webContents.on('preload-error', (_event, _file, error) => cannotStart(error))
  win.webContents.on('context-menu', contextMenu)
  // The window shows our own page and nothing else.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.on('enter-full-screen', () => command('full-screen', true))
  win.on('leave-full-screen', () => command('full-screen', false))

  win.on('close', async (event) => {
    if (closing) return
    event.preventDefault()
    closing = true
    const saved = await askWindowToSave()
    if (!saved) {
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning', buttons: ['Keep Braid open', 'Close anyway'], defaultId: 0, cancelId: 0,
        message: 'Your latest changes could not be saved.', detail: 'If you close now, they are lost. Copy the text somewhere else first.',
      })
      if (response === 0) { closing = false; return }
    }
    if (!win.isFullScreen()) setSetting('bounds', win.getNormalBounds())
    backup()
    win.hide() // everything is saved; the Word files can take a second
    const problem = await finishCopies()
    if (problem) await dialog.showMessageBox({ type: 'info', message: problem, detail: 'Your text is safe in Braid. The Word file is updated the next time you open Braid.' })
    win.destroy()
  })
  win.on('closed', () => { win = null })
  win.webContents.on('render-process-gone', () => { if (win && !closing) win.reload() })
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}

// -- start -----------------------------------------------------------------
// Two copies of the app writing to one file would overwrite each other's work.
const RUNNING = path.join(DATA, 'running.json') // which copy is open now
const me = { version: app.getVersion(), exe: process.execPath }
if (!app.requestSingleInstanceLock()) {
  // The open copy comes to the front by itself. But if that is another version, say so:
  // otherwise it looks as if the one you just installed does nothing.
  let other = null
  try { other = JSON.parse(fs.readFileSync(RUNNING, 'utf8')) } catch { /* versions before 0.7.0 leave no note */ }
  if (other?.version !== me.version || other?.exe !== me.exe) {
    dialog.showErrorBox('Another version of Braid is open', `Close ${other ? `Braid ${other.version}` : 'the older Braid window'} first, then open this one (${me.version}) again.\n\nIf you cannot find its window, end “Braid” or “Electron” in Task Manager (Ctrl+Shift+Esc).`)
  }
  app.exit()
} else {
  try { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(RUNNING, JSON.stringify(me)) } catch { /* only a note */ }
  app.on('quit', () => fs.rmSync(RUNNING, { force: true }))
  app.on('second-instance', showWindow)
  app.whenReady().then(async () => {
    nativeTheme.themeSource = settings.theme
    if (!(await openStore())) return app.quit()
    updates = setUpUpdates({
      tell: (state) => command('update', state),
      leave: async () => {
        win.setEnabled(false) // or the last letters typed after saving would be lost
        if (!(await askWindowToSave())) { win.setEnabled(true); return false }
        if (!win.isFullScreen()) setSetting('bounds', win.getNormalBounds())
        backup({ force: true })
        await finishCopies()
        closing = true
        return true
      },
    })
    buildMenu()
    createWindow()
    nativeTheme.on('updated', () => { if (process.platform !== 'darwin') win?.setTitleBarOverlay?.(titleBar()) })
    backup()
    setTimeout(copyToWord, 4000)
    setInterval(() => { if (!saveIsFailing) { backup(); void copyToWord() } }, BACKUP_EVERY)
  }).catch(cannotStart)
  app.on('window-all-closed', () => { try { store?.close() } finally { app.quit() } })
}
