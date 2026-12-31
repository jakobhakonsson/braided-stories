// Takes the pictures on the website, from the real app with a made-up novel in it.
//   npx vite build && xvfb-run -a node site/pictures.mjs      (Linux; elsewhere without xvfb-run)
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import JSZip from 'jszip'
import { command, newFolder, quit, start, wait } from '../test/harness.mjs'

const { Store } = createRequire(import.meta.url)('../electron/store.js')
const OUT = path.join(import.meta.dirname, 'pictures')
const [WIDTH, HEIGHT] = [1200, 760]

const FERRY = [
  'The ferry was late, which meant the ferry was not coming. Everyone on the pier knew it, and nobody wanted to be the first to pick up their bags.',
  'Ingrid counted the boats instead. Four in the harbor, two on the slip, one turned over in the grass with a cat asleep on its keel. There had been five in the harbor yesterday.',
  'She said nothing about it. You notice too much and you say it too soon, her mother used to tell her, and for once she let the advice stand.',
  '“They’ll send another,” said the man beside her. His coat was dry. It had rained since noon.',
  '“Will they?” she said, and moved her case to the other hand.',
  'He looked at the case for longer than a person looks at a case. Then he looked at the water, where there was nothing to see but the light going.',
  'Behind them the kiosk pulled down its shutter. The woman who ran it did not say good night, though she had said it to Ingrid every evening for eleven years.',
  'So it was known, then. Ingrid wondered who had told her, and how much.',
  'At the end of the pier the lamp came on by itself, as it always did, and showed them all to each other. Nine people, seven bags. She had counted eight people from the hill.',
  '“You should sit,” said the man. “It will be a long night if you stand.”',
  '“I have stood through longer ones.”',
  'He laughed at that, but only with his mouth. Out past the breakwater an engine started, coughed twice and stopped.',
  'Nobody on the pier turned to look. That was how she knew they had all heard it.',
]
// Character, title, words. The last three are not in the book yet.
const CHAPTERS = [
  ['Ingrid', 'The late ferry', 2140], ['Tomas', 'Seven boats', 1870], ['Wren', 'What the tide left', 2460], ['Ingrid', 'A dry coat', 1920],
  ['The Ferryman', 'Crossing', 980], ['Tomas', 'The harbor book', 2310], ['Wren', 'Low water', 1650], ['Ingrid', 'Lamps', 2780],
  ['Tomas', 'Salt in the lock', 2050], ['Ingrid', 'The kiosk', 1430], ['Wren', 'Nine people', 2590], ['The Ferryman', 'Engine', 1120], ['Tomas', 'A name in pencil', 1980],
  ['Tomas', 'The brother', 1540], ['Wren', 'Ending, maybe', 620], ['Ingrid', 'The other pier', 1310],
]
const IN_BOOK = 13

const data = newFolder()
const store = new Store(path.join(data, 'novel.db'), { create: true })
const order = store.overview().orders[0].id
store.deleteChapter(store.overview().chapters[0].id)
const people = {}
CHAPTERS.forEach(([name, title, words], i) => {
  people[name] ??= store.createCharacter(name)
  const texts = [...FERRY]
  for (let n = texts.join(' ').split(' ').length, k = 0; n < words; k++) {
    texts.push(FERRY[k % FERRY.length])
    n += texts.at(-1).split(' ').length
  }
  const content = { type: 'doc', content: texts.map((text) => ({ type: 'paragraph', attrs: { id: crypto.randomUUID() }, content: [{ type: 'text', text }] })) }
  store.createChapter({ characterId: people[name], title, content, orderId: i < IN_BOOK ? order : null })
})
store.close()

const run = await start(data)
const { app, page } = run
await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'light' })
await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h), [WIDTH, HEIGHT])
const cdp = await page.context().newCDPSession(page)
await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, mobile: false })

async function picture(name, clip) {
  await wait(500)
  const { data: webp } = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: 86, ...(clip && { clip: { ...clip, scale: 1 } }) })
  fs.writeFileSync(path.join(OUT, name + '.webp'), Buffer.from(webp, 'base64'))
  console.log('✓', name)
}
const tab = async (name) => { await page.click(`.tabs button:has-text("${name}")`); await page.mouse.move(600, 757); await wait(500) }

await wait(800)
await picture('book')
await tab('Chapter Overview')
await picture('overview')
await tab('POV Characters')
await page.click('button:has-text("By book order")')
await picture('characters')

// A Word file goes to a proofreader and comes back with changes
await tab('Book')
const file = path.join(data, 'out.docx')
await app.evaluate(({ dialog }, p) => {
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: p })
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] })
}, file)
await command(run, 'export-proof')
await page.click('.modal .primary')
await page.waitForSelector('.modal .request')
await page.keyboard.press('Escape')
const zip = await JSZip.loadAsync(fs.readFileSync(file))
let xml = await zip.file('word/document.xml').async('string')
const by = (id) => `w:id="${id}" w:author="Maria Lind" w:date="2026-12-30T10:00:00Z"`
const piece = (text) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
const swaps = [['nobody wanted to be the first to pick up their bags', 'nobody wanted to pick up their bags first'], ['turned over in the grass', 'upside down in the grass'], ['for once she let the advice stand', 'for once she listened']]
swaps.forEach(([old, now], i) => {
  const at = xml.indexOf(old)
  if (at < 0) throw new Error('Not in the file: ' + old)
  const change = `</w:t></w:r><w:del ${by(900 + i)}><w:r><w:delText xml:space="preserve">${old}</w:delText></w:r></w:del><w:ins ${by(950 + i)}>${piece(now)}</w:ins><w:r><w:t xml:space="preserve">`
  xml = xml.slice(0, at) + change + xml.slice(at + old.length)
})
zip.file('word/document.xml', xml)
fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
await command(run, 'open-proof')
await page.waitForSelector('.modal.question')
await page.click('.modal .primary')
await page.waitForSelector('.suggested')
await wait(800)
await picture('suggestions', { x: 290, y: 110, width: 870, height: 500 }) // only the page
await page.locator('.suggestion-bar button').last().click()

// Dark, with the book on the left and one character on the right
await app.evaluate(({ nativeTheme }) => { nativeTheme.themeSource = 'dark' })
await command(run, 'split')
await wait(500)
await page.click('.sidebar .slim:has-text("Wren") .main')
await page.mouse.move(600, 757)
await picture('dark')
await quit(run)
