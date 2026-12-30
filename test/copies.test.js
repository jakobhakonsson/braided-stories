// The Word files for every character: what is written, and what must be left alone.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const JSZip = require('jszip')
const { Store } = require('../electron/store')
const { updateCopies, fileName } = require('../electron/copies')

const doc = (...lines) => ({ type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) })
function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'braid-'))
  let t = Date.UTC(2026, 0, 1)
  const store = new Store(path.join(base, 'novel.db'), { now: () => (t += 1000), create: true })
  const dir = path.join(base, 'Word files')
  const anna = store.createCharacter('Anna'), bran = store.createCharacter('Bran')
  const order = store.overview().orders[0].id
  const a1 = store.createChapter({ characterId: anna, title: 'The road', content: doc('Snow fell.'), orderId: order })
  const a2 = store.createChapter({ characterId: anna, content: doc('Not in the book.') })
  const b1 = store.createChapter({ characterId: bran, content: doc('He waited.'), orderId: order })
  const update = () => updateCopies(store, { dir, list: path.join(base, 'copies.json'), orderId: order, now: Date.UTC(2026, 0, 2, 12), hold: 500 })
  const files = (sub = '') => fs.readdirSync(path.join(dir, sub)).filter((n) => n !== 'About these files.txt').sort()
  const text = async (name) => (await (await JSZip.loadAsync(fs.readFileSync(path.join(dir, name)))).file('word/document.xml').async('string')).replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '')
  return { base, dir, store, anna, bran, a1, a2, b1, update, files, text }
}

test('one file per character with all their chapters, rewritten only when something changed', async () => {
  const { store, a1, update, files, text } = setup()
  store.createChapter({ title: 'Loose', content: doc('Nobody owns this.') })
  assert.deepEqual((await update()).written.sort(), ['Anna.docx', 'Bran.docx', 'No character.docx'])
  assert.deepEqual(files(), ['Anna.docx', 'Bran.docx', 'No character.docx'])
  assert.match(await text('Anna.docx'), /Chapter 1: The road\s+Snow fell\.\s+Chapter 2\s+Not in the book\./)
  assert.match(await text('No character.docx'), /Nobody owns this\./)
  assert.deepEqual((await update()).written, [])
  store.saveContent(a1, doc('Snow fell again.'))
  assert.deepEqual((await update()).written, ['Anna.docx'])
  assert.match(await text('Anna.docx'), /Snow fell again/)
})
test('a file changed in Word is set aside, and a deleted one comes back', async () => {
  const { dir, store, a1, update, files } = setup()
  await update()
  fs.writeFileSync(path.join(dir, 'Anna.docx'), 'my own work')
  await update()
  assert.equal(fs.readFileSync(path.join(dir, 'Anna.docx'), 'utf8'), 'my own work') // nothing new to write yet
  store.saveContent(a1, doc('New.'))
  await update()
  assert.deepEqual(files(), ['Anna (changed outside Braid, 2026-01-02).docx', 'Anna.docx', 'Bran.docx'])
  assert.equal(fs.readFileSync(path.join(dir, files()[0]), 'utf8'), 'my own work')
  fs.rmSync(path.join(dir, 'Bran.docx')); await update()
  assert.ok(files().includes('Bran.docx'))
})
test('files Braid did not make are never touched', async () => {
  const { dir, update, files } = setup()
  fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'anna.docx'), 'the original manuscript')
  await update()
  assert.equal(fs.readFileSync(path.join(dir, 'anna.docx'), 'utf8'), 'the original manuscript')
  assert.deepEqual(files(), ['Anna 2.docx', 'Bran.docx', 'anna.docx'])
})
test('a rename moves the file; a character without text leaves the last file in Earlier', async () => {
  const { store, anna, bran, b1, update, files, text } = setup()
  await update()
  store.renameCharacter(anna, 'Anna: Holm?')
  await update()
  assert.deepEqual(files(), ['Anna Holm.docx', 'Bran.docx'])
  store.deleteCharacter(bran)
  await update()
  assert.deepEqual(files(), ['Anna Holm.docx', 'Earlier', 'No character.docx'])
  assert.deepEqual(files('Earlier'), ['Bran 2026-01-02.docx'])
  assert.match(await text('No character.docx'), /He waited\./)
  store.deleteChapter(b1); await update()
  assert.deepEqual(files('Earlier'), ['Bran 2026-01-02.docx', 'No character 2026-01-02.docx'])
})
test('two characters with the same name get a file each, also when they swap names', async () => {
  const { store, anna, bran, update, files, text } = setup()
  store.renameCharacter(bran, 'ANNA'); await update()
  assert.equal(files().length, 2)
  store.renameCharacter(anna, 'Bran'); store.renameCharacter(bran, 'Anna'); await update()
  const all = await Promise.all(files().map(text))
  assert.ok(all.some((t) => /Snow fell/.test(t)) && all.some((t) => /He waited/.test(t)))
})
test('a file that is open elsewhere is reported, the old one stays, and the next try works', async () => {
  const { dir, store, a1, update, files } = setup()
  await update()
  const before = fs.readFileSync(path.join(dir, 'Anna.docx'))
  store.saveContent(a1, doc('New.'))
  const real = fs.renameSync, copy = fs.copyFileSync
  const refuse = (work) => (from, to) => { if (String(to).endsWith('Anna.docx')) throw Object.assign(new Error('busy'), { code: 'EBUSY', syscall: 'rename' }); return work(from, to) }
  fs.renameSync = refuse(real); fs.copyFileSync = refuse(copy)
  try {
    assert.deepEqual(await update(), { written: [], blocked: ['Anna.docx'], open: [], why: ['EBUSY rename Anna.docx'] })
    fs.writeFileSync(path.join(dir, '~$na.docx'), '')
    assert.deepEqual((await update()).open, []) // that is Hanna or another name of the same length
    fs.rmSync(path.join(dir, '~$na.docx')); fs.writeFileSync(path.join(dir, '~$Anna.docx'), '')
    assert.deepEqual((await update()).open, ['Anna.docx']); fs.rmSync(path.join(dir, '~$Anna.docx'))
  } finally { fs.renameSync = real; fs.copyFileSync = copy }
  assert.deepEqual(fs.readFileSync(path.join(dir, 'Anna.docx')), before)
  assert.deepEqual(files(), ['Anna.docx', 'Bran.docx'])
  assert.deepEqual((await update()).written, ['Anna.docx'])
  assert.deepEqual(files(), ['Anna.docx', 'Bran.docx'])
})
test('a file that is held for a moment is waited for, and one that may only be written in is written in', async () => {
  const { store, a1, update, files, text } = setup()
  await update()
  const real = fs.renameSync
  let refused = 0
  const refuse = (times) => (from, to) => { if (String(to).endsWith('Anna.docx') && refused++ < times) throw Object.assign(new Error('no'), { code: 'EPERM' }); return real(from, to) }
  try {
    for (const times of [2, Infinity]) {
      store.saveContent(a1, doc(`Held ${times}.`)); refused = 0; fs.renameSync = refuse(times)
      assert.deepEqual((await update()).written, ['Anna.docx'])
      assert.match(await text('Anna.docx'), new RegExp(`Held ${times}`))
    }
  } finally { fs.renameSync = real }
  assert.deepEqual(files(), ['Anna.docx', 'Bran.docx'])
})
test('names Windows would refuse', () => {
  assert.deepEqual(['a/b', 'CON', 'Dr. ', '???', 'Åse'].map(fileName), ['ab', '_CON', 'Dr', '_', 'Åse'])
})
