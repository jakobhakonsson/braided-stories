// The main process: the half of Braid that may touch your files. It opens the window, keeps the
// one connection to the novel, and decides when backups and Word files are made. The window
// (everything in src/) is a web page, and has to ask for whatever it needs.
//
// In this file, from top to bottom:
//   settings            what Braid remembers about itself and about each project
//   backups             making one, and saying so when it fails
//   the save folder     where backups and Word files go
//   Word files          one for each character, always a little behind the novel
//   restoring           putting a backup in the place of the novel
//   projects            opening, leaving, renaming, deleting
//   the window's asks   the list of what the page may request
//   menu, window        what they look like is elsewhere; this is what they do
//   start               the order in which everything begins
//
// One rule runs through all of it: text is saved before anything closes, moves or is replaced,
// and when that fails, nothing closes, moves or is replaced.
const { app, powerMonitor, BrowserWindow, ipcMain, dialog, screen, shell, nativeTheme, session } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { Store } = require('./store')
const { makeBackup, swapIn } = require('./backup')
const { chooseImports, chooseProof, exportBook } = require('./documents')
const { help, helpersDone } = require('./helping')
const { Projects } = require('./projects')
const { moveFile } = require('./move')
const { foldersOf } = require('./folders')
const { setUpUpdates } = require('./updating')
const { setUpMenus } = require('./menu')
const { placeDictionaries, misspelled } = require('./spelling')

// Tests point this somewhere else so they never touch a real novel.
if (process.env.BRAID_DATA) app.setPath('userData', process.env.BRAID_DATA)

const DATA = app.getPath('userData')
const projects = new Projects(DATA)
const SETTINGS = path.join(DATA, 'settings.json')
const BACKUP_EVERY = 15 * 60_000

let win = null // the one window
let store = null // the open project's database, or null on the start page
let project = null // { id, name, folder, settings }
let closing = false // from the moment you close Braid until it is gone
/** Answers a question from the window, and leaves a note if that kept everything else waiting. */
function answer(name, work) {
  ipcMain.handle(name, (event, ...args) => {
    const began = Date.now()
    try {
      return work(event, ...args)
    } finally {
      const s = Math.round((Date.now() - began) / 1000)
      if (s >= 3) note(`${name === 'store' ? args[0] : name} took ${s} s`)
    }
  })
}
let updates = null // checks for and installs new versions, see updating.js
let saveIsFailing = false // the window says so; no backups meanwhile, as they would miss your last words

// -- settings --------------------------------------------------------------
const settings = {
  theme: 'system',
  sidebar: true,
  bounds: null,
  backupDir: process.env.BRAID_DATA ? path.join(DATA, 'Backups') : path.join(app.getPath('documents'), 'Braid backups'),
  wordDir: process.env.BRAID_DATA ? path.join(DATA, 'Word files') : path.join(app.getPath('documents'), 'Braid Word files'),
}
try {
  Object.assign(settings, JSON.parse(fs.readFileSync(SETTINGS, 'utf8')))
} catch {
  /* first run, or unreadable: use the defaults */
}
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
  } catch (error) {
    note(`Settings: ${error.message}`)
  }
}

// Some settings belong to one book: which chapters were open, which order, how it was exported.
const OF_PROJECT = ['panes', 'order', 'export', 'starting']
function setProjectSetting(key, value) {
  if (!project) return
  project.settings[key] = value
  writeSettings(path.join(projects.dir(project.id), 'settings.json'), project.settings)
}
const foldersFor = (p) => foldersOf(p, settings)
/** Whether there are files under this name already, for example of a project that was deleted. Those must not get mixed up. */
const folderUsed = async (folder, saveDir) =>
  (await Promise.all(Object.values(foldersFor({ folder, saveDir })).map(exists))).some((there) => there)
/**
 * Whether something is there, or null when the folder does not answer. For everything outside Braid's
 * own folder: a synced or guarded one can take minutes, and existsSync would freeze the window that long.
 */
function exists(file) {
  const look = fs.promises.access(file).then(
    () => true,
    () => false,
  )
  return Promise.race([look, new Promise((r) => setTimeout(r, 5000, null))])
}
/** A name for a project's folder that no other project has, and no files from before. */
async function freeFolder(name, except, saveDir, own) {
  const taken = new Set()
  for (;;) {
    const folder = projects.freeFolder(name, except, (f) => taken.has(f))
    if (folder.toLowerCase() === own?.toLowerCase() || !(await folderUsed(folder, saveDir))) return { folder, taken }
    taken.add(folder)
  }
}
const backupFolder = () => foldersFor(project).backups
const wordFolder = () => foldersFor(project).words

// -- backups ---------------------------------------------------------------
let backupWarned = false
/** Answers with the new backup, or null when there was nothing to back up or it failed. */
async function backup(options) {
  if (!store) return null
  const { id } = project,
    dir = backupFolder()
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
        type: 'warning',
        message: 'Braid could not make a backup.',
        detail: `Your writing is still being saved, but the backup folder could not be used:\n${dir}\n\n${error.message}\n\nYou can choose another folder with “Choose save folder…” in the File menu, or on the first page.`,
      })
    }
    return null
  }
}
/** Remembers whether the last backup worked, for the card on the start page. */
function noteBackup(id, problem) {
  try {
    if ((projects.read(id).backupProblem ?? null) !== problem) {
      projects.write(id, { backupProblem: problem ?? undefined })
      command('projects')
    }
  } catch {
    /* the project may be gone by now */
  }
}

// -- the save folder ---------------------------------------------------------
/** One place for a project's backups and Word files. New projects start there too. Answers with what went wrong, or null. */
async function chooseSaveFolder(id) {
  const found = projects.list().find((p) => p.id === id)
  if (!found) return null
  const {
    canceled,
    filePaths: [saveDir],
  } = await dialog.showOpenDialog(win, {
    title: `Choose a save folder for “${found.name}”`,
    buttonLabel: 'Save here',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: found.saveDir ?? settings.saveDir ?? app.getPath('documents'),
  })
  if (canceled || !saveDir || saveDir === found.saveDir) return null
  const inside = path.relative(DATA, saveDir)
  if (!inside || !(inside.startsWith('..') || path.isAbsolute(inside)))
    return 'That folder belongs to Braid itself. Please choose another one, for example in OneDrive.'
  const now = foldersFor(found),
    next = foldersFor({ ...found, saveDir })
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
  if (project?.id === id) {
    project.saveDir = saveDir
    if (!(await backup({ force: true }))) problem = 'The backup could not be written.'
  } else
    await help('backup', projects.database(id), { dir: next.backups, force: true }).then(
      () => noteBackup(id, null),
      (error) => {
        noteBackup(id, error.message)
        problem = error.message
      },
    )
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
/** One line in error.log, for finding out afterwards what happened on a computer nobody here can see. */
const note = (text) =>
  fs.appendFile(path.join(DATA, 'error.log'), `${new Date().toISOString()} ${app.getVersion()} ${text}\n`, () => {})
const noteNow = (text) => {
  try {
    fs.appendFileSync(path.join(DATA, 'error.log'), `${new Date().toISOString()} ${app.getVersion()} ${text}\n`)
  } catch {
    /* only a note */
  }
}
/**
 * Brings the Word files of a project up to date, also after it was closed. Answers with null,
 * or else with what is wrong. Nobody has to act on that: it is tried again every minute.
 */
function copyToWord(id = project?.id) {
  return (copying = copying
    .then(() => copyFiles(id))
    .catch((error) => {
      console.error('Word files failed:', error)
      return error.message
    }))
}
async function copyFiles(id) {
  const found = id && projects.list().find((p) => p.id === id)
  if (!found) {
    behind.delete(id)
    return null
  }
  let problem = null,
    why = ''
  try {
    const { order } = projects.settings(id)
    const result = await help('copies', projects.database(id), {
      dir: foldersFor(found).words,
      list: path.join(projects.dir(id), 'word-files.json'),
      orderId: order,
    })
    // Only Word's own mark shows who has a file open. Otherwise all that is known is that Windows refused.
    const { blocked, open } = result,
      names = blocked.join(' and ')
    if (blocked.length)
      problem =
        open.length === blocked.length
          ? `${names} ${open.length > 1 ? 'are' : 'is'} open in Word or a similar program, so Braid cannot update ${open.length > 1 ? 'them' : 'it'} now.`
          : `Windows does not let Braid update ${names} right now (${[...new Set(result.why.map((w) => w.split(' ')[0]))].join(', ')}).`
    why = result.why.join(', ')
  } catch (error) {
    problem = `The Word files could not be updated: ${error.message}`
    why = error.message
  }
  const { wordBehind: since, wordProblem } = projects.read(id)
  if (!problem) {
    behind.delete(id)
    told.delete(id)
    if (since) {
      projects.write(id, { wordBehind: undefined, wordProblem: undefined })
      command('projects')
      note('Word files: up to date again')
    }
    return null
  }
  if (!since || wordProblem !== problem) {
    projects.write(id, { wordBehind: since ?? Date.now(), wordProblem: problem })
    command('projects')
  }
  if (!behind.has(id)) note(`Word files: ${why}`)
  behind.add(id)
  clearTimeout(copyAgain)
  if (!closing)
    copyAgain = setTimeout(() => {
      for (const late of behind) void copyToWord(late)
    }, 60_000)
  if (since && Date.now() - since > LONG && !told.has(id) && project?.id === id && !closing) {
    told.add(id)
    command('toast', `${problem} Your text is safe in Braid, and it keeps trying.`)
  }
  return problem
}
/** Files that could not be written before Braid was closed are tried again, also for a project nobody opens. */
function catchUp() {
  for (const { id } of projects.list())
    try {
      if (projects.read(id).wordBehind) void copyToWord(id)
    } catch {
      /* its card says nothing then */
    }
}
/** For "Try again" on a project's card. The card shows how it went. */
async function tryFiles(id) {
  const found = projects.list().find((p) => p.id === id)
  if (!found || store) return
  if (projects.read(id).backupProblem)
    await help('backup', projects.database(id), { dir: foldersFor(found).backups, force: true }).then(
      () => noteBackup(id, null),
      (error) => noteBackup(id, error.message),
    )
  await copyToWord(id)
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
  try {
    await fs.promises.mkdir(folder, { recursive: true })
  } catch {
    /* then Windows says what is wrong with it */
  }
  shell.openPath(folder)
}

// -- restoring a backup ------------------------------------------------------
async function pickBackup(parent) {
  const options = {
    title: 'Choose a backup',
    defaultPath: await fs.promises.access(backupFolder()).then(
      () => backupFolder(),
      () => undefined,
    ),
    properties: ['openFile'],
    filters: [{ name: 'Braid backup', extensions: ['braid'] }],
  }
  const { canceled, filePaths } = await (parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options))
  return canceled ? null : filePaths[0]
}

/** Puts a backup in the place of the novel. Before that, the novel as it is now is saved and backed up itself. */
async function restoreBackup() {
  const file = await pickBackup(win)
  if (!file) return
  const { response } = await dialog.showMessageBox(win, {
    type: 'question',
    buttons: ['Restore', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    message: `Replace the whole novel with “${path.basename(file, '.braid')}”?`,
    detail: 'The novel as it is now is backed up first, so you can go back.',
  })
  if (response !== 0) return
  if (!(await askWindowToSave()))
    return void dialog.showErrorBox('Nothing was replaced', 'Your latest changes could not be saved first.')
  if (!(await backup({ force: true })))
    return void dialog.showErrorBox('Nothing was replaced', 'The current novel could not be backed up first.')
  // The folder may be slow, so bring the backup over before anything is closed.
  const { id } = project,
    local = path.join(projects.dir(id), 'chosen.braid')
  try {
    await fs.promises.copyFile(file, local)
  } catch (error) {
    return void dialog.showErrorBox('That backup could not be read', `Nothing was replaced.\n\n${error.message}`)
  }
  win.setEnabled(false) // from here on, nothing typed may end up in the restored novel
  try {
    if (!(await askWindowToSave()))
      return void dialog.showErrorBox('Nothing was replaced', 'Your latest changes could not be saved first.')
    await helpersDone(5000)
    store.close()
    store = null
    try {
      swapIn(local, projects.database(id))
    } catch (error) {
      dialog.showErrorBox('That backup could not be used', `Nothing was replaced.\n\n${error.message}`)
    }
    // Opened like any other project, so if anything is wrong with the file, that is said and can be repaired.
    await openProject(id).catch((error) => dialog.showErrorBox('The project could not be opened', error.message))
    win.reload()
  } finally {
    fs.rmSync(local, { force: true })
    win.setEnabled(true)
    win.focus()
  }
}

// -- opening and leaving a project ----------------------------------------------
/** Opens a project's novel. If the file is missing or damaged, you can put a backup in its place. False: you chose not to. */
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
        type: 'error',
        buttons: ['Restore a backup…', 'Show the files', 'Cancel'],
        defaultId: 0,
        cancelId: 2,
        message: `Braid could not open “${project.name}”.`,
        detail: `${error.message}\n\nNothing has been changed. The file is:\n${file}`,
      })
      if (response === 1) shell.showItemInFolder(file)
      const chosen = response === 0 ? await pickBackup(win) : null
      if (response !== 0) {
        project = null
        buildMenu()
        return false
      }
      if (!chosen) continue
      const local = path.join(projects.dir(id), 'chosen.braid')
      try {
        await fs.promises.copyFile(chosen, local) // its folder may be slow
        swapIn(local, file)
      } catch (e) {
        await dialog.showMessageBox(win, { type: 'error', message: 'That backup could not be used', detail: e.message })
      } finally {
        fs.rmSync(local, { force: true })
      }
    }
  }
  try {
    store.renewColours()
  } catch (error) {
    console.error('The colours stay as they were:', error.message)
  }
  try {
    projects.write(id, { openedAt: Date.now() })
  } catch (error) {
    note(`Project: ${error.message}`)
  }
  backup()
  setTimeout(() => copyToWord(), 4000)
  buildMenu()
  return true
}
/** Everything is saved before the project closes; the backup and Word files follow by themselves. False: it stays open. */
async function leaveProject() {
  if (!store) return true
  if (!(await askWindowToSave())) {
    dialog.showErrorBox('The project is still open', 'Your latest changes could not be saved, so Braid did not close it.')
    return false
  }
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
  try {
    if (await leaveProject()) win.reload()
  } finally {
    leaving = false
    win.setEnabled(true)
    win.focus()
  }
}
/** The start page is the one place where projects are made, so this goes there, with the field for the title open. */
let naming = false
async function newProject() {
  if (!store) return command('new-project')
  naming = true
  await showProjects()
  if (store) naming = false // the last words could not be saved, so the project stays open
}
answer('naming', () => {
  const now = naming
  naming = false
  return now
})
// Braid opens where you left off. After that, the arrow back leads to the start page.
let started = false
answer('open-recent', async () => {
  const isFirst = !started
  started = true // also without a project, or the arrow would lead right back into the first one you make
  const [recent] = projects.list()
  if (isFirst && !store && recent) await openProject(recent.id)
})

answer('projects', () =>
  projects.list().map((p) => {
    let about = {}
    try {
      about = projects.read(p.id)
    } catch {
      /* then there is nothing to report */
    }
    const late = about.wordBehind && Date.now() - about.wordBehind > LONG
    return {
      ...p,
      folders: foldersFor(p),
      problem: about.backupProblem
        ? `The last backup could not be written. ${about.backupProblem}`
        : late
          ? `${about.wordProblem?.replace(/([^.])$/, '$1.') ?? 'The Word files could not be updated the last time.'} Your text is safe in Braid.`
          : null,
      serious: !!about.backupProblem, // Word files are only copies
    }
  }),
)
answer('choose-save-folder', (_event, id) => chooseSaveFolder(id))
answer('try-files', (_event, id) => tryFiles(id))
answer('open-project-folder', (_event, id, which) => {
  const found = projects.list().find((p) => p.id === id)
  if (found && ['home', 'backups', 'words'].includes(which)) return openFolder(foldersFor(found)[which])
})
answer('open-project', (_event, id) => openProject(id))
answer('create-project', async (_event, name) => {
  const { taken } = await freeFolder(String(name).trim().slice(0, 120), null, settings.saveDir)
  const id = await projects.create(name, settings.saveDir, (folder) => taken.has(folder))
  writeSettings(path.join(projects.dir(id), 'settings.json'), { starting: true }) // so it asks how you want to start
  return id
})
ipcMain.on('show-projects', showProjects)
answer('rename-project', async (_event, id, name) => {
  const clean = String(name).trim()
  const was = projects.list().find((p) => p.id === id)
  if (!clean || !was || store) return
  await helpersDone(5000) // the last backup may still be on its way
  projects.write(id, { name: clean, folder: was.folder })
  // The folders with backups and Word files follow, if nothing in them is in use.
  const { folder } = await freeFolder(clean, id, was.saveDir, was.folder)
  if (folder === was.folder) return
  const [before, after] = [foldersFor(was), foldersFor({ ...was, folder })]
  const moves = []
  for (const which of ['backups', 'words']) {
    const [from, to] = [before[which], after[which]]
    const there = await exists(from)
    if (there === null) return // the folder does not answer, so it keeps its old name
    if (!there) continue
    if (from.toLowerCase() !== to.toLowerCase() && (await exists(to)) !== false) return
    moves.push([from, to])
  }
  const done = []
  try {
    for (const move of moves) {
      await fs.promises.mkdir(path.dirname(move[1]), { recursive: true })
      await fs.promises.rename(...move)
      done.push(move)
    }
    if (before.home) await fs.promises.rmdir(before.home).catch(() => {}) // only if nothing of yours is in it
    const list = path.join(projects.dir(id), 'word-files.json')
    if (fs.existsSync(list))
      fs.writeFileSync(list, JSON.stringify({ ...JSON.parse(fs.readFileSync(list, 'utf8')), dir: after.words }))
    projects.write(id, { folder })
  } catch (error) {
    console.error('The folders keep their old name:', error.message)
    for (const [from, to] of done.reverse())
      try {
        await fs.promises.rename(to, from)
      } catch {
        /* then a new folder is made */
      }
  }
})
answer('delete-project', async (_event, id) => {
  const found = projects.list().find((p) => p.id === id)
  if (!found || store) return
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    buttons: ['Move to Recycle Bin', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
    message: `Delete “${found.name}”?`,
    detail: 'The whole project goes to the Recycle Bin. Its backups and Word files stay where they are.',
  })
  if (response !== 0) return
  await helpersDone(5000)
  await shell.trashItem(projects.dir(id))
})

// -- talking to the window -------------------------------------------------
// These run in the store itself, by name. A page that was tampered with still could not call anything else.
const ALLOWED = new Set([
  'overview',
  'content',
  'glance',
  'createChapter',
  'importChapters',
  'updateChapter',
  'saveContent',
  'deleteChapter',
  'restoreChapter',
  'snapshot',
  'versions',
  'versionContent',
  'setFormat',
  'saveComment',
  'resolveComment',
  'deleteComment',
  'proof',
  'homes',
  'takeProof',
  'decide',
  'acceptIn',
  'replaceTexts',
  'undoAccept',
  'splitChapter',
  'joinChapters',
  'undoRearrange',
  'createLink',
  'setLinkNote',
  'deleteLink',
  'createCharacter',
  'renameCharacter',
  'updateCharacter',
  'picture',
  'deleteCharacter',
  'undoDeleteCharacter',
  'arrange',
  'undoArrange',
  'createOrder',
  'renameOrder',
  'deleteOrder',
])
answer('store', (_event, method, args) => {
  if (!ALLOWED.has(method)) throw new Error('Unknown request: ' + method)
  if (!store) throw new Error('No project is open.')
  return store[method](...args)
})
answer('misspelled', (_event, words) => misspelled(words))
answer('added-words', () => session.defaultSession.listWordsInSpellCheckerDictionary())
answer('settings', () => ({
  ...settings,
  ...project?.settings,
  version: app.getVersion(),
  project: project && { id: project.id, name: project.name },
}))
answer('set-setting', (_event, key, value) => {
  if (OF_PROJECT.includes(key)) setProjectSetting(key, value)
  else if (
    [
      'sidebar',
      'zoom',
      'page',
      'chartBy',
      'chartSteps',
      'chartSorted',
      'chartZoom',
      'comments',
      'suggestions',
      'lists',
      'explained',
    ].includes(key)
  )
    setSetting(key, value)
  if (key === 'comments' || key === 'suggestions') buildMenu()
})
ipcMain.on('set-dark', (_event, dark) => setTheme(dark ? 'dark' : 'light'))
ipcMain.on('toggle-full-screen', toggleFullScreen)
// The only link in Braid. The address is fixed here, so a window can never open another one.
ipcMain.on('show-artist', () => void shell.openExternal('https://www.opendoodles.com/'))
ipcMain.on('save-failed', (_event, failed) => {
  saveIsFailing = failed
})
ipcMain.on('update', () => updates.install())
/** `placed` is only what the import window suggests: at the end of the book, or not in it yet. */
async function importFiles(placed) {
  const files = await chooseImports(win)
  if (files) command('import', { files, placed })
}
ipcMain.on('import', (_event, placed) => void importFiles(!!placed))
/** Asks for a file that comes back from a proofreader. The window finds out what it says (src/TakeProof.tsx). */
answer('open-proof', () => chooseProof(win))
/** Before a proofread file is taken in. A folder that does not answer must not stop that: every chapter is kept as an older version too. */
answer('back-up', () => Promise.race([backup({ force: true }), new Promise((done) => setTimeout(done, 10_000))]).then(() => {}))
answer('export', async (_event, options) => {
  const file = await exportBook(win, store, options, settings.exportDir)
  if (file) setSetting('exportDir', path.dirname(file))
  return file && path.basename(file)
})

const command = (name, value) => win?.webContents.send('command', name, value)

let tokens = 0 // a number for each question, so a late answer to an old one does not count
/** Your last words may still be in the window. This asks it to save them, and answers whether that worked. */
function askWindowToSave() {
  return new Promise((resolve) => {
    const token = ++tokens
    const finish = (ok) => {
      clearTimeout(timer)
      ipcMain.off('saved-now', onAnswer)
      resolve(ok)
    }
    const onAnswer = (_event, answered, ok) => {
      if (answered === token) finish(ok)
    }
    const timer = setTimeout(() => finish(false), 5000)
    ipcMain.on('saved-now', onAnswer)
    win.webContents.send('save-now', token)
  })
}

// -- menu ------------------------------------------------------------------
function setTheme(theme) {
  setSetting('theme', theme)
  nativeTheme.themeSource = theme
  setSetting('page', null) // the page follows, until it is chosen on its own again
  command('page-follows')
  buildMenu() // for its check marks
}
function toggleFullScreen() {
  win.setFullScreen(!win.isFullScreen())
}
/** What the entries in the File menu do. The menus themselves are in menu.js. */
const { buildMenu, contextMenu } = setUpMenus({
  window: () => win,
  command,
  hasProject: () => !!store,
  theme: () => settings.theme,
  commentsShown: () => settings.comments !== false,
  suggestionsShown: () => settings.suggestions !== false,
  actions: {
    showProjects,
    newProject,
    restoreBackup,
    setTheme,
    toggleFullScreen,
    checkForUpdates: () => updates.check(),
    importFiles: () => importFiles(false),
    async backUpNow() {
      await askWindowToSave()
      if (await backup({ force: true })) command('toast', 'Backup made')
    },
    openBackups: () => openFolder(backupFolder()),
    async openWordFiles() {
      await askWindowToSave()
      const problem = await copyToWord()
      if (problem) command('toast', problem)
      await openFolder(wordFolder())
    },
    async chooseSaveFolder() {
      const was = project.saveDir
      const problem = await chooseSaveFolder(project.id)
      if (problem) dialog.showMessageBox(win, { type: 'warning', message: 'The save folder', detail: problem })
      else if (project?.saveDir !== was)
        command('toast', 'Your backups and Word files are in the new folder. The old ones are still in the old place.')
    },
  },
})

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
  try {
    fs.appendFileSync(log, `${new Date().toISOString()} ${app.getVersion()} ${error?.stack ?? error}\n`)
  } catch {
    /* the message below is enough */
  }
  dialog.showErrorBox(
    'Braid could not start',
    `Your writing has not been changed. It is in:\n${DATA}\n\n${error?.message ?? error}\n\nDetails: ${log}`,
  )
  app.exit(1)
}

/** If the window froze after all, leave a note of when and for how long. A computer that slept did not freeze. */
function watchForFreezes() {
  let last = Date.now(),
    slept = 0
  for (const event of ['suspend', 'resume']) powerMonitor.on(event, () => (slept = Date.now()))
  setInterval(() => {
    const before = last
    last = Date.now()
    const stuck = last - before - 1000
    if (stuck > 3000)
      setTimeout(() => {
        // Windows may only tell a moment later that it slept
        const s = Math.round(stuck / 1000)
        note(slept >= before - 5000 ? `the computer slept for about ${s} s` : `did not respond for ${s} s`)
      }, 5000)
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
    width: 1200,
    height: 820,
    minWidth: 560,
    minHeight: 420,
    ...savedBounds(),
    show: false,
    title: 'Braid',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#101012' : '#e9e9ec',
    titleBarStyle: 'hidden',
    titleBarOverlay: titleBar(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  })
  win.webContents.on('did-finish-load', () => win.webContents.setZoomLevel(0)) // earlier versions zoomed the whole window
  win.webContents.on('did-finish-load', () => updates.resend())
  win.once('ready-to-show', () => win.show())
  setTimeout(() => {
    if (win && !win.isVisible()) win.show()
  }, 8000) // never stay invisible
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
        type: 'warning',
        buttons: ['Keep Braid open', 'Close anyway'],
        defaultId: 0,
        cancelId: 0,
        message: 'Your latest changes could not be saved.',
        detail: 'If you close now, they are lost. Copy the text somewhere else first.',
      })
      if (response === 0) {
        closing = false
        return
      }
    }
    if (!win.isFullScreen()) setSetting('bounds', win.getNormalBounds())
    win.hide() // everything is saved; the backup and the Word files can take a second
    await finishFiles().catch((error) => note(`While closing: ${error.message}`))
    win.destroy()
    // Everything is on the disk now. A Braid without a window that does not end would keep the next one from opening.
    setTimeout(() => {
      noteNow('did not end by itself after closing, so it was stopped')
      app.exit()
    }, 5000)
  })
  win.on('closed', () => {
    win = null
  })
  win.webContents.on('did-finish-load', () => {
    saveIsFailing = false
  }) // a fresh page has nothing unsaved
  win.webContents.on('render-process-gone', (_event, { reason, exitCode }) => {
    note(`the window's process ended: ${reason} (${exitCode})`)
    if (win && !closing) win.reload()
  })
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
  try {
    other = JSON.parse(fs.readFileSync(RUNNING, 'utf8'))
  } catch {
    /* versions before 0.7.0 leave no note */
  }
  if (other?.version !== me.version || other?.exe !== me.exe) {
    dialog.showErrorBox(
      'Another version of Braid is open',
      `Close ${other ? `Braid ${other.version}` : 'the older Braid window'} first, then open this one (${me.version}) again.\n\nIf you cannot find its window, end “Braid” or “Electron” in Task Manager (Ctrl+Shift+Esc).`,
    )
  }
  app.exit()
} else {
  try {
    fs.mkdirSync(DATA, { recursive: true })
    fs.writeFileSync(RUNNING, JSON.stringify(me))
  } catch {
    /* only a note */
  }
  try {
    placeDictionaries(DATA)
  } catch (error) {
    note(`Spelling: ${error.message}`)
  }
  app.on('quit', () => fs.rmSync(RUNNING, { force: true }))
  app.on('second-instance', showWindow)
  if (fs.existsSync(path.join(DATA, 'updating.json'))) note('first start after an update')
  app.on('child-process-gone', (_event, { type, name, reason, exitCode }) => {
    if (reason !== 'clean-exit' && type !== 'Utility') note(`a ${name ?? type} process ended: ${reason} (${exitCode})`) // our own helpers report for themselves
  })
  app
    .whenReady()
    .then(async () => {
      nativeTheme.themeSource = settings.theme
      // Braid needs no camera, microphone, location or notifications, so nothing gets them.
      session.defaultSession.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))
      session.defaultSession.setPermissionCheckHandler(() => false)
      fs.mkdirSync(DATA, { recursive: true })
      // The novel of an older Braid becomes the first project.
      const { panes, order, export: exporting, ...rest } = settings
      const old = path.join(DATA, 'novel.db')
      const safe =
        fs.existsSync(old) &&
        (await help('backup', old, { dir: settings.backupDir, force: true }, 30_000).catch((error) =>
          console.error('Backup before moving:', error.message),
        ))
      projects.adopt({ settings, backup: (novel) => safe || makeBackup(novel, path.join(DATA, 'Backups'), { force: true }) }) // that folder is always on this computer
      projects.tidyAll()
      if (panes !== undefined || order !== undefined || exporting !== undefined) {
        for (const key of OF_PROJECT) delete settings[key]
        setSetting('theme', rest.theme)
      }
      updates = setUpUpdates({
        tell: (state) => command('update', state),
        note,
        noteNow,
        data: DATA,
        prepare: async () => {
          if (store && !(await askWindowToSave())) return false
          await Promise.race([Promise.all([backup({ force: true }), copyToWord()]), new Promise((r) => setTimeout(r, PATIENCE))])
          return true
        },
        leave: async () => {
          win.setEnabled(false) // or the last letters typed after saving would be lost
          if (store && !(await askWindowToSave())) {
            win.setEnabled(true)
            return false
          }
          if (!win.isFullScreen()) setSetting('bounds', win.getNormalBounds())
          closing = true
          return true
        },
        back: () => {
          closing = false
          win.setEnabled(true)
          showWindow()
        },
      })
      buildMenu()
      createWindow()
      nativeTheme.on('updated', () => {
        if (process.platform !== 'darwin') win?.setTitleBarOverlay?.(titleBar())
      })
      watchForFreezes()
      setTimeout(catchUp, 3000) // after the start, which should not wait for it
      setInterval(() => {
        if (!saveIsFailing) {
          void backup()
          void copyToWord()
        }
      }, BACKUP_EVERY)
    })
    .catch(cannotStart)
  app.on('window-all-closed', () => {
    try {
      store?.close()
    } finally {
      app.quit()
    }
  })
}
