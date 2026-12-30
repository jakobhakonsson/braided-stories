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
assert.equal(await page.locator('.cast li:not(.new-character)').count(), 3)
await page.fill('.new-character input', 'Dagny'); await page.keyboard.press('Enter')
await page.waitForSelector('.profile'); assert.equal(await page.inputValue('.profile .name'), 'Dagny')
await page.click('.tabs button:has-text("Characters")')
assert.equal(await page.locator('.cast li:not(.new-character)').count(), 4)
step('the tab lists everyone, and adds a character')

await page.click('.cast button:has-text("Anna")')
await page.waitForSelector('.profile'); assert.equal(await page.locator('.section').count(), 3)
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
await shot(page, '8-profile')

await page.setInputFiles('.profile input[type=file]', { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') })
await page.waitForSelector('text=not a picture Braid can read')
assert.equal(query(data, "SELECT picture FROM characters WHERE name = 'Anna Holm'")[0].picture, row.picture)
step('a broken picture is refused and the old one stays')

await page.click('.tabs button:has-text("Characters")'); await page.waitForSelector('.cast img')
await shot(page, '8-characters')
await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' }); await shot(page, '8-characters-dark')
await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light' })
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
