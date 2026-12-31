// Sending a text out, and taking in what others suggest: the whole way, in the real app.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import JSZip from 'jszip'
import { command, newFolder, query, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const shots = process.env.SHOTS
const shot = async (name) => { if (shots) { await wait(350); await page.screenshot({ path: path.join(shots, name + '.png') }) } }
const step = (name) => console.log('✓', name)
const data = newFolder(); const { ids } = novel(data)
const PROSE = ['Snow had fallen all night, and by morning the road to the harbour was gone. Anna stood at the window and counted the masts. There should have been seven of them.', 'She counted them twice, very slowly, and then a third time. Behind her the kettle began to sing, and nobody got up to take it off the stove.', '“You were supposed to be back on Tuesday,” said her father. He did not look at her when he said it.', 'The door to the yard was open. A cold draught went through the kitchen and moved the letter on the table.', 'She put her hand on it, so that it would stay where it was.', 'Outside, a boy ran past with a lantern, although it was day.']
{ const store = new (createRequire(import.meta.url)('../electron/store.js').Store)(path.join(data, 'novel.db')); store.saveContent(ids[0], { type: 'doc', content: PROSE.map((t) => ({ type: 'paragraph', attrs: { id: crypto.randomUUID() }, content: [{ type: 'text', text: t }] })) }); store.close() }
const run = await start(data); const { page, app } = run
await app.evaluate(({ BrowserWindow, nativeTheme }) => { nativeTheme.themeSource = 'light'; BrowserWindow.getAllWindows()[0].setSize(1400, 900) })
const text = (n) => `[data-section="${ids[n]}"] .tiptap`
await page.waitForSelector(text(0))
const stored = (n) => JSON.parse(query(data, 'SELECT content FROM chapters WHERE id = ?', ids[n])[0].content).content.map((b) => (b.content ?? []).map((t) => t.text).join(''))
const before = ids.map((_id, n) => stored(n))
const count = () => page.locator('.suggestion-bar b').textContent()
const saved = () => page.waitForFunction(() => document.querySelector('.status .saved')?.textContent === 'Saved')

// Out it goes
const file = path.join(data, 'out.docx')
await app.evaluate(({ dialog }, p) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: p }); dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [globalThis.next] }) }, file)
await command(run, 'export-proof')
await page.click('.modal .primary')
await page.waitForSelector('.modal .request')
await shot('16-ready')
await page.keyboard.press('Escape')
step('the book is exported, with a message for whoever reads it')

/** What the reader does: `change` gets the text of the file. */
async function edit(name, author, change, comments) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file))
  zip.file('word/document.xml', change(await zip.file('word/document.xml').async('string'), `w:id="900" w:author="${author}" w:date="2026-12-30T10:00:00Z"`))
  if (comments) zip.file('word/comments.xml', comments)
  const to = path.join(data, name)
  fs.writeFileSync(to, await zip.generateAsync({ type: 'nodebuffer' }))
  await app.evaluate((_e, p) => { globalThis.next = p }, to)
  return to
}
const run_ = (t) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`
/** In paragraph `n` of the file, which has one run of text, puts something for the words `old`. */
const inParagraph = (xml, n, old, by) => {
  const parts = xml.split(/(?=<w:p>)/)
  const at = 1 + n
  const [, head, words, tail] = /^(.*<w:t[^>]*>)([^<]*)(<\/w:t><\/w:r>.*)$/s.exec(parts[at])
  const i = words.indexOf(old); assert.ok(i >= 0, words)
  const open = head.slice(0, head.lastIndexOf('<w:r>'))
  parts[at] = open + run_(words.slice(0, i)) + by + run_(words.slice(i + old.length)) + tail.slice('</w:t></w:r>'.length)
  return parts.join('')
}
const [w1, w2] = ['masts', ', very slowly,']
const maria = await edit('maria.docx', 'Maria Lind', (xml, by) => {
  const swap = (a, b) => `<w:del ${by}><w:r><w:delText xml:space="preserve">${a}</w:delText></w:r></w:del>` + (b ? `<w:ins ${by}>${run_(b)}</w:ins>` : '')
  xml = inParagraph(xml, 1, w1, swap(w1, 'ships'))
  xml = inParagraph(xml, 2, w2, `<w:commentRangeStart w:id="5"/>${swap(w2, '')}${run_('')}<w:commentRangeEnd w:id="5"/>`)
  xml = inParagraph(xml, 3, before[0][2].slice(-1), swap(before[0][2].slice(-1), ', but she had not slept since.'))
  // A new paragraph after the fourth
  const parts = xml.split(/(?=<w:p>)/)
  parts[5] += `<w:p><w:pPr><w:pStyle w:val="BodyText"/><w:rPr><w:ins ${by}/></w:rPr></w:pPr><w:ins ${by}>${run_('Nobody had opened it yet.')}</w:ins></w:p>`
  return parts.join('').replace(/(.*)<w:t xml:space="preserve">([^<]*)<\/w:t>/s, (_a, x, last) => `${x}<w:t xml:space="preserve">${last} The end.</w:t>`)
}, `<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="5" w:author="Maria Lind" w:date="2026-12-30T11:00:00Z"><w:p>${run_('Do we need this?')}</w:p></w:comment></w:comments>`)
await command(run, 'open-proof')
await page.waitForSelector('.modal.question')
await shot('16-found')
assert.match(await page.locator('.modal.question').textContent(), /5 suggestions and 1 comment from Maria Lind/)
await page.click('.modal .primary')
await page.waitForSelector('.suggestion')
await page.waitForFunction(() => document.querySelectorAll('.suggested').length >= 5)
await shot('16-suggestions')
await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' }); await shot('16-suggestions-dark'); await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light' })
assert.equal(await count(), '1 of 5 suggestions')
assert.deepEqual(stored(0), before[0])
step('suggestions and comments are shown, and the text is as it was')

const live = (n) => page.$$eval(`${text(n)} > p`, (ps) => ps.map((p) => { const c = p.cloneNode(true); c.querySelectorAll('.sug-new').forEach((x) => x.remove()); return c.textContent }))
const until = (label) => page.waitForFunction((l) => (document.querySelector('.suggestion-bar b')?.textContent ?? '') === l, label)
const accept = () => page.click('.suggestion button:first-of-type'), reject = () => page.click('.suggestion button:last-of-type')
// Yes, and Ctrl+Z
await accept(); await until('1 of 4 suggestions')
assert.match((await live(0))[0], /counted the ships\. There/)
await page.keyboard.press('Control+z'); await page.waitForFunction(() => /of 5|^5/.test(document.querySelector('.suggestion-bar b').textContent))
assert.match((await live(0))[0], /counted the masts\. There/)
await wait(500); assert.equal(query(data, "SELECT count(*) AS n FROM suggestions WHERE decided IS NOT NULL")[0].n, 0, 'it is a question again')
await page.keyboard.press('Control+y'); await page.waitForFunction(() => /of 4|^4/.test(document.querySelector('.suggestion-bar b').textContent))
step('accepting changes the text, Ctrl+Z makes it a suggestion again, and Ctrl+Y accepts it again')

// No, and back again
await page.locator('[data-suggestion].sug-old').first().click(); await page.waitForSelector('.suggestion')
await reject(); await page.waitForFunction(() => /3 suggestions/.test(document.querySelector('.suggestion-bar b').textContent))
assert.deepEqual((await live(0))[1], before[0][1])
await page.keyboard.press('Control+z'); await page.waitForFunction(() => /4 suggestions/.test(document.querySelector('.suggestion-bar b').textContent))
step('rejecting leaves the text, and can be undone')

// Writing on: above a suggestion, and in one
await page.click(`${text(0)} > p:first-of-type`); await page.keyboard.press('Control+Home'); await page.keyboard.type('Later. ')
await wait(500); assert.match(await count(), /4 suggestions/)
assert.match(await page.locator(`${text(0)} > p:nth-of-type(3) .sug-new`).textContent(), /but she had not slept/)
await page.locator(`${text(0)} > p:nth-of-type(2)`).evaluate((p) => { const t = [...p.querySelectorAll('.sug-old')].at(-1).firstChild; const w = document.createTreeWalker(t, 4); const x = w.nextNode() ?? t; getSelection().setBaseAndExtent(x, 3, x, 5) })
await page.keyboard.type('XY'); await until('3 suggestions')
await page.waitForFunction(() => /1 no longer fits/.test(document.querySelector('.suggestion-bar').textContent))
await page.click('.suggestion-bar >> text=no longer fits'); await page.waitForSelector('.lost li'); await shot('16-lost')
await page.click('.lost li button'); await page.waitForSelector('.lost', { state: 'detached' })
step('you can write on, and what no longer fits is listed')

// Someone else, who did not track anything, with one change that is the same and one about the same words
await saved()
await edit('bo.docx', 'Bo', (xml) => {
  xml = inParagraph(xml, 6, 'a lantern', run_('two lanterns'))
  return inParagraph(xml, 3, before[0][2].slice(-1), run_(', and coughed.'))
})
await command(run, 'open-proof'); await page.waitForSelector('.modal.question')
assert.match(await page.locator('.modal.question').textContent(), /2 suggestions from /)
await page.click('.modal .primary'); await page.waitForFunction(() => /5 suggestions/.test(document.querySelector('.suggestion-bar b').textContent))
await command(run, 'open-proof'); await page.waitForSelector('.modal.question'); await page.click('.modal .primary')
await page.waitForSelector('.toast:has-text("already")'); assert.match(await count(), /5 suggestions/)
step('a second reader is added to the first, and the same file adds nothing twice')

// All at once
const old = await live(0), oldLast = stored(5)
await page.click('.suggestion-bar [aria-label^="Accept or reject"]'); await shot('16-all'); await page.click('.suggestion-bar >> text=Accept all in every chapter')
await page.waitForSelector('.toast:has-text("Accepted 4 suggestions")')
const now = await live(0)
assert.match(now.join('|'), /although it was day/); assert.match(now.join('|'), /with two lanterns/); assert.ok(now.includes('Nobody had opened it yet.'))
assert.equal(stored(5).at(-1), oldLast.at(-1) + ' The end.', 'also in a chapter that is not on screen')
assert.equal(new Set(query(data, 'SELECT content FROM chapters WHERE id = ?', ids[0]).flatMap((r) => JSON.parse(r.content).content.map((b) => b.attrs.id))).size, now.length, 'every paragraph has its own id')
await page.waitForFunction(() => /1 suggestion$/.test(document.querySelector('.suggestion-bar b').textContent)) // the other one at the same place
await page.click('.toast button'); await page.waitForFunction(() => /5 suggestions/.test(document.querySelector('.suggestion-bar b').textContent))
assert.deepEqual(await live(0), old); assert.deepEqual(stored(5), oldLast)
step('accepting all of them at once, and undoing that')

await page.click('.suggestion-bar [aria-label="Hide suggestions"]'); await page.waitForSelector('.suggested', { state: 'detached' })
await command(run, 'toggle-suggestions'); await page.waitForSelector('.suggested')
step('suggestions can be hidden')
// The same file through the ordinary import says what it is
await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] }) }, maria)
await page.evaluate(() => window.braid.importFiles()); await page.waitForSelector('.import-file .hint:has-text("suggested changes")')
await page.keyboard.press('Escape'); await page.keyboard.press('Escape') // the explanation, then the window
; await page.waitForSelector('.modal', { state: 'detached' })
step('an ordinary import says that the file has suggestions')
await saved(); await quit(run)
assert.ok(!JSON.stringify(stored(0)).includes('Nobody had opened'), 'a suggestion never gets into the text by itself')
assert.deepEqual(run.problems, [])
