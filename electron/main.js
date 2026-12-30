// The main process: owns the window, the menu, the novel's file and the backups.
const { app, powerMonitor, BrowserWindow, Menu, ipcMain, dialog, screen, shell, nativeTheme, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { Store } = require('./store')
const { makeBackup, swapIn } = require('./backup')
const { readForImport, EXTENSIONS } = require('./importing')
const { help, helpersDone } = require('./helping')
const { Projects } = require('./projects')
const { moveFile } = require('./move')
const { foldersOf } = require('./folders')
const { setUpUpdates } = require('./updating')
const { collect, toDocx, toEpub, toPrintHtml } = require('./exporting')

// Tests point this somewhere else so they never touch a real novel.
if (process.env.BRAID_DATA) app.setPath('userData', process.env.BRAID_DATA)

const DATA = app.getPath('userData')
const projects = new Projects(DATA)
const SETTINGS = path.join(DATA, 'settings.json')
const BACKUP_EVERY = 15 * 60_000

let win = null
let store = null // the open project's database, or null on the start page
let project = null // { id, name, folder, settings }
let closing = false
let updates = null
let saveIsFailing = false

// -- settings --------------------------------------------------------------
const settings = {
  theme: 'system',
  sidebar: true,
  bounds: null,
  backupDir: process.env.BRAID_DATA ? path.join(DATA, 'Backups') : path.join(app.getPath('documents'), 'Braid backups'),
  wordDir: process.env.BRAID_DATA ? path.join(DATA, 'Word files') : path.join(app.getPath('documents'), 'Braid Word files'),
}
try { Object.assign(settings, JSON.parse(fs.readFileSync(SETTINGS, 'utf8'))) } catch { /* first run, or unreadable: use the defaults */ }
function setSetting(key, value) {
  settings[key] = value
  writeSettings(SETTINGS, settings)
}
/** Settings are never worth stopping for: when the file is refused, Braid goes on, and it is written the next time. */
function writeSettings(file, values) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file + '.tmp', JSON.stringify(values, null, 2))
    moveFile(file + '.tmp', file)
  } catch (error) { note(`Settings: ${error.message}`) }
}

// Some settings belong to one book: which chapters were open, which order, how it was exported.
const OF_PROJECT = ['panes', 'order', 'export']
function setProjectSetting(key, value) {
  if (!project) return
  project.settings[key] = value
  writeSettings(path.join(projects.dir(project.id), 'settings.json'), project.settings)
}
const foldersFor = (p) => foldersOf(p, settings)
/** Whether there are files under this name already, for example of a project that was deleted. Those must not get mixed up. */
const folderUsed = (folder, saveDir) => Object.values(foldersFor({ folder, saveDir })).some((dir) => fs.existsSync(dir))
const backupFolder = () => foldersFor(project).backups
const wordFolder = () => foldersFor(project).words

// -- backups ---------------------------------------------------------------
let backupWarned = false
/** Answers with the new backup, or null when there was nothing to back up or it failed. */
async function backup(options) {
  if (!store) return null
  const { id } = project, dir = backupFolder()
  try {
    projects.count(id, store)
    const made = await help('backup', store.file, { dir, ...options })
    backupWarned = false
    noteBackup(id, null)
    return made
  } catch (error) {
    console.error('Backup failed:', error)
    noteBackup(id, error.message)
    if (!backupWarned && win && !closing) {
      backupWarned = true
      dialog.showMessageBox(win, {
        type: 'warning', message: 'Braid could not make a backup.',
        detail: `Your writing is still being saved, but the backup folder could not be used:\n${dir}\n\n${error.message}\n\nYou can choose another folder with “Choose save folder…” in the File menu, or on the first page.`,
      })
    }
    return null
  }
}
/** Remembers whether the last backup worked, for the card on the start page. */
function noteBackup(id, problem) {
  try { if ((projects.read(id).backupProblem ?? null) !== problem) { projects.write(id, { backupProblem: problem ?? undefined }); command('projects') } } catch { /* the project may be gone by now */ }
}

// -- the save folder ---------------------------------------------------------
/** One place for a project's backups and Word files. New projects start there too. Answers with what went wrong, or null. */
async function chooseSaveFolder(id) {
  const found = projects.list().find((p) => p.id === id)
  if (!found) return null
  const { canceled, filePaths: [saveDir] } = await dialog.showOpenDialog(win, { title: `Choose a save folder for “${found.name}”`, buttonLabel: 'Save here', properties: ['openDirectory', 'createDirectory'], defaultPath: found.saveDir ?? settings.saveDir ?? app.getPath('documents') })
  if (canceled || !saveDir || saveDir === found.saveDir) return null
  const inside = path.relative(DATA, saveDir)
  if (!inside || !(inside.startsWith('..') || path.isAbsolute(inside))) return 'That folder belongs to Braid itself. Please choose another one, for example in OneDrive.'
  const now = foldersFor(found), next = foldersFor({ ...found, saveDir })
  command('save-folder')
  try {
    // First see whether Braid may write there, and take the backups along. Until that worked, nothing changes.
    await help('move', null, { dir: next.home, from: now.backups, to: next.backups }, 10 * 60_000)
  } catch (error) {
    note(`Save folder: ${error.message}`)
    return `Braid cannot save in ${saveDir}, so nothing was changed. If Windows or a security program protects that folder, allow Braid there. (${error.message})`
  }
  projects.write(id, { saveDir })
  setSetting('saveDir', saveDir)
  let problem = null
  if (project?.id === id) { project.saveDir = saveDir; if (!(await backup({ force: true }))) problem = 'The backup could not be written.' }
  else await help('backup', projects.database(id), { dir: next.backups, force: true }).then(() => noteBackup(id, null), (error) => { noteBackup(id, error.message); problem = error.message })
  problem = (await copyToWord(id)) ?? problem
  return problem && `The save folder is ${saveDir} now, but not everything could be written yet. ${problem}`
}

// -- a Word file for every character -------------------------------------------
const LONG = 10 * 60_000 // a file is often held for a moment; only after this long is it worth mentioning
const PATIENCE = process.env.BRAID_DATA ? 4000 : 20_000
let copying = Promise.resolve()
let copyAgain = null
const behind = new Set() // the projects whose Word files are not up to date
const told = new Set() // said once for each project
const note = (text) => fs.appendFile(path.join(DATA, 'error.log'), `${new Date().toISOString()} ${app.getVersion()} ${text}\n`, () => {})
/**
 * Brings the Word files of a project up to date, also after it was closed. Answers with null,
 * or else with what is wrong. Nobody has to act on that: it is tried again every minute.
 */
function copyToWord(id = project?.id) {
  return (copying = copying.then(() => copyFiles(id)).catch((error) => { console.error('Word files failed:', error); return error.message }))
}
async function copyFiles(id) {
  const found = id && projects.list().find((p) => p.id === id)
  if (!found) { behind.delete(id); return null }
  let problem = null, why = ''
  try {
    const { order } = projects.settings(id)
    const result = await help('copies', projects.database(id), { dir: foldersFor(found).words, list: path.join(projects.dir(id), 'word-files.json'), orderId: order })
    // Only Word's own mark shows who has a file open. Otherwise all that is known is that Windows refused.
    const { blocked, open } = result, names = blocked.join(' and ')
    if (blocked.length) problem = open.length === blocked.length ? `${names} ${open.length > 1 ? 'are' : 'is'} open in Word or a similar program, so Braid cannot update ${open.length > 1 ? 'them' : 'it'} now.`
      : `Windows does not let Braid update ${names} right now (${[...new Set(result.why.map((w) => w.split(' ')[0]))].join(', ')}).`
    why = result.why.join(', ')
  } catch (error) { problem = `The Word files could not be updated: ${error.message}`; why = error.message }
  const since = projects.read(id).wordBehind
  if (!problem) {
    behind.delete(id); told.delete(id)
    if (since) { projects.write(id, { wordBehind: undefined }); note('Word files: up to date again') }
    return null
  }
  if (!since) projects.write(id, { wordBehind: Date.now() })
  if (!behind.has(id)) note(`Word files: ${why}`)
  behind.add(id)
  clearTimeout(copyAgain)
  if (!closing) copyAgain = setTimeout(() => { for (const late of behind) void copyToWord(late) }, 60_000)
  if (since && Date.now() - since > LONG && !told.has(id) && project?.id === id && !closing) { told.add(id); command('toast', `${problem} Your text is safe in Braid, and it keeps trying.`) }
  return problem
}
/**
 * For closing Braid: the last backup and Word files, but a folder that does not answer holds
 * nobody up for long. Everything is in the novel's own file already.
 */
async function finishFiles(options) {
  const files = Promise.all([backup(options), copyToWord()])
  await Promise.race([files, new Promise((r) => setTimeout(r, PATIENCE))])
  await helpersDone(0) // whatever is still going on now is stopped
  clearTimeout(copyAgain)
}

async function openFolder(folder) {
  try { await fs.promises.mkdir(folder, { recursive: true }) } catch { /* then Windows says what is wrong with it */ }
  shell.openPath(folder)
}

async function pickBackup(parent) {
  const options = { title: 'Choose a backup', defaultPath: await fs.promises.access(backupFolder()).then(() => backupFolder(), () => undefined), properties: ['openFile'], filters: [{ name: 'Braid backup', extensions: ['braid'] }] }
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
  if (!(await backup({ force: true }))) return void dialog.showErrorBox('Nothing was replaced', 'The current novel could not be backed up first.')
  // The folder may be slow, so bring the backup over before anything is closed.
  const { id } = project, local = path.join(projects.dir(id), 'chosen.braid')
  try { await fs.promises.copyFile(file, local) } catch (error) { return void dialog.showErrorBox('That backup could not be read', `Nothing was replaced.\n\n${error.message}`) }
  win.setEnabled(false) // from here on, nothing typed may end up in the restored novel
  try {
    if (!(await askWindowToSave())) return void dialog.showErrorBox('Nothing was replaced', 'Your latest changes could not be saved first.')
    await helpersDone(5000)
    store.close()
    store = null
    try { swapIn(local, projects.database(id)) } catch (error) { dialog.showErrorBox('That backup could not be used', `Nothing was replaced.\n\n${error.message}`) }
    // Opened like any other project, so if anything is wrong with the file, that is said and can be repaired.
    await openProject(id).catch((error) => dialog.showErrorBox('The project could not be opened', error.message))
    win.reload()
  } finally {
    fs.rmSync(local, { force: true })
    win.setEnabled(true)
    win.focus()
  }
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
  try { await fs.promises.writeFile(filePath, data) } catch (error) {
    throw new Error(['EBUSY', 'EPERM'].includes(error.code) ? 'That file is open in another program. Close it and try again.' : error.message)
  }
  setSetting('exportDir', path.dirname(filePath))
  return path.basename(filePath)
}

// -- opening and leaving a project ----------------------------------------------
async function openProject(id) {
  if (store) throw new Error('Another project is still open.')
  const found = projects.list().find((p) => p.id === id)
  if (!found) throw new Error('That project is no longer there.')
  project = { id, name: found.name, folder: found.folder, saveDir: found.saveDir, settings: {} }
  project.settings = projects.settings(id)
  const file = projects.database(id)
  for (;;) {
    try {
      store = new Store(file)
      break
    } catch (error) {
      // Never start over with an empty novel here: that would look like everything was lost.
      const { response } = await dialog.showMessageBox(win, {
        type: 'error', buttons: ['Restore a backup…', 'Show the files', 'Cancel'], defaultId: 0, cancelId: 2,
        message: `Braid could not open “${project.name}”.`, detail: `${error.message}\n\nNothing has been changed. The file is:\n${file}`,
      })
      if (response === 1) shell.showItemInFolder(file)
      const chosen = response === 0 ? await pickBackup(win) : null
      if (response !== 0) { project = null; buildMenu(); return false }
      if (!chosen) continue
      try { swapIn(chosen, file) } catch (e) { dialog.showErrorBox('That backup could not be used', e.message) }
    }
  }
  try { store.renewColours() } catch (error) { console.error('The colours stay as they were:', error.message) }
  try { projects.write(id, { openedAt: Date.now() }) } catch (error) { note(`Project: ${error.message}`) }
  backup()
  setTimeout(() => copyToWord(), 4000)
  buildMenu()
  return true
}
/** Everything is saved before the project closes; the backup and Word files follow by themselves. False: it stays open. */
async function leaveProject() {
  if (!store) return true
  if (!(await askWindowToSave())) { dialog.showErrorBox('The project is still open', 'Your latest changes could not be saved, so Braid did not close it.'); return false }
  void backup()
  void copyToWord()
  store.close()
  store = null
  project = null
  buildMenu()
  return true
}
let leaving = false
async function showProjects() {
  if (!store || leaving || closing) return
  leaving = true
  win.setEnabled(false) // or the last letters typed after saving would be lost
  try { if (await leaveProject()) win.reload() } finally { leaving = false; win.setEnabled(true); win.focus() }
}
// Braid opens where you left off. After that, the arrow back leads to the start page.
let started = false
ipcMain.handle('open-recent', async () => {
  const [recent] = projects.list()
  if (started || store || !recent) return
  started = true
  await openProject(recent.id)
})

ipcMain.handle('projects', () => projects.list().map((p) => {
  let about = {}
  try { about = projects.read(p.id) } catch { /* then there is nothing to report */ }
  const late = about.wordBehind && Date.now() - about.wordBehind > LONG
  return { ...p, folders: foldersFor(p), problem: about.backupProblem ? `The last backup could not be written here. ${about.backupProblem}` : late ? 'The Word files here could not be updated lately. Braid keeps trying.' : null }
}))
ipcMain.handle('choose-save-folder', (_event, id) => chooseSaveFolder(id))
ipcMain.handle('open-project-folder', (_event, id, which) => {
  const found = projects.list().find((p) => p.id === id)
  if (found && ['home', 'backups', 'words'].includes(which)) return openFolder(foldersFor(found)[which])
})
ipcMain.handle('open-project', (_event, id) => openProject(id))
ipcMain.handle('create-project', (_event, name) => projects.create(name, settings.saveDir, folderUsed))
ipcMain.on('show-projects', showProjects)
ipcMain.handle('rename-project', async (_event, id, name) => {
  const clean = String(name).trim()
  const was = projects.list().find((p) => p.id === id)
  if (!clean || !was || store) return
  await helpersDone(5000) // the last backup may still be on its way
  projects.write(id, { name: clean, folder: was.folder })
  // The folders with backups and Word files follow, if nothing in them is in use.
  const folder = projects.freeFolder(clean, id, (name) => name.toLowerCase() !== was.folder.toLowerCase() && folderUsed(name, was.saveDir))
  const [before, after] = [foldersFor(was), foldersFor({ ...was, folder })]
  const moves = ['backups', 'words'].map((which) => [before[which], after[which]]).filter(([from]) => fs.existsSync(from))
  if (folder === was.folder || moves.some(([from, to]) => fs.existsSync(to) && from.toLowerCase() !== to.toLowerCase())) return
  const done = []
  try {
    for (const move of moves) { await fs.promises.mkdir(path.dirname(move[1]), { recursive: true }); await fs.promises.rename(...move); done.push(move) }
    if (before.home) await fs.promises.rmdir(before.home).catch(() => {}) // only if nothing of yours is in it
    const list = path.join(projects.dir(id), 'word-files.json')
    if (fs.existsSync(list)) fs.writeFileSync(list, JSON.stringify({ ...JSON.parse(fs.readFileSync(list, 'utf8')), dir: after.words }))
    projects.write(id, { folder })
  } catch (error) {
    console.error('The folders keep their old name:', error.message)
    for (const [from, to] of done.reverse()) try { await fs.promises.rename(to, from) } catch { /* then a new folder is made */ }
  }
})
ipcMain.handle('delete-project', async (_event, id) => {
  const found = projects.list().find((p) => p.id === id)
  if (!found || store) return
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning', buttons: ['Move to Recycle Bin', 'Cancel'], defaultId: 1, cancelId: 1,
    message: `Delete “${found.name}”?`, detail: 'The whole project goes to the Recycle Bin. Its backups and Word files stay where they are.',
  })
  if (response !== 0) return
  await helpersDone(5000)
  await shell.trashItem(projects.dir(id))
})

// -- talking to the window -------------------------------------------------
const ALLOWED = new Set([
  'overview', 'content', 'createChapter', 'importChapters', 'updateChapter', 'saveContent', 'deleteChapter', 'restoreChapter',
  'snapshot', 'versions', 'versionContent', 'setFormat', 'saveComment', 'resolveComment', 'deleteComment', 'splitChapter', 'joinChapters', 'undoRearrange', 'createLink', 'setLinkNote', 'deleteLink', 'createCharacter', 'renameCharacter', 'updateCharacter', 'picture', 'deleteCharacter',
  'arrange', 'undoArrange', 'createOrder', 'renameOrder', 'deleteOrder',
])
ipcMain.handle('store', (_event, method, args) => {
  if (!ALLOWED.has(method)) throw new Error('Unknown request: ' + method)
  if (!store) throw new Error('No project is open.')
  return store[method](...args)
})
ipcMain.handle('settings', () => ({ ...settings, ...project?.settings, version: app.getVersion(), project: project && { id: project.id, name: project.name } }))
ipcMain.handle('set-setting', (_event, key, value) => {
  if (OF_PROJECT.includes(key)) setProjectSetting(key, value)
  else if (['sidebar', 'zoom', 'page', 'chartBy'].includes(key)) setSetting(key, value)
})
ipcMain.on('toggle-full-screen', () => win.setFullScreen(!win.isFullScreen()))
ipcMain.on('save-failed', (_event, failed) => { saveIsFailing = failed })
ipcMain.on('update', () => updates.install())
// The top bar draws the menus itself, next to the window's own buttons.
const KEYS = { cut: 'Ctrl+X', copy: 'Ctrl+C', paste: 'Ctrl+V', pasteandmatchstyle: 'Ctrl+Shift+V' }
const keysOf = (item) => KEYS[item.role?.toLowerCase()] ?? item.accelerator?.replace('CmdOrCtrl', 'Ctrl').replace('+=', '++') ?? ''
ipcMain.handle('menus', () => {
  if (languagesChanged) buildMenu()
  return Menu.getApplicationMenu().items.map(({ label, submenu }) => ({
    label,
    entries: submenu.items.map((item, index) => ({ index, type: item.type, label: item.label.replace('&', ''), keys: keysOf(item), enabled: item.enabled, checked: item.checked, visible: item.visible })).filter((e) => e.visible),
  }))
})
ipcMain.on('run-menu', (_event, menu, index) => {
  const item = Menu.getApplicationMenu().items[menu]?.submenu.items[index]
  if (item?.enabled) item.click({}, win, win.webContents)
})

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

// The languages in use come first. The order only changes when the menu opens again, so nothing jumps while you choose.
function languageItems() {
  const names = new Intl.DisplayNames(['en'], { type: 'language' })
  const { defaultSession } = session
  const on = defaultSession.getSpellCheckerLanguages()
  const items = defaultSession.availableSpellCheckerLanguages.map((code) => {
    let label = code
    try { label = names.of(code) } catch { /* a code it does not know */ }
    return { label, type: 'checkbox', checked: on.includes(code), always: true, click: () => toggleLanguage(code) }
  }).sort((a, b) => a.label.localeCompare(b.label))
  const used = items.filter((i) => i.checked)
  return [...used, ...(used.length ? [{ type: 'separator' }] : []), ...items.filter((i) => !i.checked)]
}
let languagesChanged = false
function toggleLanguage(code) {
  const { defaultSession } = session
  const now = defaultSession.getSpellCheckerLanguages()
  defaultSession.setSpellCheckerLanguages(now.includes(code) ? now.filter((c) => c !== code) : [...now, code])
  languagesChanged = true
}
function buildMenu() {
  languagesChanged = false
  const template = [
    {
      label: 'File',
      submenu: [
        { label: 'All projects', accelerator: 'CmdOrCtrl+Shift+P', click: showProjects },
        { type: 'separator' },
        { label: 'New chapter', accelerator: 'CmdOrCtrl+N', click: () => command('new-chapter') },
        { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => command('save') },
        { type: 'separator' },
        { label: 'Import…', accelerator: 'CmdOrCtrl+O', click: importFiles },
        { label: 'Export…', accelerator: 'CmdOrCtrl+E', click: () => command('export') },
        { type: 'separator' },
        {
          label: 'Back up now',
          click: async () => {
            await askWindowToSave()
            const made = await backup({ force: true })
            if (made) command('toast', 'Backup made')
          },
        },
        { label: 'Open backup folder', click: () => openFolder(backupFolder()) },
        { label: 'Open the folder with Word files', click: async () => { await askWindowToSave(); const problem = await copyToWord(); if (problem) command('toast', problem); await openFolder(wordFolder()) } },
        { label: 'Choose save folder…', click: async () => { const was = project.saveDir; const problem = await chooseSaveFolder(project.id); if (problem) dialog.showMessageBox(win, { type: 'warning', message: 'The save folder', detail: problem }); else if (project?.saveDir !== was) command('toast', 'Your backups and Word files are in the new folder. The old ones are still in the old place.') } },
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
        { label: 'Split chapter at the cursor', accelerator: 'CmdOrCtrl+Enter', registerAccelerator: false, click: () => command('split-cursor') },
        { label: 'Split with the scissors', click: () => command('scissors') },
        { label: 'Split at “Chapter” lines…', click: () => command('find-chapters') },
        { label: 'Older versions of this chapter', accelerator: 'CmdOrCtrl+H', click: () => command('versions') },
        { label: 'Deleted chapters', click: () => command('bin') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Sidebar', accelerator: 'F9', click: () => command('toggle-sidebar') },
        { label: 'Outline', accelerator: 'CmdOrCtrl+Shift+B', click: () => command('board') },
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
    { label: 'Spelling', submenu: languageItems() },
  ]
  // On the start page, only what makes sense without a book.
  const general = /^(Check for updates|Quit|Full screen|App colours)/
  if (!store) for (const menu of template) for (const item of menu.submenu) if (item.label && !item.always && !general.test(item.label)) item.enabled = false
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function contextMenu(_event, params) {
  if (!params.isEditable && !params.selectionText) return
  const items = []
  if (params.misspelledWord) {
    for (const word of params.dictionarySuggestions.slice(0, 5)) items.push({ label: word, click: () => win.webContents.replaceMisspelling(word) })
    if (!items.length) items.push({ label: 'No suggestions', enabled: false })
    items.push({ label: 'Add to dictionary', click: () => session.defaultSession.addWordToSpellCheckerDictionary(params.misspelledWord) }, { type: 'separator' })
  }
  const at = { x: params.x, y: params.y }
  const inChapter = params.isEditable && ['none', undefined].includes(params.formControlType) // not a title or a search field
  if (inChapter) items.push({ label: 'Comment', accelerator: 'CmdOrCtrl+Shift+M', registerAccelerator: false, click: () => command('comment-here', at) }, { type: 'separator' })
  items.push({ role: 'cut', enabled: params.editFlags.canCut }, { role: 'copy', enabled: params.editFlags.canCopy }, { role: 'paste', enabled: params.editFlags.canPaste }, { role: 'pasteAndMatchStyle', label: 'Paste without formatting', enabled: params.editFlags.canPaste })
  if (inChapter) items.push({ type: 'separator' }, { label: 'Split chapter here', accelerator: 'CmdOrCtrl+Enter', registerAccelerator: false, click: () => command('split-here', at) })
  Menu.buildFromTemplate(items).popup({ window: win })
}

// -- window ----------------------------------------------------------------
const titleBar = () => ({ color: '#00000000', symbolColor: nativeTheme.shouldUseDarkColors ? '#a9a9b2' : '#5c5c66', height: 33 })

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

/** If the window froze after all, leave a note of when and for how long. */
function watchForFreezes() {
  let last = Date.now()
  powerMonitor.on('resume', () => { last = Date.now() })
  setInterval(() => {
    const stuck = Date.now() - last - 1000
    last = Date.now()
    if (stuck > 3000 && stuck < 3_600_000) fs.appendFile(path.join(DATA, 'error.log'), `${new Date().toISOString()} ${app.getVersion()} did not respond for ${Math.round(stuck / 1000)} s\n`, () => {})
  }, 1000)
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
    const saved = !store || (await askWindowToSave())
    if (!saved) {
      const { response } = await dialog.showMessageBox(win, {
        type: 'warning', buttons: ['Keep Braid open', 'Close anyway'], defaultId: 0, cancelId: 0,
        message: 'Your latest changes could not be saved.', detail: 'If you close now, they are lost. Copy the text somewhere else first.',
      })
      if (response === 0) { closing = false; return }
    }
    if (!win.isFullScreen()) setSetting('bounds', win.getNormalBounds())
    win.hide() // everything is saved; the backup and the Word files can take a second
    await finishFiles().catch((error) => note(`While closing: ${error.message}`))
    win.destroy()
  })
  win.on('closed', () => { win = null })
  win.webContents.on('did-finish-load', () => { saveIsFailing = false }) // a fresh page has nothing unsaved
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
    // Braid needs no camera, microphone, location or notifications, so nothing gets them.
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))
    session.defaultSession.setPermissionCheckHandler(() => false)
    fs.mkdirSync(DATA, { recursive: true })
    // The novel of an older Braid becomes the first project.
    const { panes, order, export: exporting, ...rest } = settings
    const old = path.join(DATA, 'novel.db')
    const safe = fs.existsSync(old) && (await help('backup', old, { dir: settings.backupDir, force: true }, 30_000).catch((error) => console.error('Backup before moving:', error.message)))
    projects.adopt({ settings, backup: (novel) => safe || makeBackup(novel, path.join(DATA, 'Backups'), { force: true }) }) // that folder is always on this computer
    projects.tidyAll()
    if (panes !== undefined || order !== undefined || exporting !== undefined) { for (const key of OF_PROJECT) delete settings[key]; setSetting('theme', rest.theme) }
    updates = setUpUpdates({
      tell: (state) => command('update', state),
      note, data: DATA,
      prepare: async () => {
        if (store && !(await askWindowToSave())) return false
        await Promise.race([Promise.all([backup({ force: true }), copyToWord()]), new Promise((r) => setTimeout(r, PATIENCE))])
        return true
      },
      leave: async () => {
        win.setEnabled(false) // or the last letters typed after saving would be lost
        if (store && !(await askWindowToSave())) { win.setEnabled(true); return false }
        if (!win.isFullScreen()) setSetting('bounds', win.getNormalBounds())
        closing = true
        return true
      },
      back: () => { closing = false; win.setEnabled(true); showWindow() },
    })
    buildMenu()
    createWindow()
    nativeTheme.on('updated', () => { if (process.platform !== 'darwin') win?.setTitleBarOverlay?.(titleBar()) })
    watchForFreezes()
    setInterval(() => { if (!saveIsFailing) { void backup(); void copyToWord() } }, BACKUP_EVERY)
  }).catch(cannotStart)
  app.on('window-all-closed', () => { try { store?.close() } finally { app.quit() } })
}
