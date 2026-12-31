// Import and export, checked with other programs: pandoc and LibreOffice make the
// files that go in; pandoc, pdftotext and (if EPUBCHECK is set) epubcheck read what comes out.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { newFolder, query, quit, start, wait } from './harness.mjs'

const shots = process.env.SHOTS
const shot = async (page, name) => { if (shots) { await wait(300); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
const step = (name) => console.log('✓', name)
const sh = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' })
const data = newFolder()
const f = (name) => path.join(data, name)

fs.writeFileSync(f('anna.md'), `# The road north\n\nSnow had *fallen* & the **road** was gone.\n\n“Æbler og øl,” said Åse.\n\n\\* \\* \\*\n\nLater.\n\n# Two doors\n\nShe counted the doors.\n\n# A letter\n\nOnly one line.\n\n1. First\n2. Second\n\n- ~~Dot~~\n`)
sh('pandoc', f('anna.md'), '-o', f('Anna.docx'))
sh('pandoc', f('anna.md'), '-o', f('raw.odt'))
sh('soffice', `-env:UserInstallation=file://${data}/lo`, '--headless', '--convert-to', 'docx:MS Word 2007 XML', '--outdir', data, f('raw.odt'))
sh('soffice', `-env:UserInstallation=file://${data}/lo`, '--headless', '--convert-to', 'odt', '--outdir', f('lo-out'), f('raw.docx'))
fs.renameSync(f('lo-out/raw.odt'), f('Bran.odt'))
fs.writeFileSync(f('Cleo.txt'), Buffer.from('Chapter 1\r\n\r\nIt was caf\xe9 weather.\r\n\r\nNothing moved.\r\n\r\nChapter 2\r\n\r\n***\r\n\r\nThe end.\r\n', 'latin1'))
fs.writeFileSync(f('old.doc'), 'x')

const run = await start(data)
const { page, app } = run
const menu = (label) => app.evaluate(({ Menu }, l) => { for (const m of Menu.getApplicationMenu().items) for (const i of m.submenu.items) if (i.label === l) return void i.click() }, label)
const nextOpen = (paths) => app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: p }) }, paths)
const nextSave = (file) => app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async (_w, o) => { globalThis.suggested = o.defaultPath; return { canceled: false, filePath: p } } }, file)

await nextOpen([f('Anna.docx'), f('Bran.odt'), f('Cleo.txt'), f('raw.docx'), f('old.doc')])
await menu('Import…')
await page.waitForSelector('.import-file')
await shot(page, '3-import')
const found = await page.$$eval('.import-file', (s) => s.map((x) => [x.querySelector('input')?.value, x.querySelector('select')?.value, ...[...x.querySelectorAll('li b')].map((b) => b.textContent)]))
assert.deepEqual(found.slice(0, 3), [
  ['Anna', 'headings', 'The road north', 'Two doors', 'A letter'],
  ['Bran', 'headings', 'The road north', 'Two doors', 'A letter'],
  ['Cleo', 'chapterLines', 'Chapter 1', 'Chapter 2'],
])
assert.deepEqual(found[3].slice(2), ['The road north', 'Two doors', 'A letter'], 'docx written by LibreOffice')
assert.match(await page.textContent('.import-file:nth-of-type(5)'), /old Word format/)
await page.fill('.import-file:nth-of-type(4) input', '')
for (const n of [1, 2, 3]) await page.click(`.import-file:nth-of-type(4) li:nth-child(${n}) input`)
await page.check('.modal footer input')
assert.equal(await page.textContent('.modal .primary'), 'Import 8 chapters')
await page.click('.modal .primary')
await page.waitForFunction(() => document.querySelectorAll('ol .row').length === 8)
step('import .docx, .odt and .txt, split into chapters, one character per file')

const chapters = query(data, 'SELECT title, content, name FROM chapters LEFT JOIN characters ON characters.id = character_id ORDER BY chapters.rank').slice(1)
for (const at of [0, 3]) {
  const doc = JSON.parse(chapters[at].content)
  assert.deepEqual(doc.content.map((n) => n.type), ['paragraph', 'paragraph', 'horizontalRule', 'paragraph'], chapters[at].name)
  assert.deepEqual(doc.content[0].content.map((t) => [t.text, t.marks?.map((m) => m.type).join() ?? '']), [['Snow had ', ''], ['fallen', 'italic'], [' & the ', ''], ['road', 'bold'], [' was gone.', '']], chapters[at].name)
  assert.equal(doc.content[1].content[0].text, '“Æbler og øl,” said Åse.')
  assert.ok(doc.content[0].attrs.id)
}
assert.match(chapters[6].content, /café weather/)
assert.deepEqual(JSON.parse(chapters[6].content).content.length, 2, 'blank lines between paragraphs are not paragraphs')
for (const at of [2, 5]) {
  const doc = JSON.parse(chapters[at].content)
  assert.deepEqual(doc.content.map((n) => n.type), ['paragraph', 'orderedList', 'bulletList'], chapters[at].name + ' lists')
  assert.equal(doc.content[2].content[0].content[0].content[0].marks?.[0].type, 'strike', chapters[at].name)
}
step('lists and strikethrough survive')
step('bold, italic, breaks and special letters survive; paragraphs have ids')

async function exportAs(format) {
  const out = f(`out.${format}`)
  await nextSave(out)
  await page.click('.export')
  await page.click(`.choice label:has([value=${format}])`)
  await page.fill('.modal label:has-text("Book title") input', 'Snow & Salt')
  await page.fill('.modal label:has-text("Author") input', 'J. Writer')
  if (format === 'docx') await shot(page, '3-export')
  await page.click('.modal .primary')
  await page.waitForFunction(() => !document.querySelector('.modal') || document.querySelector('.modal .problem'))
  assert.equal(await page.locator('.modal .problem').count(), 0)
  return out
}
const word = sh('pandoc', await exportAs('docx'), '-t', 'markdown', '--wrap=none')
assert.match(word, /^# Anna\s+Snow had/m); assert.ok(!word.includes('The road north'), 'a working title stays out of the book')
assert.match(word, /Snow had \*fallen\* & the \*\*road\*\* was gone\./)
assert.match(word, /1\.\s+First\s+2\.\s+Second/); assert.match(word, /-\s+~~Dot~~/)
assert.equal(word.match(/^# (Anna|Bran|Cleo)$/gm).length, 8)
step('Word export, read back by pandoc')

const pdf = sh('pdftotext', '-layout', await exportAs('pdf'), '-')
assert.match(pdf, /Snow & Salt/); assert.ok(pdf.match(/^\s*Anna$/gm).length > 1); assert.match(pdf, /“Æbler og øl,” said Åse\./)
assert.match(sh('pdffonts', f('out.pdf')), /Liberation ?Serif|Times/i)
step('PDF export, read back by pdftotext, in the chosen font')

const epub = await exportAs('epub')
assert.match(sh('pandoc', epub, '-t', 'plain', '--wrap=none'), /“Æbler og øl,” said Åse\./)
if (process.env.EPUBCHECK) { execFileSync('java', ['-jar', process.env.EPUBCHECK, epub, '-q'], { stdio: 'inherit' }); step('EPUB passes the official epubcheck') }
step('EPUB export, read back by pandoc')

// Our own Word export must come back in unharmed.
await nextOpen([f('out.docx')])
await menu('Import…')
await page.waitForSelector('.import-file li')
assert.ok((await page.locator('.import-file li').count()) >= 8)
await page.keyboard.press('Escape')
step('our own Word file can be imported again')

// The two buttons, each suggesting the list it stands in
await page.click('.new button:has-text("Import")'); await page.waitForSelector('.import-file li')
assert.equal(await page.isChecked('.modal footer input'), true); await page.keyboard.press('Escape')
await menu('Chapter Overview'); await page.waitForSelector('.board'); await shot(page, '3-import-buttons')
await page.click('.column:last-child .import'); await page.waitForSelector('.import-file li')
assert.equal(await page.isChecked('.modal footer input'), false); await page.keyboard.press('Escape')
step('import from under the chapters and from "Not in the book"')

assert.deepEqual(run.problems, [])
if (shots) { sh('soffice', `-env:UserInstallation=file://${data}/lo`, '--headless', '--convert-to', 'pdf:writer_pdf_Export', '--outdir', f('w'), f('out.docx')); sh('pdftoppm', '-r', '40', '-png', '-l', '4', f('w/out.pdf'), path.join(shots, '3-word')); sh('pdftoppm', '-r', '40', '-png', '-l', '4', f('out.pdf'), path.join(shots, '3-pdf')) }
await quit(run)
console.log('Stage 3 passed')
