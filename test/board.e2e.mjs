import assert from 'node:assert/strict'
import path from 'node:path'
import { command, newFolder, query, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const shots = process.env.SHOTS
const shot = async (page, name) => { if (shots) { await wait(300); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
const step = (name) => console.log('✓', name)
const data = newFolder()
const { ids } = novel(data)
const run = await start(data); const { page } = run
const cards = (k) => page.$$eval(`.cards >> nth=${k} >> .card`, (c) => c.map((x) => x.dataset.card)).then((l) => l.map((id) => ids.indexOf(id)))
const card = (i) => `.card[data-card="${ids[i]}"]`

await page.click('.tabs button:text-is("Outline")')
await page.waitForSelector('.card')
assert.deepEqual(await cards(0), [0, 1, 2, 3, 4, 5]); assert.deepEqual(await cards(1), [6, 7, 8])
const notes = ['Anna leaves before dawn and tells nobody.', 'Bran finds the second door and does not open it.', 'The letter arrives. Cleo burns it unread.']
for (const i of [0, 1, 2]) await page.fill(`${card(i)} .synopsis`, notes[i])
await page.waitForTimeout(200)
assert.equal(query(data, 'SELECT synopsis FROM chapters WHERE id = ?', ids[1])[0].synopsis, notes[1])
const box = (i) => page.locator(card(i)).boundingBox()
const [first, second, empty] = [await box(0), await box(1), await box(3)]
assert.ok(second.y > first.y + first.height && second.x === first.x, 'one below the other')
await page.fill(`${card(1)} .synopsis`, notes[1] + ' ' + 'He hears someone breathing behind it. '.repeat(9))
const long = await box(1); assert.ok(long.height > second.height + 40, 'grows')
assert.ok(await page.$eval(`${card(1)} .synopsis`, (t) => t.scrollHeight <= t.clientHeight), 'all of it is visible')
await shot(page, '4-board')
await page.fill(`${card(1)} .synopsis`, notes[1]); assert.equal((await box(1)).height, second.height)
assert.ok(await page.$$eval('.card .chip', (c) => c.every((x) => x.scrollWidth <= x.clientWidth)), 'names are not cut off')
assert.ok(empty.height <= 80, 'an empty card is small: ' + empty.height)
step('cards in book order, with saved summaries')

// Small enough that both rows of cards are on screen at once.
await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(0.6)); await wait(200)
await page.dragAndDrop(card(4), card(1), { sourcePosition: { x: 8, y: 40 }, targetPosition: { x: 200, y: 5 } })
await page.waitForFunction((id) => document.querySelectorAll('ol .row')[1].dataset.row === id, ids[4])
assert.deepEqual(await cards(0), [0, 4, 1, 2, 3, 5])
await page.dragAndDrop(card(8), card(0), { sourcePosition: { x: 8, y: 40 }, targetPosition: { x: 200, y: 60 } })
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 7)
assert.deepEqual(await cards(0), [0, 8, 4, 1, 2, 3, 5])
await page.dragAndDrop(card(0), '.cards:last-child .new-card', { sourcePosition: { x: 8, y: 40 } })
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 6)
assert.deepEqual(await cards(1), [6, 7, 0])
step('dragging cards changes the book')

await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(1)); await wait(200)
await page.click(`${card(4)} .icon-button[aria-label^="Open"]`, { modifiers: ['Control'] })
await page.waitForSelector(`.pane:nth-child(2) [data-chapter="${ids[4]}"] .tiptap`)
await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' }); await shot(page, '4-split-dark')
await page.click('.pane:nth-child(2) .tiptap'); await page.keyboard.type('hello ')
await page.click(`${card(1)} .icon-button[aria-label^="Open"]`)
await page.waitForSelector(`.pane:nth-child(1) [data-chapter="${ids[1]}"] .tiptap`)
await command(run, 'board'); await page.waitForSelector('.card')
await page.click('.cards >> nth=0 >> .new-card button'); await wait(300)
await page.keyboard.type('Brand new')
await page.waitForFunction(() => [...document.querySelectorAll('ol .row b')].at(-1).textContent === 'Brand new')
step('open a card here or to the side; new cards')
// The toolbar shows only beside text
if (await page.locator('.pane').count() > 1) { await page.locator('.pane [aria-label^=Close]').last().click(); await wait(200) }
const shown = async (view, expected) => { await page.click(`.tabs button:text-is("${view}")`); await wait(200); assert.equal(await page.locator('.toolbar').count(), expected, view) }
await shown('Outline', 0); await shown('Characters', 0); await shown('Book', 1)
await page.click('.tabs button:text-is("Outline")', { modifiers: ['Control'] }); await wait(200)
assert.equal(await page.locator('.toolbar').count(), 1)
step('the toolbar is there for text, also side by side, and gone on the outline and chart')
assert.deepEqual(run.problems, [])
await quit(run)
console.log('Stage 4 passed')
