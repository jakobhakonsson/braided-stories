// Several chapters at once: picking, dragging, the bar, undo, and the filter in the outline.
import assert from 'node:assert/strict'
import path from 'node:path'
import { command, newFolder, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const shots = process.env.SHOTS
const step = (name) => console.log('✓', name)
const data = newFolder(); const { ids } = novel(data) // 0–5 are in the book, 6–8 are not; Anna, Bran, Cleo in turn
const run = await start(data); const { page } = run
const shot = async (name) => { if (shots) { await wait(300); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
const cards = (k) => page.$$eval(`.cards >> nth=${k} >> .card`, (c) => c.map((x) => x.dataset.card)).then((l) => l.map((id) => ids.indexOf(id)))
const picked = () => page.$$eval('[data-selected]', (c) => c.filter((x) => x.checkVisibility() && x.getBoundingClientRect().width > 40 && x.closest('.board, .with-sidebar')).map((x) => x.dataset.row)).then((l) => l.map((id) => ids.indexOf(id)))
const card = (i) => `.card[data-card="${ids[i]}"]`
const grab = { sourcePosition: { x: 8, y: 14 } }
const settled = async (k, want) => { for (let i = 0; i < 40 && String(await cards(k)) !== String(want); i++) await wait(50); assert.deepEqual(await cards(k), want) }
const undo = async () => { await page.click('.toast button'); await settled(0, [0, 1, 2, 3, 4, 5]); await settled(1, [6, 7, 8]) }

await page.click('.tabs button:text-is("Chapter Overview")'); await page.waitForSelector('.card')
await page.click(`${card(6)} small`, { modifiers: ['Control'] }); await page.click(`${card(8)} .chip`, { modifiers: ['Control'] })
assert.deepEqual(await picked(), [6, 8]); assert.equal(await page.evaluate(() => document.activeElement === document.body), true); assert.equal(await page.locator('.popover:popover-open').count(), 0)
await page.click(`${card(6)} .chip`, { modifiers: ['Control'] }); assert.deepEqual(await picked(), [8])
await page.keyboard.press('Escape'); assert.deepEqual(await picked(), [])
await page.click(card(1), { modifiers: ['Control'], position: grab.sourcePosition }); await page.click(card(4), { modifiers: ['Shift'], position: grab.sourcePosition }); assert.deepEqual(await picked(), [1, 2, 3, 4])
await page.click(`${card(2)} .chip`); await page.click(`${card(2)} [aria-label="Chapter menu"]`); await page.click('.row-menu button:has-text("Write a summary")'); assert.deepEqual(await picked(), []); await page.keyboard.type('Still typing here'); assert.equal(await page.inputValue(`${card(2)} .synopsis`), 'Still typing here')
await page.keyboard.press('Control+a'); assert.deepEqual(await picked(), []); await page.keyboard.press('Escape')
await page.click('.column:last-child', { position: { x: 100, y: 500 } }); await page.keyboard.press('Control+a'); assert.deepEqual(await picked(), [6, 7, 8])
step('Ctrl, Shift, Ctrl+A and Esc pick chapters; a click in the text still edits it')

await shot('12-picked')
await page.dragAndDrop(card(7), card(1), { ...grab, targetPosition: { x: 200, y: 5 } })
await settled(0, [0, 6, 7, 8, 1, 2, 3, 4, 5]); assert.match(await page.textContent('.toast'), /3 chapters are in the book/); assert.equal(await page.locator('.drag-count').count(), 0)
await undo(); step('dragging one moves all of them, in order, and one undo brings them back')
await page.keyboard.press('Escape')
for (const i of [4, 1]) await page.click(card(i), { modifiers: ['Control'], position: grab.sourcePosition })
await page.dragAndDrop(card(4), card(1), { ...grab, targetPosition: { x: 200, y: 5 } }); await settled(0, [0, 1, 4, 2, 3, 5]); await undo()
await page.dragAndDrop(card(1), '.column:last-child .new-card', grab); await settled(0, [0, 2, 3, 5]); await settled(1, [6, 7, 8, 1, 4]); await undo()
await page.dragAndDrop(card(3), card(0), { ...grab, targetPosition: { x: 200, y: 5 } }); await settled(0, [3, 0, 1, 2, 4, 5]); assert.deepEqual(await picked(), [])
await undo(); step('within the book, out of it, and a card that was not picked moves alone')

const only = (name) => page.click(`.filter button[title="${name}"]`)
assert.deepEqual(await page.$$eval('.filter button', (b) => b.map((x) => x.getAttribute('aria-label') ?? x.textContent)), ['All', 'Anna, 1', 'Bran, 1', 'Cleo, 1'])
await only('Bran'); assert.deepEqual(await cards(1), [7]); await only('Cleo'); assert.deepEqual(await cards(1), [7, 8])
await page.click('.column:last-child', { position: { x: 100, y: 500 } }); await page.keyboard.press('Control+a'); assert.deepEqual(await picked(), [7, 8])
await page.keyboard.press('Escape')
const all = (where) => page.locator(`${where} .select-all`), says = (where) => all(where).textContent(), [left, right] = ['.column:first-child', '.column:last-child']
await page.mouse.move(5, 300); assert.equal(await page.$eval(`${right} .select-list`, (e) => getComputedStyle(e).opacity), '0'); await page.hover(right); assert.equal(await page.$eval(`${right} .select-list`, (e) => getComputedStyle(e).opacity), '1')
assert.equal(await says(right), 'Select these 2'); await all(right).click(); assert.deepEqual(await picked(), [7, 8]); assert.equal(await says(right), 'Deselect these 2'); await shot('13-outline')
await all(left).click(); assert.deepEqual(await picked(), [0, 1, 2, 3, 4, 5, 7, 8]); await all(right).click(); assert.deepEqual(await picked(), [0, 1, 2, 3, 4, 5]); assert.equal(await says(left), 'Deselect all'); await all(left).click(); assert.deepEqual(await picked(), []); await all(right).click()
await only('Cleo'); assert.deepEqual(await picked(), [7]); await only('Cleo'); await page.click(card(8), { modifiers: ['Control'], position: grab.sourcePosition })
await shot('12-filter')
await page.click('.selection-bar button:has-text("Add to the end")'); await settled(0, [0, 1, 2, 3, 4, 5, 7, 8]); await settled(1, [6]) // nobody left to show: everyone again
await page.click('.toast button'); await settled(1, [7, 8])
await page.dragAndDrop(card(0), '.column:last-child .new-card', grab); await settled(1, [6, 7, 8, 0]) // Anna joins, so it is not lost
assert.equal(await page.getAttribute('.filter button[title="Anna"]', 'aria-pressed'), 'true')
await page.click('.toast button'); await page.click('.filter button:text-is("All")'); await settled(1, [6, 7, 8])
step('the filter: only those characters are shown and picked, and what arrives stays in sight')

await page.click('.tabs button:text-is("Book")'); await page.waitForSelector('.section')
const row = (i) => `.sidebar .row[data-row="${ids[i]}"]`
await page.click(`${row(6)} .main`, { modifiers: ['Control'] }); await page.click(`${row(8)} .main`, { modifiers: ['Shift'] }); assert.deepEqual(await picked(), [6, 7, 8])
await shot('12-sidebar')
await page.dragAndDrop(row(6), row(0), { targetPosition: { x: 60, y: 3 } })
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 9)
assert.deepEqual((await page.$$eval('ol .row', (r) => r.map((x) => x.dataset.row))).map((id) => ids.indexOf(id)), [6, 7, 8, 0, 1, 2, 3, 4, 5])
await page.hover(row(7)); await page.click(`${row(7)} .row-menu button`); await page.click('.popover .option:has-text("Take 3 chapters out") button')
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 6)
await page.click(`${row(3)} .main`); assert.deepEqual(await picked(), [])
await all('.shelf').click(); assert.deepEqual(await picked(), [6, 7, 8]); await shot('13-sidebar'); await all('.shelf').click(); assert.deepEqual(await picked(), [])
await all('.sidebar .heading').click(); assert.deepEqual(await picked(), [0, 1, 2, 3, 4, 5]); await page.keyboard.press('Escape'); assert.equal(await says('.sidebar .heading'), 'Select all')
step('the same in the list on the left')

for (const i of [6, 7, 8]) { await page.hover(row(i)); await page.click(`${row(i)} .row-menu button`); await page.click('.popover .option:has-text("Delete") button'); await page.waitForSelector(row(i), { state: 'detached' }) }
await command(run, 'bin'); await page.waitForSelector('.bin li'); assert.equal(await page.locator('.modal .primary').count(), 0)
await all('.modal').click(); assert.equal(await page.textContent('.modal .primary'), 'Restore 4 chapters'); await page.uncheck('.bin li:last-child input'); assert.equal(await says('.modal'), 'Select all'); await shot('13-bin')
await page.click('.modal .primary'); await page.waitForFunction(() => document.querySelectorAll('.bin li').length === 1); assert.equal(await page.locator('.shelf .row').count(), 3); await page.keyboard.press('Escape')
step('several deleted chapters come back at once')
assert.deepEqual(run.problems, [])
await quit(run)
console.log('Several passed')
