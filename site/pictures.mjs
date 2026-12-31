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
const TIDE = [
  'The tide had left a shoe, a rope and a name board. Wren took the name board home.',
  'It was longer than she was tall, and wet, and it bumped on every step up from the beach. Half of the letters were gone. The ones that were left did not spell anything.',
  'Her grandfather was peeling potatoes. He looked at the board, and then he looked at the potato for a good while.',
  '“Where did you get that?”',
  '“It was just lying there.”',
  '“Things don’t just lie there,” he said. “Somebody stopped holding them.”',
  'She leaned it against the stove to dry. By supper there was a white line of salt along the wood, and under the salt, very faint, a seventh letter.',
  'Wren drew all seven on the back of an envelope. She moved them around as if they were beads. She got a bird, a kind of cheese, and most of a town in Portugal.',
  'Her grandfather said that it was late, although it was not.',
  'In the night she heard him go down to the kitchen. A chair moved. After that there was a small, dry, patient sound, and it took her a while to understand what it was.',
  'He was sanding.',
  'In the morning the board was clean and pale and smelled of nothing. He had made a shelf of it. There were already cups on it.',
  '“There,” he said. “Now it’s useful.” Wren ate her porridge and felt the envelope in her pocket, folded twice.',
]
// Character, title, words, text. The last three are not in the book yet. Every chapter has a text of its own, because
// the same text at two characters looks as if Braid had copied it. To reach its length a chapter repeats itself,
// far below what a picture shows.
const CHAPTERS = [
  ['Ingrid', 'The late ferry', 2140, FERRY],
  ['Tomas', 'Seven boats', 1870, [
    'Tomas wrote seven in the harbor book, looked out of the window, and crossed it out.',
    'Six, then. He had been harbor master for nineteen years and had never crossed out a number. It looked worse than he had expected.',
    'The pen was a good one. His brother had given it to him, on a day when they were still giving each other things.',
  ]],
  ['Wren', 'What the tide left', 2460, TIDE],
  ['Ingrid', 'A dry coat', 1920, [
    'It was the coat she kept coming back to. A man does not stand an hour in the rain and stay dry.',
    'She had hung her own over the bath, where it dripped all night like a slow clock.',
    'At breakfast she asked the landlady who else had taken a room. The landlady buttered a whole slice of bread before she answered.',
  ]],
  ['The Ferryman', 'Crossing', 980, [
    'They call me late. I have never been late. I leave when the boat is full, and it is not for them to say with what.',
    'The water is flat tonight. I like it less than waves. Waves at least tell you what they want.',
  ]],
  ['Tomas', 'The harbor book', 2310, [
    'The page for October was missing. It had not been torn out. Someone had used a blade and a ruler, and taken their time.',
    'Tomas owned a blade and a ruler. So did everyone else who had ever repaired a sail.',
    'He put the book back on its shelf with the spine to the wall, as if that would help.',
  ]],
  ['Wren', 'Low water', 1650, [
    'At low water you could walk to the island if you were quick and did not mind your shoes.',
    'Wren was quick. She left the shoes on a rock, with a stone in each so that they would wait for her.',
    'Halfway across she found the first footprint. It pointed the other way.',
  ]],
  ['Ingrid', 'Lamps', 2780, [
    'There were eleven lamps on the harbor road, and on Thursday only ten of them came on.',
    'Ingrid stood under the dark one and saw how well you could see the kiosk from there, and how badly the kiosk could see you.',
    'There were matches on the ground. All of them were broken in the same place.',
  ]],
  ['Tomas', 'Salt in the lock', 2050, [
    'The key went in and would not turn. Salt, he thought, and fetched the oil.',
    'It was not salt. When he shone a light into the lock there was a sliver of green wax, pressed in deep.',
    'Somebody had made themselves a key, then, and had not been careful, or had wanted him to know.',
  ]],
  ['Ingrid', 'The kiosk', 1430, [
    '“We’re closed,” said the woman in the kiosk, with the shutter wide open and the coffee on.',
    'Ingrid put her coins on the counter anyway, one beside the other, and waited until it became rude not to take them.',
  ]],
  ['Wren', 'Nine people', 2590, [
    'Her grandfather said that there had been nine people on the pier. Wren had drawn them, so she knew that there had been ten.',
    'She showed him the drawing. He put his thumb on the last one, the small one by the ladder, and kept it there.',
    '“You have made a smudge,” he said, and when he took his thumb away, he had.',
  ]],
  ['The Ferryman', 'Engine', 1120, [
    'An engine is an honest thing. It coughs when it is ill, and it stops when it is finished.',
    'I turned it off beyond the breakwater and let the boat carry its own weight for a while. I could see all of them under the lamp. They were very careful not to see me.',
  ]],
  ['Tomas', 'A name in pencil', 1980, [
    'In the margin, in pencil, somebody had written a name, and somebody else had tried to rub it out.',
    'He held the page against the window. The light came through where the paper was thin, and there it was, in his own handwriting.',
  ]],
  ['Tomas', 'The brother', 1540, [
    'They had shared a bed, a bicycle and a birthday, and by the end not even a language.',
    'His brother’s letters came in March. Tomas knew them by the stamps and kept them in the drawer with the string.',
  ]],
  ['Wren', 'Ending, maybe', 620, [
    'Maybe it ends with the shelf. She takes down the cups, one by one, and turns the wood over.',
    'Or it ends with the envelope, and she never tells anybody what it says.',
  ]],
  ['Ingrid', 'The other pier', 1310, [
    'There was another pier on the old map, north of the slip, drawn with a very thin line.',
    'She walked there on Sunday. There were eight posts in the water, and a gull on each of them but one.',
  ]],
]
const all = CHAPTERS.flatMap(([, , , texts]) => texts)
if (new Set(all).size !== all.length) throw new Error('Two chapters have the same text')
const IN_BOOK = 13

const data = newFolder()
const store = new Store(path.join(data, 'novel.db'), { create: true })
const order = store.overview().orders[0].id
store.deleteChapter(store.overview().chapters[0].id)
const people = {}
const ids = {}
CHAPTERS.forEach(([name, title, words, own], i) => {
  people[name] ??= store.createCharacter(name)
  const texts = [...own]
  for (let n = texts.join(' ').split(' ').length, k = 0; n < words; k++) {
    texts.push(own[k % own.length])
    n += texts.at(-1).split(' ').length
  }
  const content = { type: 'doc', content: texts.map((text) => ({ type: 'paragraph', attrs: { id: crypto.randomUUID() }, content: [{ type: 'text', text }] })) }
  ids[title] = store.createChapter({ characterId: people[name], title, content, orderId: i < IN_BOOK ? order : null })
})
// A line between two chapters, with a note that shows when the mouse is on it
store.createLink(ids['A dry coat'], ids['The harbor book'], 'Ingrid brings the coat to Tomas')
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
// A line shows its note when the mouse is on it, or when it has the focus. Taking the picture moves the mouse away for
// Electron, so the line gets the focus, and a pointer is drawn on it: screenshots leave that out anyway.
await wait(600)
const at = await page.locator('.chart .link path').last().evaluate((line) => {
  const { x, y } = line.getPointAtLength(line.getTotalLength() / 2).matrixTransform(line.getScreenCTM())
  return { x, y }
})
await page.mouse.move(600, 757)
await page.locator('.chart .link').focus()
await page.waitForSelector('.tip.note')
await page.evaluate(({ x, y }) => {
  const pointer = document.createElement('div')
  pointer.id = 'pointer'
  pointer.style.cssText = `position: fixed; left: ${x - 2}px; top: ${y - 2}px; z-index: 99; pointer-events: none`
  pointer.innerHTML = '<svg width="20" height="28" viewBox="0 0 20 28"><path d="M2 2v19l4.6-4.3 3.1 7.4 3.4-1.4-3.1-7.3h6.4z" fill="#1d1d21" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>'
  document.body.append(pointer)
}, at)
await picture('characters')
await page.evaluate(() => document.getElementById('pointer').remove())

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
