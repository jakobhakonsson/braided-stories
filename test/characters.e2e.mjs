import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { command, newFolder, query, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const shots = process.env.SHOTS
const shot = async (page, name) => { if (shots) { await wait(400); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
const step = (name) => console.log('✓', name)
const data = newFolder(); novel(data)
let run = await start(data); let { page } = run
const settle = () => wait(400)
await run.app.evaluate(({ BrowserWindow, nativeTheme }) => { nativeTheme.themeSource = 'light'; BrowserWindow.getAllWindows()[0].setSize(1400, 900) })

await page.click('.tabs button:has-text("Characters")')
assert.equal(await page.locator('.person').count(), 3)
await page.fill('.new-character input', 'Dagny'); await page.keyboard.press('Enter')
await page.waitForSelector('.profile'); assert.equal(await page.inputValue('.profile .name'), 'Dagny')
assert.equal(await page.locator('.person').count(), 4)
step('the tab lists everyone, and adds a character')

await page.click('.person:has-text("Anna")')
await page.waitForFunction(() => document.querySelector('.profile .name').value === 'Anna')
assert.equal(await page.locator('.dot').count(), 9)
await page.click('.person:has-text("Anna")'); await page.waitForSelector('.profile', { state: 'detached' })
await page.click('.person:has-text("Bran")'); await page.waitForSelector('.profile'); await page.keyboard.press('Escape'); await page.waitForSelector('.profile', { state: 'detached' })
await page.click('.person:has-text("Anna")')
step('a click opens a box above the chart; the same one or Esc closes it')
await page.click('.profile .description'); await page.keyboard.type('A smith from the north. Trusts nobody, least of all Bran.', { delay: 5 })
await page.fill('.profile .name', 'Anna Holm')
// A large picture, made here, with transparency
const big = Buffer.from((await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 2400; c.height = 3000; const p = c.getContext('2d'); const g = p.createLinearGradient(0, 0, 0, 3000); g.addColorStop(0, '#89a'); g.addColorStop(1, '#345'); p.fillStyle = g; p.fillRect(100, 100, 2200, 2900); p.fillStyle = '#edc'; p.arc(1200, 1200, 600, 0, 7); p.fill(); return c.toDataURL('image/png') })).split(',')[1], 'base64')
await page.setInputFiles('.profile input[type=file]', { name: 'anna.png', mimeType: 'image/png', buffer: big })
await page.waitForSelector('.profile .portrait img')
await settle()
let [row] = query(data, "SELECT * FROM characters WHERE name = 'Anna Holm'")
assert.equal(row.description, 'A smith from the north. Trusts nobody, least of all Bran.')
assert.ok(row.picture.length < 200_000, 'shrunk')
assert.ok((await page.textContent('.people')).includes('Anna Holm'))
step('name, description and picture are saved')
await shot(page, '8-box')

await page.setInputFiles('.profile input[type=file]', { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') })
await page.waitForSelector('text=not a picture Braid can read')
assert.equal(query(data, "SELECT picture FROM characters WHERE name = 'Anna Holm'")[0].picture, row.picture)
step('a broken picture is refused and the old one stays')

await page.click('.read'); await page.waitForSelector('.section'); assert.equal(await page.locator('.section').count(), 3); assert.equal(await page.inputValue('.profile .name'), 'Anna Holm')
await shot(page, '8-profile')
step('from the box to the chapters')
await page.click('.tabs button:has-text("Characters")'); await page.waitForSelector('.person img')
await shot(page, '8-characters')
await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' }); await shot(page, '8-characters-dark')
await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light' })

// The chart
const middle = async (label) => { const b = await page.locator(`.dot[aria-label^="${label}"]`).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }
const drag = async (from, to) => { const [x, y] = await middle(from), [u, v] = await middle(to); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move((x + u) / 2, (y + v) / 2, { steps: 3 }); await page.mouse.move(u, v, { steps: 3 }); await page.mouse.up() }
assert.equal(await page.locator('.dot').count(), 9); assert.equal(await page.locator('.dot.hollow').count(), 3)
await drag('Bran, chapter 2', 'Anna Holm, chapter 3')
await page.waitForSelector('.note-editor'); await page.keyboard.type('They meet at the inn'); await page.keyboard.press('Enter')
await page.waitForSelector('.note-editor', { state: 'detached' }); await settle()
assert.equal(query(data, 'SELECT note FROM links')[0].note, 'They meet at the inn')
await drag('Anna Holm, chapter 3', 'Bran, chapter 2'); await page.waitForSelector('.note-editor'); assert.equal(await page.inputValue('.note-editor textarea'), 'They meet at the inn'); await page.keyboard.press('Escape')
await drag('Anna Holm, chapter 1', 'Cleo, chapter 1'); await page.waitForSelector('.note-editor'); await page.keyboard.press('Escape')
await drag('Anna Holm, chapter 1', 'Anna Holm, chapter 2'); await wait(200)
assert.equal(query(data, 'SELECT * FROM links').length, 2)
step('drag from dot to dot draws a line, once, and only between characters')
const line = async (n) => { const p = await page.$$eval('.link path:last-child', (all, i) => { const q = all[i], m = q.getPointAtLength(q.getTotalLength() / 2).matrixTransform(q.getScreenCTM()); return [m.x, m.y] }, n); return p }
await page.mouse.move(...await line(0)); await page.waitForSelector('.tip.note'); assert.equal(await page.textContent('.tip.note'), 'They meet at the inn')
await shot(page, '9-chart')
await page.mouse.click(...await line(0)); await page.waitForSelector('.note-editor textarea'); await page.fill('.note-editor textarea', 'They meet at the harbour'); await shot(page, '9-chart-note')
await page.click('.note-editor .primary'); await settle(); assert.equal(query(data, 'SELECT note FROM links')[0].note, 'They meet at the harbour')
await page.mouse.click(...await line(1)); await page.click('.note-editor .remove'); await page.waitForFunction(() => document.querySelectorAll('.link').length === 1)
await page.click('.toast button'); await page.waitForFunction(() => document.querySelectorAll('.link').length === 2)
step('a note on hover, edit on click, delete and undo')
await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' }); await shot(page, '9-chart-dark'); await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light' })
await page.mouse.click(...await middle('Cleo, chapter 2')); await page.waitForSelector('.tiptap'); await page.click('.tabs button:has-text("Characters")')
step('a click on a dot opens the chapter')
await command(run, 'export'); await page.waitForSelector('.modal'); await page.keyboard.press('Escape')
await page.click('.new'); await page.waitForSelector('.tiptap')
step('export and new chapter work from the tab')

await page.click('.people button:has-text("Anna Holm")'); await page.waitForSelector('.profile img')
step('the list at the bottom left opens the same page')
await quit(run)
run = await start(data); page = run.page
await page.waitForSelector('.profile img'); assert.match(await page.inputValue('.profile .description'), /^A smith/)
await page.hover('.profile .portrait'); await page.click('.profile [aria-label="Remove picture"]'); await page.waitForSelector('.profile .no-picture')
step('it is all there after a restart, and a picture can be removed')
assert.deepEqual(run.problems, [])
await quit(run)
console.log('Characters passed')
