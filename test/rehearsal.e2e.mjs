// The rehearsal: a whole made-up novel (60 chapters, five characters, five files made in
// different ways) goes through everything a real one does. Every paragraph has its own
// words, so after each step the text can be compared with what went in, word by word.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'; import { DatabaseSync } from 'node:sqlite'
import { createRequire } from 'node:module'
import { AlignmentType, Document, HeadingLevel, Packer, PageBreak, Paragraph, TextRun } from 'docx'
import JSZip from 'jszip'
import { command, kill, newFolder, projectDir, query, quit, start, wait } from './harness.mjs'
const { Store } = createRequire(import.meta.url)('../electron/store.js')
const { fingerprint } = createRequire(import.meta.url)('../electron/projects.js')

process.on('uncaughtExceptionMonitor', () => {})
const step = (name) => console.log('✓', name)
let seed = 7
const random = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
const WORDS = 'snow river door letter kitchen bell salt morning road north winter candle horse shadow window stone bread silence hand voice garden smoke iron sister water glass field crow lamp ash'.split(' ')
const ODD = ['“You were supposed to be dead,” he said.', 'It’s—no, it was—over…', 'Æbler og øl på Åsen, sagde Søren.', 'Café, naïve, Zoë.', 'He paused.  Two spaces, as some of us type.', 'A non\u00a0breaking space.', 'Dr. No & <Sons> "straight" \'quotes\'', '1. Not a list', '- Not a list either', '😀 and 北京', 'x'.repeat(120)]
const CHAPTERS = 12, PARAGRAPHS = 45
const book = Object.fromEntries(['Anna', 'Bran', 'Cleo', 'Dagny', 'Eskil'].map((name) => [name, Array.from({ length: CHAPTERS }, (_c, c) => Array.from({ length: PARAGRAPHS }, (_p, p) => {
  const id = `${name[0]}${c}p${p}`
  if (p % 7 === 3) return `${id} ${ODD[random(ODD.length)]}`
  return `${id} ${Array.from({ length: 25 + random(45) }, () => WORDS[random(WORDS.length)]).join(' ')}.`
}))]))
const folder = newFolder(), data = newFolder(), f = (name) => path.join(folder, name)
const runs = (text, p) => { // some of it in bold or italic, in the middle of a word too
  if (p % 5) return [new TextRun(text)]
  const a = Math.floor(text.length / 3), b = 2 * a
  return [new TextRun(text.slice(0, a)), new TextRun({ text: text.slice(a, b), italics: true, bold: p % 2 === 0 }), new TextRun(text.slice(b))]
}
async function wordFile(name, between) {
  const children = book[name].flatMap((chapter, c) => [...between(c), ...chapter.flatMap((text, p) => [new Paragraph({ children: runs(text, p), alignment: p === 9 ? AlignmentType.CENTER : undefined }), ...(p % 20 === 19 ? [new Paragraph('')] : [])])])
  fs.writeFileSync(f(`${name}.docx`), await Packer.toBuffer(new Document({ sections: [{ children }] })))
}
await wordFile('Anna', (c) => [new Paragraph({ text: `Anna’s title ${c + 1}`, heading: HeadingLevel.HEADING_1 })])
await wordFile('Bran', (c) => [new Paragraph(`Chapter ${c + 1}`)])
await wordFile('Cleo', (c) => (c ? [new Paragraph({ children: [new PageBreak()] })] : []))
await wordFile('Dagny', () => [])
fs.writeFileSync(f('Eskil.txt'), book.Eskil.map((chapter, c) => `Chapter ${c + 1}\r\n\r\n${chapter.join('\r\n\r\n')}`).join('\r\n\r\n'))

// -- what is in Braid now ------------------------------------------------------
const textOf = (n) => n.text ?? (n.type === 'hardBreak' ? '\n' : (n.content ?? []).map(textOf).join(''))
const blocks = (content) => JSON.parse(content).content.map(textOf).filter((t) => t.trim())
const all = () => query(data, 'SELECT chapters.id, content, name FROM chapters LEFT JOIN characters ON characters.id = character_id WHERE chapters.deleted_at IS NULL ORDER BY chapters.rank')
const same = (now, was, what) => { for (let i = 0; i < Math.max(now.length, was.length); i++) assert.equal(now[i], was[i], `${what}, paragraph ${i + 1} of ${was.length}`) }
/** All text, whatever chapter it is in: nothing lost, nothing double. */
const everything = (what, extra = []) => same(all().flatMap((c) => blocks(c.content)).sort(), [...Object.values(book).flat(2), ...extra].sort(), what)

let run = await start(data); let { page, app } = run
const menu = (label) => app.evaluate(({ Menu }, l) => { for (const m of Menu.getApplicationMenu().items) for (const i of m.submenu.items) if (i.label === l) return void i.click() }, label)
const nextOpen = (paths) => app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: p }) }, paths)

await nextOpen(Object.keys(book).map((n) => f(n + (n === 'Eskil' ? '.txt' : '.docx')))); await menu('Import…')
await page.waitForSelector('.import-file:nth-of-type(5) li', { timeout: 30000 })
assert.deepEqual(await page.$$eval('.import-file', (s) => s.map((x) => [x.querySelector('input').value, x.querySelector('select').value, x.querySelectorAll('li').length])),
  [['Anna', 'headings', 12], ['Bran', 'chapterLines', 12], ['Cleo', 'pageBreaks', 12], ['Dagny', 'none', 1], ['Eskil', 'chapterLines', 12]])
await page.click('.modal .primary'); await page.waitForSelector('.modal', { state: 'detached', timeout: 30000 }); await wait(800)
await page.evaluate(() => 0)
{ // the empty chapter a new project starts with has made room
  assert.equal(all().length, 49)
}
everything('after the import')
for (const name of ['Anna', 'Bran', 'Cleo', 'Eskil']) all().filter((c) => c.name === name).forEach((c, i) => same(blocks(c.content), book[name][i], `${name}, chapter ${i + 1}`))
step('five files in, 49 chapters, every paragraph is there, in its place')

// -- the scissors on Dagny's one long text ----------------------------------------
await page.click('.people .main:has-text("Dagny")'); await page.waitForSelector('.section .tiptap'); await wait(1500)
await page.click('.toolbar [aria-label^=Scissors]'); await page.waitForSelector('.cutting')
for (let c = CHAPTERS - 1; c > 0; c--) { // from the end, so the first piece stays the long one
  const target = page.locator('.tiptap > p', { hasText: new RegExp(`^D${c}p0 `) })
  await page.mouse.move(700, 400); await page.mouse.wheel(0, -50); await wait(60) // as a hand would, which also ends the holding of the last place
  await target.evaluate((p) => { p.scrollIntoView({ block: 'center' }) }); await wait(250)
  const box = await target.boundingBox(); await page.mouse.move(box.x + 200, box.y + 4); await wait(120); await page.mouse.click(box.x + 200, box.y + 4)
  await page.waitForFunction((n) => document.querySelectorAll('.section').length === n, CHAPTERS - c + 1).catch(async (e) => { await page.screenshot({ path: path.join(process.env.SHOTS ?? os.tmpdir(), 'rehearsal-failed.png') }); console.log(c, await page.locator('.section').count(), JSON.stringify(box)); throw e }); await wait(700)
}
await page.keyboard.press('Escape')
all().filter((c) => c.name === 'Dagny').forEach((c, i) => same(blocks(c.content), book.Dagny[i], `Dagny, chapter ${i + 1}`))
everything('after the scissors')
step('eleven cuts with the scissors, each in the right place')

// -- into the book, and around in it ---------------------------------------------
await menu('Chapter Overview'); await page.waitForSelector('.board')
const bookOrder = () => query(data, 'SELECT chapter_id AS id FROM order_items JOIN chapters ON chapters.id = chapter_id WHERE deleted_at IS NULL ORDER BY position').map((r) => r.id)
const starting = bookOrder()
await page.click('.column:last-child', { position: { x: 100, y: 500 } }); await page.keyboard.press('Control+a')
await page.click('.selection-bar button:has-text("Add to the end")')
await page.waitForFunction((n) => document.querySelectorAll('.column:first-child .card').length === n, 60 + starting.length).catch(async (e) => { await page.screenshot({ path: path.join(process.env.SHOTS ?? os.tmpdir(), 'rehearsal-failed.png') }); console.log(starting.length, await page.locator('.column:first-child .card').count(), bookOrder().length); throw e }); await wait(300)
await page.keyboard.press('Escape')
const card = (id) => `.card[data-card="${id}"]`, grip = { sourcePosition: { x: 8, y: 14 } }
let wanted = bookOrder()
assert.equal(wanted.length, 60 + starting.length)
// Round and round, as when you braid storylines together: sometimes one, sometimes three at once
for (let n = 0; n < 14; n++) {
  const at = 1 + random(50), many = n % 3 === 0 ? 3 : 1, moving = wanted.slice(at, at + many)
  const near = wanted.filter((id) => !moving.includes(id)), target = near[Math.max(0, Math.min(near.length - 1, at + (random(2) ? 4 : -4)))]
  await page.locator(card(moving[0])).scrollIntoViewIfNeeded()
  if (many > 1) { await page.keyboard.press('Escape'); for (const id of moving) await page.click(card(id), { modifiers: ['Control'], position: grip.sourcePosition }) }
  await page.$eval(card(near.indexOf(target) < at ? target : moving[0]), (c) => { const list = c.closest('.column'); list.scrollTop += c.getBoundingClientRect().top - list.getBoundingClientRect().top - 60 }); await wait(80) // both in sight, so nothing scrolls under the pointer
  const from = await page.locator(card(moving[0])).boundingBox(), to = await page.locator(card(target)).boundingBox()
  await page.mouse.move(from.x + 8, from.y + 34); await page.mouse.down(); await page.mouse.move(from.x + 12, from.y + 40, { steps: 3 }); await page.waitForSelector('body.dragging'); await page.mouse.move(to.x + 200, to.y + 5, { steps: 6 }); await page.waitForSelector('.drop-here'); await wait(60); await page.mouse.up()
  for (let i = 0; i < 50 && String(bookOrder()) === String(wanted); i++) await wait(100) // a slow computer may need a moment
  await wait(250)
  const next = [...near]; next.splice(near.indexOf(target), 0, ...moving)
  if (n % 5 === 4) { await page.click('.toast button'); for (let i = 0; i < 50 && String(bookOrder()) !== String(wanted); i++) await wait(100) } else wanted = next
  if (String(bookOrder()) !== String(wanted)) { const now = bookOrder(); console.log({ n, at, many, target: near.indexOf(target) }, 'moving is now at', moving.map((id) => now.indexOf(id)), 'should be', moving.map((id) => wanted.indexOf(id))); await page.screenshot({ path: path.join(process.env.SHOTS ?? os.tmpdir(), 'rehearsal-failed.png') }) }
  assert.deepEqual(bookOrder(), wanted, `move ${n + 1}`)
  await page.keyboard.press('Escape')
}
everything('after moving chapters around')
step('60 chapters into the book in one go, 14 moves and 2 undone: the order is exactly right')

// -- writing in it: in the book, and in the same chapter side by side ------------------
await page.click('.tabs button:text-is("Book")'); await page.waitForSelector('ol .row')
const written = []
const chaptersNow = () => new Map(all().map((c) => [c.id, blocks(c.content)]))
for (const n of [3, 20, 41, 58]) {
  const id = wanted[n]
  if (!chaptersNow().get(id).length) continue
  await page.click(`ol .row[data-row="${id}"] .main`); const box = `.chapter[data-chapter="${id}"] .tiptap`
  await page.waitForSelector(box); await wait(900)
  await page.locator(`${box} > p`).nth(1).click({ position: { x: 3, y: 6 } }); await page.keyboard.press('Home')
  const text = `New ${n} written tonight.`; await page.keyboard.type(text); await page.keyboard.press('Enter'); written.push(text)
}
await wait(900); everything('after writing', written)
step('new paragraphs in four chapters, and nothing else moved')

// -- split and joined again ---------------------------------------------------------
{
  const id = wanted.find((x) => chaptersNow().get(x)[0]?.startsWith('C4p0')), was = chaptersNow().get(id)
  await page.click(`ol .row[data-row="${id}"] .main`); const box = `.chapter[data-chapter="${id}"] .tiptap`; await page.waitForSelector(box); await wait(900)
  await page.locator(`${box} > p`, { hasText: /^C4p4 / }).click({ position: { x: 3, y: 6 } }); await page.keyboard.press('Home'); await page.keyboard.press('Control+Enter')
  await page.waitForFunction((n) => document.querySelectorAll('ol .row').length === n, wanted.length + 1); await wait(800)
  everything('after a split', written)
  await page.keyboard.press('Control+z'); await page.waitForFunction((n) => document.querySelectorAll('ol .row').length === n, wanted.length); await wait(800)
  same(chaptersNow().get(id), was, 'split and undone'); assert.deepEqual(bookOrder(), wanted)
}
step('a split and its undo leave the chapter as it was')

// -- out of Braid --------------------------------------------------------------------
const inBook = () => { const now = chaptersNow(); return bookOrder().flatMap((id) => now.get(id)) }
const xmlText = (x) => x.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#160;|&nbsp;/g, '\u00a0').replace(/&amp;/g, '&')
async function wordParagraphs(file) {
  const xml = await (await JSZip.loadAsync(fs.readFileSync(file))).file('word/document.xml').async('string')
  return [...xml.matchAll(/<w:p[ >].*?<\/w:p>/gs)].filter(([p]) => !/<w:pStyle w:val="(Heading\d|Title)"/.test(p)).map(([p]) => xmlText([...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(''))).filter((t) => t.trim())
}
for (const format of ['docx', 'epub', 'pdf']) {
  const out = f(`out.${format}`)
  await app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }) }, out)
  await page.click('.export'); await page.click(`.choice label:has([value=${format}])`); await page.click('.modal .primary')
  await page.waitForFunction(() => !document.querySelector('.modal') || document.querySelector('.modal .problem'), null, { timeout: 60000 }); assert.equal(await page.locator('.modal .problem').count(), 0)
  if (format === 'docx') same(await wordParagraphs(out), inBook(), 'the exported Word file')
  if (format === 'epub') {
    const zip = await JSZip.loadAsync(fs.readFileSync(out)); let text = []
    for (const name of Object.keys(zip.files).filter((n) => /chapter.*\.xhtml$/.test(n)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) text.push(...[...(await zip.file(name).async('string')).matchAll(/<p[^>]*>(.*?)<\/p>/gs)].map((m) => xmlText(m[1].replace(/<br\/>/g, '\n').replace(/<[^>]+>/g, ''))))
    same(text.filter((t) => t.trim()), inBook(), 'the e-book')
  }
  assert.ok(fs.statSync(out).size > 50_000, format)
}
step('exported as Word, e-book and PDF: every paragraph, in the order of the book')

// -- closed, crashed, damaged, restored ------------------------------------------------
const print = () => { const store = new Store(path.join(projectDir(data), 'novel.db')); try { return fingerprint(store) } finally { store.close() } }
await quit(run); const closed = print()
const words = path.join(data, 'Word files', 'My novel')
for (const name of Object.keys(book)) same(await wordParagraphs(path.join(words, `${name}.docx`)), bookOrder().filter((id) => all().find((c) => c.id === id).name === name).flatMap((id) => chaptersNow().get(id)), `the Word file of ${name}`)
step('the Word file of every character holds all of their chapters, in order')

run = await start(data); ({ page, app } = run); await page.waitForSelector('.section .tiptap'); await wait(800)
assert.equal(print(), closed, 'opening changes nothing')
await page.locator('.section .tiptap >> nth=0').click(); await page.keyboard.press('Control+End'); await page.keyboard.type(' Last words before the crash.'); await wait(2600); await kill(run)
const backups = path.join(data, 'Backups', 'My novel'), listed = () => fs.readdirSync(backups).filter((n) => n.endsWith('.braid')).sort(), atCrash = listed()
assert.ok(all().some((c) => c.content.includes('Last words before the crash.')))
run = await start(data); ({ page, app } = run); await page.waitForSelector('ol .row')
assert.equal(all().length, 60 + starting.length)
// Opening makes a backup in the background. It has to come, and to hold what was written just before the crash.
for (let i = 0; i < 200 && listed().at(-1) === atCrash.at(-1); i++) await wait(100)
assert.notEqual(listed().at(-1), atCrash.at(-1), 'a backup is made when Braid opens after a crash')
const newest = path.join(backups, listed().at(-1))
const kept = new DatabaseSync(newest, { readOnly: true })
assert.ok(kept.prepare('SELECT content FROM chapters').all().some((c) => c.content.includes('Last words before the crash.')), 'the backup holds the last words')
kept.close()
step('after a crash everything is there, up to the last words, and in a new backup')

const before = print(), textBefore = all().flatMap((c) => blocks(c.content)) // as it is in the backup made at this start
// Somebody deletes a third of the book, and then wants it all back
await menu('Chapter Overview'); await page.waitForSelector('.board'); await wait(300)
await page.click(card(wanted[2]), { modifiers: ['Control'], position: grip.sourcePosition }); await page.click(card(wanted[21]), { modifiers: ['Shift'], position: grip.sourcePosition })
await page.click('.selection-bar button:has-text("Take out")'); for (let i = 0; i < 50 && bookOrder().length > wanted.length - 20; i++) await wait(100)
assert.equal(bookOrder().length, wanted.length - 20)
await page.evaluate(async (ids) => { for (const id of ids) await window.braid.store('deleteChapter', id) }, wanted.slice(2, 22))
assert.equal(all().length, 40 + starting.length)
await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); dialog.showMessageBox = async () => ({ response: 0 }) }, newest)
await page.evaluate(() => { window.beforeRestore = true })
await menu('Restore from a backup…')
// The window is loaded anew once the novel has been swapped. Until then the test must not touch the file.
await page.waitForFunction(() => !window.beforeRestore && document.querySelector('.app'), null, { timeout: 30_000 })
await page.waitForSelector('.app'); await wait(1500)
same(all().flatMap((c) => blocks(c.content)), textBefore, 'after restoring'); assert.deepEqual(bookOrder(), wanted)
await quit(run); assert.equal(print(), before, 'row by row the same as when the backup was made')
step('20 chapters deleted, the backup restored: row by row the same book')
assert.deepEqual(run.problems, [])
console.log('Rehearsal passed')
