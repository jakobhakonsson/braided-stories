// The Characters tab: profiles, pictures, the chart and the lines in it.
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

await page.click('.tabs button:has-text("POV Characters")')
assert.equal(await page.locator('.person').count(), 3)
{ // Nobody yet: only the button, in the middle
  const other = await start(newFolder()); await other.page.click('.tabs button:has-text("POV Characters")'); await settle()
  const [x, middle] = await other.page.$eval('.add-character', (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, innerWidth / 2] })
  assert.ok(Math.abs(x - middle) < 8, `${x} of ${middle}`); assert.equal(await other.page.locator('.head').count(), 0)
  await other.page.click('.add-character'); await other.page.keyboard.type('Eve'); await other.page.keyboard.press('Enter'); await other.page.waitForSelector('.profile'); await other.page.keyboard.press('Escape'); await settle()
  assert.deepEqual((await other.page.$$eval('.heads b', (all) => all.sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x).map((b) => b.textContent))), ['Eve', 'Add character', 'No character'])
  assert.deepEqual(other.problems, []); await quit(other)
}
await settle()
{ // The button is one more place in the row, as large as the others, and the characters stay in the middle
  const at = await page.evaluate(() => { const b = (s) => [...document.querySelectorAll(s)].map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y, r.width, r.height] }); return { people: b('.person .portrait'), add: b('.add-character .portrait')[0], middle: innerWidth / 2 } })
  assert.deepEqual(at.add.slice(1), at.people[2].slice(1), 'same height and size'); assert.equal(at.add[0] - at.people[2][0], at.people[2][0] - at.people[1][0], 'same distance')
  assert.ok(Math.abs(at.people[1][0] - at.middle) < 8, `in the middle: ${at.people[1][0]} of ${at.middle}`)
  const before = await page.locator('.add-character .portrait').boundingBox()
  await shot(page, '8-add'); await page.click('.add-character'); await shot(page, '8-add-name')
  assert.deepEqual(await page.locator('.add-character .portrait').boundingBox(), before, 'nothing jumps')
  await page.keyboard.type('Nobody'); await page.keyboard.press('Escape'); await page.waitForSelector('button.add-character')
  assert.equal(query(data, 'SELECT count(*) AS n FROM characters')[0].n, 3)
}
await page.click('.add-character'); await page.keyboard.type('Dagny'); await page.keyboard.press('Enter')
await page.waitForSelector('.profile'); assert.equal(await page.inputValue('.profile .name'), 'Dagny')
assert.equal(await page.locator('.head').count(), 4)
step('the tab lists everyone, and adds a character')

await page.click('.person:has-text("Anna")')
await page.waitForFunction(() => document.querySelector('.profile .name').value === 'Anna')
assert.equal(await page.locator('.dot').count(), 9)
await page.locator('.head.open .profile').click({ position: { x: 5, y: 5 } }); await page.waitForSelector('.profile', { state: 'detached' })
await page.click('.person:has-text("Anna")'); await wait(400); await page.locator('.chart').click({ position: { x: 5, y: 300 } }); await page.waitForSelector('.profile', { state: 'detached' })
await page.click('.person:has-text("Bran")'); await page.waitForSelector('.profile'); await page.keyboard.press('Escape'); await page.waitForSelector('.profile', { state: 'detached' })
await page.click('.person:has-text("Anna")')
{ // The others move aside, and the dots stay in their rows and under their own heading
  await wait(500)
  const at = await page.evaluate(() => { const mid = (e) => { const r = e.getBoundingClientRect(); return r.x + r.width / 2 }; return { heads: [...document.querySelectorAll('.head')].map(mid), widths: [...document.querySelectorAll('.head')].map((h) => h.offsetWidth), firsts: [...document.querySelectorAll('.dot[aria-label*=", chapter 1."]')].map((d) => [mid(d), d.getBoundingClientRect().y]) } })
  assert.ok(at.widths[0] > 2 * at.widths[1]); at.firsts.forEach(([x, y], i) => { assert.ok(Math.abs(x - at.heads[i]) < 1, 'under its heading'); assert.ok(Math.abs(y - at.firsts[0][1]) < 1, 'one row') })
}
step('a heading opens in place; a click beside it, on its edge or Esc closes it')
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
{ // The colour: a grid behind a button; everywhere at once, and Ctrl+Z takes it back
  const all = () => query(data, 'SELECT name, colour FROM characters WHERE deleted_at IS NULL'), colour = (who = 'Anna Holm') => all().find((c) => c.name === who).colour, before = colour()
  assert.equal(new Set(all().map((c) => c.colour)).size, all().length, 'new characters all get their own')
  const open = async () => { await page.click('.colour-button'); await page.waitForSelector('.colours') }, focused = () => page.evaluate(() => document.activeElement.title)
  await open(); assert.equal(await page.locator('.colours button').count(), 80); assert.equal(await page.locator('.colours [aria-pressed=true] svg').count(), 1); assert.equal(await page.locator('.colours button > i').count(), all().length - 1)
  assert.equal(await page.locator('.colours button[title$="(Bran)"]').count(), 1); await shot(page, '8-colours')
  await page.keyboard.press('Escape'); await wait(100); assert.equal(await page.locator('.colours').count(), 0); assert.equal(await page.locator('.profile').count(), 1); assert.equal(colour(), before)
  await open(); await page.locator('.chart').click({ position: { x: 5, y: 300 } }); await wait(200); assert.equal(await page.locator('.colours').count(), 0); assert.equal(await page.locator('.profile').count(), 1, 'a click beside it only closes the grid')
  await open(); const from = await focused(); assert.ok(from.startsWith('Cornflower blue')); await page.keyboard.press('ArrowDown'); assert.equal(await focused(), 'Cornflower blue, darker'); await page.keyboard.press('ArrowRight'); assert.equal(await focused(), 'Blue, darker'); await page.keyboard.press('Enter'); await wait(300)
  assert.equal(colour(), '#0b5394'); assert.equal(await page.locator('.colours').count(), 0); assert.ok(await page.locator('.chart .dot[style*="#0b5394"]').count(), 'in the chart')
  await page.keyboard.press('Control+z'); await wait(300); assert.equal(colour(), before)
  await open(); await page.click('.colours button[title$="(Bran)"]'); await wait(300); assert.equal(colour(), colour('Bran'), 'two can share one')
  await page.click('.toast button'); await wait(300); assert.equal(colour(), before)
}
step('another colour, and back again')
await shot(page, '8-box')

await page.setInputFiles('.profile input[type=file]', { name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('not a picture') })
await page.waitForSelector('text=not a picture Braid can read')
assert.equal(query(data, "SELECT picture FROM characters WHERE name = 'Anna Holm'")[0].picture, row.picture)
step('a broken picture is refused and the old one stays')

await page.click('.read'); await page.waitForSelector('.section'); assert.equal(await page.locator('.section').count(), 3); assert.equal(await page.inputValue('.profile .name'), 'Anna Holm')
await shot(page, '8-profile')
step('from the box to the chapters')
await page.click('.tabs button:has-text("POV Characters")'); await page.waitForSelector('.person img')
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
await page.mouse.click(...await middle('Cleo, chapter 2')); await page.waitForSelector('.tiptap'); await page.click('.tabs button:has-text("POV Characters")')
step('a click on a dot opens the chapter')

// The same chart, with a row for every place in the book
const dots = () => page.$$eval('.dot', (all) => Object.fromEntries(all.map((d) => [d.getAttribute('aria-label').split('.')[0], [parseFloat(d.style.left), parseFloat(d.style.top)]])))
const before = await dots()
await page.click('.switch button:text-is("By book order")'); await wait(500)
const at = await dots(), inBook = 6
assert.equal(await page.locator('.place').count(), inBook); assert.equal(await page.locator('.dot').count(), 9)
assert.equal(new Set(Object.values(at).map(([, y]) => y).sort((a, b) => a - b).slice(0, inBook)).size, inBook, 'one chapter in each row')
assert.ok(at['Bran, chapter 1'][1] > at['Anna Holm, chapter 1'][1] && at['Cleo, chapter 1'][1] > at['Bran, chapter 1'][1])
const hollow = await page.$$eval('.dot.hollow', (all) => all.map((d) => parseFloat(d.style.top))), title = await page.$eval('.loose-title', (h) => parseFloat(h.style.top))
assert.equal(hollow.length, 3); assert.ok(hollow.every((y) => y > title)); assert.ok(Object.values(at).filter(([, y]) => y < title).length === inBook)
assert.equal(await page.locator('.link').count(), 2)
await page.mouse.move(...await line(0)); await page.waitForSelector('.tip.note'); await shot(page, '9-chart-book')
await drag('Bran, chapter 1', 'Cleo, chapter 3'); await page.waitForSelector('.note-editor'); await page.click('.note-editor .remove'); await wait(200)
await page.click('.tabs button:text-is("Book")'); await page.click('.tabs button:text-is("POV Characters")'); assert.equal(await page.locator('.place').count(), inBook, 'remembered')
await page.click('.switch button:text-is("By character")'); await wait(500); assert.deepEqual(await dots(), before)
step('by book order: a row for each place, what is not in the book apart, the same lines')
{ // From each chapter to the next in the book, unless both are the same character's
  await page.click('.switch button:text-is("By book order")'); await wait(500)
  const { chapters, orders } = await page.evaluate(() => window.braid.store('overview')), who = orders[0].chapterIds.map((id) => chapters.find((c) => c.id === id).characterId)
  const steps = who.slice(1).filter((w, i) => w !== who[i]).length, shown = () => page.locator('.step').count()
  assert.ok(steps > 0); assert.equal(await shown(), steps)
  const dot = `[data-dot="${orders[0].chapterIds[0]}"]`
  await page.hover(dot); assert.equal(await page.locator('.step.lit').count(), who[0] === who[1] ? 0 : 1); await page.mouse.move(2, 400)
  await page.click('.steps-button >> nth=0'); assert.equal(await shown(), 0); await page.click('.steps-button >> nth=0'); assert.equal(await shown(), steps)
  // Sorted, the characters stand in the order in which they first appear
  const people = () => page.$$eval('.person[data-person]', (all) => all.sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x).map((p) => p.dataset.person)), usual = await people()
  const sort = async (by) => { await page.selectOption('.sort-by select', { label: by }); await wait(400) }, met = [...new Set(who)].filter(Boolean), first = [...met, ...usual.filter((id) => !met.includes(id))]
  const settings = () => page.evaluate(() => window.braid.settings()), spots = () => page.$$eval('[data-dot]', (d) => d.map((x) => x.dataset.dot + ' ' + Math.round(x.getBoundingClientRect().x)).sort())
  assert.deepEqual(await page.$$eval('.sort-by option', (o) => o.map((x) => x.textContent)), ['Custom', 'First appearance'])
  // Dragged by the picture: only the heading follows the pointer, and letting go puts it there with all its dots
  const middle = async (id) => { const r = await page.locator(`[data-person="${id}"]`).boundingBox(); return [r.x + r.width / 2, r.y + 50] }
  const carry = async (id, onto, side, drop = true) => { const [x, y] = await middle(id), [to] = await middle(onto); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 9, y, { steps: 2 }); await page.mouse.move(to + side * 30, y, { steps: 6 }); if (drop) { await page.mouse.up(); await wait(450) } }
  const [a, b, c, ...rest] = usual, still = await spots()
  await carry(a, c, 1, false); assert.equal(await page.locator('.head.carried').count(), 1); assert.equal(await page.locator('.landing').count(), 1); assert.deepEqual(await spots(), still, 'nothing jumps while dragging'); await shot(page, '9-dragging')
  await page.keyboard.press('Escape'); await page.mouse.up(); await wait(300); assert.deepEqual(await people(), usual, 'Esc leaves it'); assert.equal(await page.locator('.head.open').count(), 0)
  await carry(a, c, 1); assert.deepEqual(await people(), [b, c, a, ...rest]); assert.equal(await page.locator('.head.open').count(), 0, 'a drag is not a click'); assert.notDeepEqual(await spots(), still, 'the dots came along')
  await carry(a, b, -1); assert.deepEqual(await people(), [a, b, c, ...rest]); await page.keyboard.press('Control+z'); await wait(400); assert.deepEqual(await people(), [b, c, a, ...rest], 'undone')
  const near = await spots(); await carry(b, b, 0); assert.deepEqual(await spots(), near, 'dropped where it was')
  await page.focus(`[data-person="${a}"]`); await page.keyboard.press('Alt+ArrowLeft'); await wait(400); await page.keyboard.press('Alt+ArrowLeft'); await wait(400); assert.deepEqual(await people(), usual, 'by keyboard, twice'); await page.keyboard.press('Alt+ArrowLeft'); await wait(200); assert.deepEqual(await people(), usual)
  await page.keyboard.press('Alt+ArrowRight'); await wait(400); const mine = await people(); assert.deepEqual(mine, [b, a, c, ...rest])
  // The other order does not touch yours, and nobody can be dragged there
  await sort('First appearance'); assert.deepEqual(await people(), first); await carry(first[0], first[1], 1); assert.deepEqual(await people(), first); await shot(page, '9-sorted')
  await page.evaluate(() => document.querySelector('.head.open') && document.querySelector('[aria-label="Close (Esc)"]').click()); await wait(300)
  assert.equal((await settings()).chartSort, 'first'); await sort('Custom'); assert.deepEqual(await people(), mine); assert.deepEqual((await settings()).chartOrder, mine)
  assert.deepEqual((await page.evaluate(() => window.braid.store('overview'))).characters.map((x) => x.id), usual, 'the order elsewhere stays')
  await page.click(`[data-person="${a}"]`); await wait(400); assert.equal(await page.locator('.head.open').count(), 1, 'a click still opens'); await page.keyboard.press('Escape'); await wait(400)
  await sort('First appearance'); await page.click('.switch button:text-is("By character")'); assert.equal(await shown(), 0); await wait(400)
  // By character has your own order too, and it is the same one
  assert.deepEqual(await people(), mine, 'your order in this view'); const here = await spots()
  await carry(a, c, 1, false); assert.deepEqual(await spots(), here, 'nothing jumps here either'); await shot(page, '9-dragging-by-character'); await page.keyboard.press('Escape'); await page.mouse.up(); await wait(300); assert.deepEqual(await people(), mine)
  await carry(a, c, 1); assert.deepEqual(await people(), [b, c, a, ...rest]); assert.equal(await page.locator('.head.open').count(), 0); assert.notDeepEqual(await spots(), here)
  await page.click('.switch button:text-is("By book order")'); await wait(400); assert.deepEqual(await people(), first, 'still sorted there'); await sort('Custom'); assert.deepEqual(await people(), [b, c, a, ...rest], 'one order for both')
  await page.click('.switch button:text-is("By character")'); await wait(400); await page.keyboard.press('Control+z'); await wait(400); assert.deepEqual(await people(), mine)
  await page.focus(`[data-person="${a}"]`); await page.keyboard.press('Alt+ArrowLeft'); await wait(400); assert.deepEqual(await people(), usual)
}
step('by character: the same order, and dragging there too')
step('by book order: a curve from each chapter to the next, which can be hidden')
step('by book order: drag the characters into your own order, or sort by first appearance')
await command(run, 'export'); await page.waitForSelector('.modal'); await page.keyboard.press('Escape')
await page.click('.more[aria-label="New chapter for Dagny"]'); await page.waitForSelector('.tiptap')
step('export and new chapter work from the tab')

await page.click('.tabs button:text-is("Book")'); await page.click('.people button:has-text("Anna Holm")'); await page.waitForSelector('.profile img')
step('the list at the bottom left opens the same page')
await quit(run)
run = await start(data); page = run.page
await page.waitForSelector('.profile img'); assert.match(await page.inputValue('.profile .description'), /^A smith/)
await page.hover('.profile .portrait'); await page.click('.profile [aria-label="Remove picture"]'); await page.waitForSelector('.profile .no-picture')
step('it is all there after a restart, and a picture can be removed')
// Deleting a character: asked first, its chapters go along, and all of it comes back
await run.app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light' })
await page.click('.tabs button:text-is("Book")')
const people = () => page.$$eval('.people .row b', (all) => all.map((b) => b.textContent)), rows = () => page.locator('.sidebar .list:not([aria-label="POV Characters"]) > .row').count()
const names = await people(), chapters = await rows(), gone = names.at(-1), its = Number(await page.textContent('.people .row:last-child small'))
const ask = async () => { await page.hover('.people .row:last-child'); await page.click('.people .row:last-child .row-menu > button'); await page.click('.popover button:has-text("Delete character")'); await page.waitForSelector('.question') }
assert.ok(its > 0); await ask(); await shot(page, '8-delete')
assert.equal(await page.textContent('.question .primary'), `Delete ${gone} and ${its} ${its === 1 ? 'chapter' : 'chapters'}`)
assert.ok(await page.isDisabled('.question .primary')); await page.keyboard.type(gone.slice(0, 2)); await page.keyboard.press('Enter'); await wait(150); assert.ok(await page.isDisabled('.question .primary'), 'only the whole name')
await page.click('.question footer button:first-child'); await page.waitForSelector('.question', { state: 'detached' }); assert.deepEqual(await people(), names)
await ask(); await page.keyboard.type(` ${gone.toUpperCase()} `); await page.keyboard.press('Enter'); await page.waitForFunction((n) => document.querySelectorAll('.people .row').length === n, names.length - 1)
assert.equal(await rows(), chapters - its)
await page.click('.toast button'); await page.waitForFunction((n) => document.querySelectorAll('.people .row').length === n, names.length); assert.equal(await rows(), chapters)
await page.click('.people .row:last-child .main'); await page.waitForSelector('.profile'); await page.click('.profile > .row-menu > button'); await shot(page, '8-more'); await page.click('.popover button:has-text("Delete character")'); await page.waitForSelector('.question'); await page.keyboard.type(gone); await page.click('.question .primary')
await page.waitForSelector('.profile', { state: 'detached' }); await page.waitForSelector('.section') // the book, as they have no page any more
await command(run, 'bin'); await page.waitForSelector('.bin li'); await page.locator('.bin li', { hasText: gone }).first().locator('button').click(); await page.waitForFunction((n) => document.querySelectorAll('.people .row').length === n, names.length); await page.keyboard.press('Escape')
assert.equal(await rows(), chapters - its + 1)
await page.click('.tabs button:text-is("POV Characters")'); await page.click('.add-character'); await page.keyboard.type('Nobody yet'); await page.keyboard.press('Enter'); await page.waitForSelector('.profile'); await page.click('.profile > .row-menu > button'); await page.click('.popover button:has-text("Delete character")')
await page.waitForSelector('.question'); assert.equal(await page.locator('.question input').count(), 0, 'without chapters there is nothing to type'); await page.click('.question .primary'); await page.waitForFunction(() => !document.querySelector('.people')?.textContent.includes('Nobody yet'))
step('delete a character with its chapters, undo it, or bring it back with one of them')

assert.deepEqual(run.problems, [])
await quit(run)
console.log('Characters passed')
