// Updates. Braid asks GitHub whether there is a newer release, and offers it. Nothing is
// downloaded or installed until you click. The request holds no text and nothing about you
// beyond what any download does.
const fs = require('node:fs')
const path = require('node:path')
const { app, dialog, shell } = require('electron')
const { launch } = require('./launching')

const EVERY = 60 * 60_000

/** `prepare` makes the last backup and Word files. `leave` saves the text and lets nothing more be typed, and answers whether that worked. `back` undoes that. `tell` informs the window, `note` writes in the log, and `noteNow` waits until it is there. */
function setUpUpdates({ tell, prepare, leave, back, note, noteNow, data }) {
  const TRYING = path.join(data, 'updating.json') // stays behind when an update never finished
  const remember = (what) => {
    try {
      what ? fs.writeFileSync(TRYING, JSON.stringify(what)) : fs.rmSync(TRYING, { force: true })
    } catch {
      /* only a note */
    }
  }
  let state = null // { version, percent? }
  let busy = false
  const say = (next) => {
    state = next
    tell(state)
  }
  const resend = () => {
    if (state) tell(state)
  }
  if (!app.isPackaged || process.platform !== 'win32')
    return {
      check: () => dialog.showMessageBox({ message: 'This copy runs from source, so it does not update itself.' }),
      install: () => {},
      resend,
    }

  const { autoUpdater } = require('electron-updater')
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.disableWebInstaller = true
  autoUpdater.logger = null
  const local = process.env.BRAID_UPDATES // for the test, and only on this computer
  if (/^http:\/\/127\.0\.0\.1:\d+$/.test(local ?? '')) autoUpdater.setFeedURL({ provider: 'generic', url: local })
  autoUpdater.on('error', () => {}) // also thrown by the calls below, which deal with it
  autoUpdater.on('download-progress', ({ percent }) => say({ ...state, percent: Math.round(percent) }))

  async function check(asked) {
    if (busy) return
    try {
      const found = await autoUpdater.checkForUpdates()
      if (busy) return
      if (found?.isUpdateAvailable) say({ version: found.updateInfo.version })
      else if (asked) dialog.showMessageBox({ message: `Braid ${app.getVersion()} is the newest version.` })
    } catch (error) {
      // No internet is no reason to bother someone who is writing.
      if (asked)
        dialog.showMessageBox({
          type: 'warning',
          message: 'Braid could not check for updates.',
          detail: String(error.message).split('\n')[0],
        })
    }
  }

  async function install() {
    if (busy || !state) return
    busy = true
    const { version } = state
    try {
      say({ version, percent: 0 })
      await autoUpdater.downloadUpdate() // also checks that the file is the one the release describes
      const installer = autoUpdater.installerPath
      note(`update to ${version}: downloaded`)
      say({ version, percent: 100 })
      if (!(await prepare())) throw new Error('Your latest changes could not be saved, so Braid stayed open.')
      // Braid closes only when the installer really runs. Otherwise it would be gone, and nothing would open.
      // Until then you can go on writing: Windows may be checking the file for a minute or longer.
      const options = ['--updated', '/S', '--force-run']
      let saved = null
      const tell = (what) => {
        if (what === 'held') say({ version, percent: 100, held: true })
        else saved = leave() // it runs, and will want to replace Braid in a moment
      }
      let started = await launch(installer, options, {
        tell,
        note: (text) => note(`update to ${version}: ${text}`),
        pause: local ? 1000 : undefined,
      })
      if (!started.ok) {
        if (await saved) back()
        say({ version })
        const refused = fs.existsSync(installer)
        const buttons = refused ? ['Try as administrator', 'Show the installer', 'Not now'] : ['OK']
        const { response } = await dialog.showMessageBox({
          type: 'warning',
          buttons,
          defaultId: 0,
          cancelId: buttons.length - 1,
          message: 'Braid was not updated.',
          detail: `The installer for Braid ${version} did not start. ${fs.existsSync(installer) ? 'Windows or a security program may have stopped it to check it first. That can take a few hours, so trying again later may work.' : 'The downloaded file is gone. A security program may have removed it.'}\n\nNothing was changed, your text is saved, and you can go on writing.\n\n${started.code}: ${started.message}`,
        })
        if (!refused || response === 2) return
        if (response === 1) return shell.showItemInFolder(installer)
        say({ version, percent: 100 })
        started = await launch(path.join(process.resourcesPath, 'elevate.exe'), [installer, ...options], {
          wait: true,
          tries: 1,
          note: (text) => note(`update to ${version}, as administrator: ${text}`),
        }) // Windows asks for permission first
        if (!started.ok) throw new Error('The installer did not start as administrator either.')
        saved = leave()
      }
      if (!(await saved)) note(`update to ${version}: the last changes could not be saved`) // Braid stays open then, with its own warning; the installer closes it
      remember({ version, installer })
      app.once('quit', () => noteNow(`update to ${version}: Braid closed by itself`))
      app.quit()
      setTimeout(() => {
        noteNow(`update to ${version}: Braid did not close in time, so it stops here`)
        app.exit() // everything is saved, and the installer will not wait
      }, 1000)
      return
    } catch (error) {
      note(`update to ${version}: ${error.message}`)
      back()
      say({ version })
      dialog.showMessageBox({
        type: 'warning',
        message: 'Braid was not updated.',
        detail: `Nothing was changed, and you can go on writing.\n\n${String(error.message).split('\n')[0]}`,
      })
    } finally {
      busy = false
    }
  }

  /** The installer ran, Braid closed, and yet this is still the old version: say so, instead of offering the same again. */
  async function lookBack() {
    let tried
    try {
      tried = JSON.parse(fs.readFileSync(TRYING, 'utf8'))
    } catch {
      return
    }
    remember(null)
    if (tried.version === app.getVersion() || !fs.existsSync(tried.installer))
      return note(
        `update to ${tried.version}: ${tried.version === app.getVersion() ? 'done' : 'not finished, and the installer is gone'}`,
      )
    note(`update to ${tried.version}: not finished`)
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['Show the installer', 'Not now'],
      defaultId: 0,
      cancelId: 1,
      message: `The update to Braid ${tried.version} did not finish.`,
      detail: `This is still Braid ${app.getVersion()}, and your text is safe. Something stopped the installer after it had started.\n\nYou can run the installer yourself: close Braid, then right-click the file and choose “Run as administrator”.`,
    })
    if (response === 0) shell.showItemInFolder(tried.installer)
  }

  setTimeout(() => void lookBack().then(() => check(false)), 3000)
  setInterval(() => check(false), EVERY)
  return { check: () => check(true), install, resend }
}
module.exports = { setUpUpdates }
