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

const app = await _electron.launch({ executablePath: process.env.BRAID_APP, args: ['--no-sandbox'], env: { ...process.env, BRAID_UPDATES: `http://127.0.0.1:${server.address().port}` } })
const page = await app.firstWindow(); page.setDefaultTimeout(30000)
await app.evaluate(({ dialog }) => { globalThis.said = []; dialog.showMessageBox = async (o) => { globalThis.said.push(o.message + ' ' + o.detail); return { response: 0 } } })
await page.waitForSelector('.app, .start')
if (await page.locator('.start').count()) { await page.fill('.start input', 'My novel'); await page.keyboard.press('Enter'); await page.waitForSelector('.app') }
await page.waitForSelector('.update')
console.log('✓ offers the update:', await page.textContent('.update'))

await page.click('.update'); 
for (let i = 0; i < 60 && !(await app.evaluate(() => globalThis.said.length)); i++) await wait(500)
assert.match((await app.evaluate(() => globalThis.said))[0], /was not updated/)
await page.waitForSelector('.tiptap')
console.log('✓ a damaged download is refused, and Braid stays open')

damaged = false
// The installer does not start: the window must come back by itself
await app.evaluate(() => { const { autoUpdater } = process.mainModule.require('electron-updater'); globalThis.real = autoUpdater.quitAndInstall; autoUpdater.quitAndInstall = () => {}; globalThis.said = [] })
await page.click('.update')
const during = 'Typed while downloading ' + Date.now()
await page.click('.tiptap'); await page.keyboard.press('Control+End'); await page.keyboard.type(during)
for (let i = 0; i < 150 && !(await app.evaluate(() => globalThis.said.length)); i++) await wait(500)
assert.match((await app.evaluate(() => globalThis.said))[0], /was not updated.*did not start/s)
assert.deepEqual(await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; return [w.isVisible(), w.isEnabled()] }), [true, true])
await app.evaluate(() => { process.mainModule.require('electron-updater').autoUpdater.quitAndInstall = globalThis.real })
await page.waitForSelector('.update')
console.log('✓ when the installer does not start, Braid comes back and says so')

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
console.log('✓ installed, open again, and the last words are there')
server.close(); server.closeAllConnections()
execFileSync('powershell', ['-NoProfile', '-Command', 'Get-Process Braid | ForEach-Object { [void]$_.CloseMainWindow() }'])
console.log('Update passed')
process.exit(0)
