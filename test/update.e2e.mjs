// Windows only, on the installed app. Offers it an "update" from this computer, which is
// really the same installer under a higher number, and checks that it saves, installs and reopens.
// Uses the real data folder, because the reopened app no longer has the test's settings.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { _electron } from 'playwright-core'
import { projectDir, wait } from './harness.mjs'

const name = fs.readdirSync('release').find((f) => /^Braid-Setup-.*\.exe$/.test(f))
const setup = fs.readFileSync(path.join('release', name))
const sha512 = createHash('sha512').update(setup).digest('base64')
const feed = `version: 99.0.0\nfiles:\n  - url: ${name}\n    sha512: ${sha512}\n    size: ${setup.length}\npath: ${name}\nsha512: ${sha512}\nreleaseDate: '2026-01-01T00:00:00.000Z'\n`
let damaged = true
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/latest.yml')) return res.end(feed)
  if (!req.url.startsWith('/' + name)) { res.statusCode = 404; return res.end() }
  res.setHeader('content-length', setup.length)
  if (!damaged) { // slowly, so there is time to go on writing
    const part = Math.ceil(setup.length / 40); let at = 0
    const send = () => { if (at >= setup.length) return res.end(); res.write(setup.subarray(at, at += part)); setTimeout(send, 200) }
    return send()
  }
  const bad = Buffer.from(setup); bad[1000] ^= 1; res.end(bad)
}).listen(0, '127.0.0.1')
await new Promise((r) => server.once('listening', r))
const running = () => execFileSync('powershell', ['-NoProfile', '-Command', '@(Get-Process Braid -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }).Id -join ","']).toString().trim()

const LOG = path.join(process.env.APPDATA, 'Braid', 'error.log'), log = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : ''), earlier = log().length
const app = await _electron.launch({ executablePath: process.env.BRAID_APP, args: ['--no-sandbox'], env: { ...process.env, BRAID_UPDATES: `http://127.0.0.1:${server.address().port}`, BRAID_HOLD: '62000' } })
const page = await app.firstWindow(); page.setDefaultTimeout(30000)
await app.evaluate(({ dialog }) => { globalThis.said = []; dialog.showMessageBox = async (o) => { globalThis.said.push(o.message + ' ' + o.detail); return { response: 0 } } })
await page.waitForSelector('.app, .start')
if (await page.locator('.start').count()) { await page.click('.new-project'); await page.fill('.new-project input', 'My novel'); await page.keyboard.press('Enter'); await page.waitForSelector('.app'); if (await page.locator('.way').count()) await page.click('.way:first-child') }
await page.waitForSelector('.update')
console.log('✓ offers the update:', await page.textContent('.update'))

await page.click('.update'); 
for (let i = 0; i < 60 && !(await app.evaluate(() => globalThis.said.length)); i++) await wait(500)
assert.match((await app.evaluate(() => globalThis.said))[0], /was not updated/)
await page.waitForSelector('.tiptap')
console.log('✓ a damaged download is refused, and Braid stays open')

damaged = false
// Windows refuses to run the installer: Braid must stay open, say so, and offer another way
await app.evaluate(({ dialog, shell }) => { globalThis.said = []; globalThis.shown = []; dialog.showMessageBox = async (o) => { globalThis.said.push([o.message, o.detail, ...(o.buttons ?? [])].join(' ')); return { response: globalThis.answer } }; shell.showItemInFolder = (f) => globalThis.shown.push(f) })
await app.evaluate(() => { globalThis.answer = 1; const { autoUpdater } = process.mainModule.require('electron-updater'), { copyFileSync } = process.mainModule.require('node:fs'), { execFileSync } = process.mainModule.require('node:child_process')
  Object.defineProperty(autoUpdater, 'installerPath', { configurable: true, get() { const real = this.downloadedUpdateHelper.file, blocked = real.replace(/\.exe$/, ' blocked.exe'); if (!globalThis.blocked) { copyFileSync(real, blocked); execFileSync('icacls', [blocked, '/deny', '*S-1-1-0:(X)']); globalThis.blocked = blocked } return blocked } }) })
await page.click('.update')
// Windows holds the file for a minute first. Meanwhile Braid goes on working.
await page.waitForFunction(() => /still checking/.test(document.querySelector('.updating')?.textContent), null, { timeout: 60000 })
await app.evaluate(() => { delete process.env.BRAID_HOLD }) // only this once
const during = 'Typed while Windows holds it ' + Date.now()
await page.click('.tiptap'); await page.keyboard.press('Control+End'); const before = Date.now(); await page.keyboard.type(during)
assert.ok((await page.textContent('.tiptap >> nth=-1')).includes(during) || (await page.locator('.tiptap').allTextContents()).join().includes(during)); assert.ok(Date.now() - before < 5000)
assert.equal(await app.evaluate(() => globalThis.said.length), 0); console.log('✓ held for a minute, and writing goes on')
for (let i = 0; i < 240 && !(await app.evaluate(() => globalThis.said.length)); i++) await wait(500)
const said = (await app.evaluate(() => globalThis.said))[0]; console.log(said)
assert.match(said, /was not updated.*did not start.*Try as administrator/s); await wait(300)
assert.deepEqual(await app.evaluate(() => globalThis.shown), [await app.evaluate(() => globalThis.blocked)])
assert.deepEqual(await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return [w.isVisible(), w.isEnabled()] }), [true, true])
// One that starts and stops at once is no better
await app.evaluate(() => { globalThis.said = []; globalThis.answer = 2; Object.defineProperty(process.mainModule.require('electron-updater').autoUpdater, 'installerPath', { configurable: true, get: () => 'C:\\Windows\\System32\\whoami.exe' }) })
await page.waitForSelector('.update'); await page.click('.update')
for (let i = 0; i < 60 && !(await app.evaluate(() => globalThis.said.length)); i++) await wait(500)
assert.match((await app.evaluate(() => globalThis.said))[0], /EXIT/)
await app.evaluate(() => { delete process.mainModule.require('electron-updater').autoUpdater.installerPath })
await page.waitForSelector('.update')
console.log('✓ when the installer does not start, Braid stays open, says so and shows the file')

const pid = await app.evaluate(() => process.pid)
const words = 'Typed just before the update ' + Date.now()
// The download is still there from the last time, so it closes almost at once: too soon for the usual save
await page.click('.tiptap'); await page.keyboard.press('Control+End'); await page.keyboard.type(words)
await page.click('.update')
await new Promise((r) => { const t = setInterval(() => { try { process.kill(pid, 0) } catch { clearInterval(t); r() } }, 200) })
console.log('✓ closed itself')
let now = ''
for (let i = 0; i < 120 && !now; i++) { await wait(500); now = running() }
assert.ok(now && now !== String(pid), 'reopened')
const db = new DatabaseSync(path.join(projectDir(path.join(process.env.APPDATA, 'Braid')), 'novel.db'))
const text = db.prepare('SELECT content FROM chapters').all().map((r) => r.content).join(); db.close()
assert.ok(text.includes(during) && text.includes(words), 'the last words are saved')
const said2 = log().slice(earlier); console.log(said2)
assert.match(said2, /attempt 1, 6\d s: did not start: EACCES[^]*attempt 3, \d s: did not start: E(ACCES|PERM)[^]*did not start: EXIT[^]*attempt 1: started/); assert.doesNotMatch(said2, /did not respond/)
console.log('✓ installed, open again, and the last words are there')
server.close(); server.closeAllConnections()
execFileSync('powershell', ['-NoProfile', '-Command', 'Get-Process Braid | ForEach-Object { [void]$_.CloseMainWindow() }'])
console.log('Update passed')
process.exit(0)
