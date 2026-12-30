// The folder for backups and Word files does not answer, as a synced or network folder can.
// Braid must go on working, close in reasonable time, lose nothing and catch up later.
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { kill, newFolder, query, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const step = (name) => console.log('✓', name)
const data = newFolder(); novel(data)
let run = await start(data); await wait(5000); await quit(run) // once normally, to become a project
const file = path.join(data, 'Word files', 'My novel', 'Anna.docx')
const saved = (text) => query(data, 'SELECT content FROM chapters').some((r) => r.content.includes(text))

process.env.BRAID_STUCK = '1'
run = await start(data); let { page, app } = run
const mute = () => app.evaluate(({ dialog }) => { globalThis.told = []; dialog.showMessageBox = async (a, b) => { console.log('TOLD ' + (b ?? a).message); return { response: 0 } } })
await mute()
await app.evaluate(() => { globalThis.worst = 0; let last = Date.now(); setInterval(() => { worst = Math.max(worst, Date.now() - last); last = Date.now() }, 20) })
await page.click('.section .tiptap'); await page.keyboard.type('Written while stuck. '); await wait(5000)
const worst = await app.evaluate(() => globalThis.worst); assert.ok(worst < 1000, `the window was stuck for ${worst} ms`)
assert.ok(saved('Written while stuck.'))
step(`Braid goes on working (never stuck longer than ${worst} ms)`)
let told = ''; app.process().stdout.on('data', (d) => { told += d })
const before = fs.readFileSync(file), t = Date.now()
await page.keyboard.type('And just before closing. '); await quit(run)
assert.ok(Date.now() - t < 12_000, 'closes'); assert.match(told, /TOLD The folder.*does not answer/)
assert.ok(saved('And just before closing.')); assert.deepEqual(fs.readFileSync(file), before)
step(`it closes after ${Math.round((Date.now() - t) / 1000)} s, says why, and the text is there`)

run = await start(data); ({ page, app } = run); await mute()
await page.click('.section .tiptap'); await page.keyboard.type('Then ended by force. '); await wait(4500)
await kill(run); await wait(1500)
assert.ok(saved('Then ended by force.'))
const left = process.platform === 'win32' ? Number(execSync('powershell -NoProfile -Command "@(Get-Process Braid -ErrorAction SilentlyContinue).Count"')) : Number(execSync(`grep -lsz "BRAID_DATA=${data}" /proc/[0-9]*/environ | grep -v "/${process.pid}/" | wc -l`, { shell: '/bin/bash' }))
assert.equal(left, 0, 'nothing stays behind that could keep Braid from opening')
step('ended by force in the middle of it: nothing lost, nothing left running')

delete process.env.BRAID_STUCK
run = await start(data); await wait(1000); await quit(run)
assert.notDeepEqual(fs.readFileSync(file), before)
assert.ok(!fs.readdirSync(path.join(data, 'Word files', 'My novel')).some((n) => n.endsWith('.tmp')))
step('once the folder answers again, the files catch up')
console.log('Stuck passed')
