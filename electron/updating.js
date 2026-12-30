// Updates. Braid asks GitHub whether there is a newer release, and offers it. Nothing is
// downloaded or installed until you click. The request holds no text and nothing about you
// beyond what any download does.
const { app, dialog } = require('electron')

const EVERY = 6 * 60 * 60_000

/** `leave` saves, finishes the files and hides the window, and answers whether that worked. `back` undoes that. `tell` informs the window. */
function setUpUpdates({ tell, leave, back }) {
  let state = null // { version, percent? }
  let busy = false
  const say = (next) => { state = next; tell(state) }
  const resend = () => { if (state) tell(state) }
  if (!app.isPackaged || process.platform !== 'win32') return { check: () => dialog.showMessageBox({ message: 'This copy runs from source, so it does not update itself.' }), install: () => {}, resend }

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
      if (asked) dialog.showMessageBox({ type: 'warning', message: 'Braid could not check for updates.', detail: String(error.message).split('\n')[0] })
    }
  }

  async function install() {
    if (busy || !state) return
    busy = true
    const { version } = state
    try {
      say({ version, percent: 0 })
      await autoUpdater.downloadUpdate() // also checks that the file is the one the release describes
      if (await leave()) {
        let problem = null
        autoUpdater.once('error', (error) => { problem = error })
        autoUpdater.quitAndInstall(true, true) // quietly, and open Braid again
        await new Promise((r) => setTimeout(r, 15_000)) // by now Braid is gone, unless the installer did not start
        back()
        throw problem ?? new Error('The installer did not start.')
      }
      throw new Error('Your latest changes could not be saved, so Braid stayed open.')
    } catch (error) {
      say({ version })
      dialog.showMessageBox({ type: 'warning', message: 'Braid was not updated.', detail: `Nothing was changed, and you can go on writing.\n\n${String(error.message).split('\n')[0]}` })
    } finally { busy = false }
  }

  setTimeout(() => check(false), 3000)
  setInterval(() => check(false), EVERY)
  return { check: () => check(true), install, resend }
}
module.exports = { setUpUpdates }
