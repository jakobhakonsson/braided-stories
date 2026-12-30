// Ways in which words once got lost: page breaks and notes in imported files, a disk that refuses
// a title or a comment, closing while a comment is being written, and undoing after pasting.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import { Document, Packer, PageBreak, Paragraph, TextRun } from 'docx'
import { command, newFolder, query, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'
const step = (name) => console.log('✓', name)
const data = newFolder(); const { ids } = novel(data)
const f = (name) => path.join(data, name)

fs.writeFileSync(f('Pages.docx'), await Packer.toBuffer(new Document({ sections: [{ children: [
  new Paragraph({ children: [new TextRun('Before the break. '), new TextRun({ text: 'Bold until', bold: true }), new PageBreak(), new TextRun({ text: ' and after it.', bold: true }), new TextRun(' The end.')] }),
  new Paragraph({ children: [new PageBreak(), new TextRun('At the start.')] }), new Paragraph({ children: [new TextRun('At the end.'), new PageBreak()] }),
] }] })))
const zip = new JSZip(); zip.file('mimetype', 'application/vnd.oasis.opendocument.text')
zip.file('content.xml', `<?xml version="1.0"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><office:body><office:text>
<text:p>Snow fell<text:note text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p>It was the first snow.</text:p></text:note-body></text:note> all night.</text:p>
<text:p>Beside<draw:frame><draw:text-box><text:p>Words in a box.</text:p></draw:text-box></draw:frame> it.<office:annotation><dc:creator>A</dc:creator><text:p>Remark</text:p></office:annotation></text:p></office:text></office:body></office:document-content>`)
fs.writeFileSync(f('Notes.odt'), await zip.generateAsync({ type: 'nodebuffer' }))

let run = await start(data); let { page, app } = run
const menu = (label) => app.evaluate(({ Menu }, l) => { for (const m of Menu.getApplicationMenu().items) for (const i of m.submenu.items) if (i.label === l) return void i.click() }, label)
await app.evaluate(({ dialog }, p) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: p }) }, [f('Pages.docx'), f('Notes.odt')])
await menu('Import…'); await page.waitForSelector('.import-file:nth-of-type(2)')
assert.equal(await page.locator('.import-file .problem').count(), 0); assert.match(await page.textContent('.import-file:nth-of-type(2)'), /This file has 1/)
await page.click('.modal footer .primary'); await page.waitForSelector('.modal', { state: 'detached' }); await wait(500)
const textOf = (n) => n.text ?? (n.content ?? []).map(textOf).join('')
const stored = query(data, 'SELECT content FROM chapters WHERE deleted_at IS NULL').map((c) => JSON.parse(c.content).content)
const paragraphs = stored.flat().map(textOf)
for (const p of ['Before the break. Bold until', ' and after it. The end.', 'At the start.', 'At the end.', 'Snow fell[1] all night.', 'It was the first snow.', 'Words in a box.', 'Beside it.']) assert.ok(paragraphs.some((q) => q.trim() === p.trim()), `${p} in ${JSON.stringify(paragraphs.slice(-10))}`)
assert.equal(stored.flat().find((p) => /after it/.test(textOf(p))).content[0].marks[0].type, 'bold')
step('page breaks inside paragraphs, notes and text boxes: every word comes along')

// The disk refuses everything but the text
await page.click('.tabs button:text-is("Book")'); const text = `[data-section="${ids[0]}"] .tiptap`; await page.waitForSelector(text)
const refuse = (on) => app.evaluate(({ ipcMain }, on) => { globalThis.real ??= ipcMain._invokeHandlers.get('store'); ipcMain.removeHandler('store'); ipcMain.handle('store', on ? (e, m, a) => { if (['updateChapter', 'saveComment'].includes(m)) throw new Error('disk full'); return globalThis.real(e, m, a) } : globalThis.real) }, on)
await refuse(true); run.problems.length = 0
const title = page.locator(`[data-section="${ids[0]}"] .title, [data-section="${ids[0]}"] input`).first(); await title.click(); await page.keyboard.press('Control+a'); await page.keyboard.type('A new title')
await page.waitForSelector('.status strong')
await page.click(`${text} > p >> nth=0`, { position: { x: 40, y: 8 } }); await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowRight'); await page.click('.toolbar button[aria-label^="Comment"]')
await page.waitForSelector('.comment textarea'); await page.keyboard.type('A refused comment'); await page.keyboard.press('Control+Enter'); await wait(400)
assert.equal(await page.inputValue('.comment textarea'), 'A refused comment', 'stays open until it is stored')
await refuse(false); await page.waitForFunction(() => document.querySelector('.status .saved')?.textContent === 'Saved'); await wait(300)
assert.equal(query(data, 'SELECT title FROM chapters WHERE id = ?', ids[0])[0].title, 'A new title'); assert.equal(await title.inputValue().catch(() => title.textContent()), 'A new title')
assert.ok(query(data, 'SELECT body FROM comments').some((c) => c.body === 'A refused comment')); assert.equal(await page.locator('.comment textarea').count(), 0)
step('a refused title and comment are reported, tried again, and stored')

// Ctrl+Z belongs to what you did last
const rows = () => page.locator('ol .row').count(), had = await rows()
await page.click(`${text} > p >> nth=1`, { position: { x: 40, y: 8 } }); await page.keyboard.press('Control+Enter')
await page.waitForFunction((n) => document.querySelectorAll('ol .row').length === n, had + 1); await wait(700)
await page.evaluate(() => navigator.clipboard).catch(() => {}); await app.evaluate(({ clipboard }) => clipboard.writeText('PASTED')); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.paste()); await wait(400)
assert.match(await page.textContent('.app'), /PASTED/); await page.keyboard.press('Control+z'); await wait(500)
assert.equal(await rows(), had + 1, 'the split stays'); assert.doesNotMatch(await page.textContent('.app'), /PASTED/)
step('after a split and a paste, Ctrl+Z takes back the paste')

// Closed in the middle of a comment, while the settings cannot be written either
await page.click(`${text} > p >> nth=0`, { position: { x: 90, y: 8 } }); await page.keyboard.press('Shift+ArrowRight'); await page.click('.toolbar button[aria-label^="Comment"]')
await page.waitForSelector('.comment textarea'); await page.keyboard.type('Half a thought')
fs.rmSync(f('settings.json'), { force: true }); fs.mkdirSync(f('settings.json'))
await quit(run)
assert.ok(query(data, 'SELECT body FROM comments').some((c) => c.body === 'Half a thought'))
step('closing keeps a comment you are writing, also when the settings are refused')
assert.ok(run.problems.every((p) => /Save failed/.test(p)), run.problems.join('\n'))
console.log('Kept passed')
