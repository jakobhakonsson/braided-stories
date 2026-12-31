// The database: chapters, orders, versions, splitting, and backups of it.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { COLOURS, difference, Store, countWords } = require('../electron/store')
const { makeBackup, listBackups, backupsToDelete, swapIn } = require('../electron/backup')

const doc = (...lines) => ({ type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : undefined })) })
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'braid-'))
  const clock = { t: Date.UTC(2026, 0, 1) }
  const file = path.join(dir, 'novel.db')
  const store = new Store(file, { now: () => clock.t, create: true })
  return { dir, file, store, clock, order: store.overview().orders[0].id }
}

test('a new novel starts with one empty chapter, and text survives reopening', () => {
  const { store, file } = setup()
  const [chapter] = store.overview().chapters
  store.saveContent(chapter.id, doc('Snow fell on the wall.'))
  store.close()
  const again = new Store(file)
  assert.equal(again.content(chapter.id).content[0].content[0].text, 'Snow fell on the wall.')
  assert.equal(again.overview().chapters[0].words, 5)
})

test('the first line of a chapter skips what is empty, and stays short', () => {
  const { store } = setup()
  const id = store.overview().chapters[0].id
  assert.deepEqual(store.glance([id, 'gone']), { [id]: { line: '', characters: 0 } })
  store.saveContent(id, doc('', '* * *', 'He  paused.', 'Then he ran.'))
  assert.equal(store.glance([id])[id].line, 'He paused. Then he ran.')
  assert.equal(store.glance([id])[id].characters, 5 + 11 + 12, 'as Word counts: with spaces, without the ends of paragraphs')
  store.saveContent(id, doc('word '.repeat(500)))
  assert.match(store.glance([id])[id].line, /^(word ){79}word…$/)
  store.saveContent(id, doc('word '.repeat(80).trim())); assert.ok(store.glance([id])[id].line.endsWith('word word'), 'nothing left out, so no …')
  // A heading that says what the card says already
  const pretty = store.createCharacter('Aunt Maud'); store.updateChapter(id, { characterId: pretty, title: 'The ferry' })
  for (const heading of ['1. Aunt Maud', 'Aunt Maud', 'Chapter 3', 'IV', '12', 'Chapter Two: The ferry', 'aunt maud']) {
    store.saveContent(id, doc(heading, 'The rain had stopped.')); assert.equal(store.glance([id])[id].line, 'The rain had stopped.', heading)
  }
  store.saveContent(id, doc('Aunt Maud was late.', 'Again.')); assert.equal(store.glance([id])[id].line, 'Aunt Maud was late. Again.')
  store.saveContent(id, doc('I was late.')); assert.equal(store.glance([id])[id].line, 'I was late.')
  store.saveContent(id, doc('Aunt Maud')); assert.equal(store.glance([id])[id].line, 'Aunt Maud', 'when there is nothing else')
})

test('older versions: every five minutes, and before any large deletion', () => {
  const { store, clock } = setup()
  const id = store.overview().chapters[0].id
  const long = 'word '.repeat(100)
  store.saveContent(id, doc(long))
  assert.equal(store.versions(id).length, 0, 'an empty chapter is not worth a version')
  clock.t += 1000
  store.saveContent(id, doc(long + 'a')) // nothing kept yet, so keep one
  clock.t += 1000
  store.saveContent(id, doc(long + 'ab')) // too soon
  assert.equal(store.versions(id).length, 1)
  clock.t += 1000
  store.saveContent(id, doc('')) // everything deleted
  assert.equal(store.versions(id).length, 2)
  assert.match(store.versionContent(store.versions(id)[0].id).content[0].content[0].text, /ab$/)
})

test('versions are thinned with age', () => {
  const { store, clock } = setup()
  const id = store.overview().chapters[0].id
  for (let i = 0; i < 60; i++) { store.saveContent(id, doc('draft ' + i)); clock.t += 5 * 60_000 }
  assert.ok(store.versions(id).length > 50)
  clock.t += 2 * 86_400_000
  store.saveContent(id, doc('x')); clock.t += 300_000; store.saveContent(id, doc('y'))
  assert.ok(store.versions(id).length <= 9, String(store.versions(id).length))
})

test('one chapter, many views: placing never copies text', () => {
  const { store, order } = setup()
  const a = store.overview().chapters[0].id
  const anna = store.createCharacter('Anna')
  const b = store.createChapter({ characterId: anna, title: 'B' })
  const c = store.createChapter({ orderId: order, afterId: a, title: 'C' })
  assert.deepEqual(store.overview().orders[0].chapterIds, [a, c], 'B is unplaced')
  store.arrange(order, [b], true, c)
  assert.deepEqual(store.overview().orders[0].chapterIds, [a, b, c])
  const second = store.createOrder('Alternative', order)
  store.arrange(second, [c], true, a)
  assert.deepEqual(store.overview().orders.map((o) => o.chapterIds), [[a, b, c], [c, a, b]])
  store.arrange(second, [a], false)
  assert.deepEqual(store.overview().orders[1].chapterIds, [c, b])
  assert.equal(store.overview().chapters.length, 3)
})

test('a deleted chapter comes back in the same place', () => {
  const { store, order } = setup()
  const a = store.overview().chapters[0].id
  const b = store.createChapter({ orderId: order })
  const c = store.createChapter({ orderId: order })
  store.deleteChapter(b)
  assert.deepEqual(store.overview().orders[0].chapterIds, [a, c])
  store.arrange(order, [c], true, a)
  store.arrange(order, [c], true, null)
  store.restoreChapter(b)
  assert.deepEqual(store.overview().orders[0].chapterIds, [a, b, c])
})

test('a deleted character takes its chapters along, and comes back with them', () => {
  const { store } = setup()
  const order = store.overview().orders[0].id, other = store.overview().chapters[0].id
  const anna = store.createCharacter('Anna')
  store.updateCharacter(anna, { description: 'A smith' })
  const [one, two] = [1, 2].map(() => store.createChapter({ characterId: anna, orderId: order }))
  const binned = store.createChapter({ characterId: anna }); store.deleteChapter(binned)
  const before = store.overview()
  const went = store.deleteCharacter(anna)
  assert.deepEqual(went.sort(), [one, two].sort()) // not the one that was in the bin already
  let now = store.overview()
  assert.deepEqual([now.characters, now.chapters.map((c) => c.id), now.bin.length, now.gone.map((c) => c.name)], [[], [other], 3, ['Anna']])
  assert.deepEqual(now.orders[0].chapterIds, [other])
  store.undoDeleteCharacter(anna, went)
  assert.deepEqual(store.overview(), before)

  store.deleteCharacter(anna); store.restoreChapter(two); now = store.overview() // one chapter is enough
  assert.deepEqual([now.characters.map((c) => c.description), now.chapters.map((c) => c.id), now.orders[0].chapterIds], [['A smith'], [other, two], [other, two]])

  store.deleteCharacter(anna) // imported again meanwhile: the old chapters belong to the new Anna
  const [id] = store.importChapters([{ character: 'anna', chapters: [{ title: '', content: doc('new') }] }]); store.restoreChapter(one); now = store.overview()
  assert.equal(now.characters.length, 1); assert.notEqual(now.characters[0].id, anna)
  assert.deepEqual([one, id].map((c) => now.chapters.find((x) => x.id === c).characterId), [now.characters[0].id, now.characters[0].id])
})

test('garbage is refused and a failed write changes nothing', () => {
  const { store } = setup()
  const id = store.overview().chapters[0].id
  store.saveContent(id, doc('safe'))
  assert.throws(() => store.saveContent(id, null))
  assert.throws(() => store.arrange('no-such-order', [id], true))
  assert.equal(store.overview().chapters[0].words, 1)
  store.saveContent(id, doc('still works'))
})

test('backup only when something changed, and restoring brings the text back', () => {
  const { dir, store, file } = setup()
  const backups = path.join(dir, 'backups')
  const id = store.overview().chapters[0].id
  store.saveContent(id, doc('the good text & <more>'))
  const backup = makeBackup(store, backups)
  assert.ok(fs.existsSync(backup))
  assert.equal(makeBackup(store, backups), null)
  assert.match(fs.readFileSync(path.join(backups, 'Readable copy.html'), 'utf8'), /the good text &amp; &lt;more&gt;/)
  store.saveContent(id, doc('ruined'))
  store.close()
  swapIn(backup, file)
  assert.match(JSON.stringify(new Store(file).content(id)), /the good text/)
  assert.equal(fs.readdirSync(dir).filter((f) => f.includes('.replaced-')).length, 1)
})

// Every way Windows can get between: nothing may ever open as an empty book
for (const [what, refuse] of [['the backup cannot take its place', (from) => from.includes('.incoming-')], ['the novel cannot step aside', (_from, to) => String(to).includes('.replaced-')]]) test(`restoring when ${what}: the novel from before is still there`, (t) => {
  const { dir, store, file } = setup()
  const id = store.overview().chapters[0].id
  store.saveContent(id, doc('the backed-up text')); const backup = makeBackup(store, path.join(dir, 'backups'))
  store.saveContent(id, doc('the text of today')); store.close()
  for (const name of ['renameSync', 'copyFileSync']) { const real = fs[name]; t.mock.method(fs, name, (from, to) => { if (refuse(String(from), to)) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); return real(from, to) }) }
  assert.throws(() => swapIn(backup, file, 100), /EPERM/); t.mock.restoreAll()
  assert.match(JSON.stringify(new Store(file).content(id)), /the text of today/)
})
test('restoring where renaming is never allowed works with copies', (t) => {
  const { dir, store, file } = setup()
  const id = store.overview().chapters[0].id
  store.saveContent(id, doc('the backed-up text')); const backup = makeBackup(store, path.join(dir, 'backups'))
  store.saveContent(id, doc('the text of today')); store.close()
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }) })
  swapIn(backup, file, 100); t.mock.restoreAll()
  assert.match(JSON.stringify(new Store(file).content(id)), /the backed-up text/)
  assert.match(JSON.stringify(new Store(path.join(dir, fs.readdirSync(dir).find((f) => /replaced-[^w]*$/.test(f)))).content(id)), /the text of today/)
})
test('a missing or empty file is an error, never a new novel', () => {
  const { dir } = setup()
  assert.throws(() => new Store(path.join(dir, 'gone.db')), /missing/); assert.ok(!fs.existsSync(path.join(dir, 'gone.db')))
  fs.writeFileSync(path.join(dir, 'empty.db'), ''); assert.throws(() => new Store(path.join(dir, 'empty.db')), /empty/)
})

test('a damaged or foreign backup is refused and the current novel is untouched', () => {
  const { dir, store, file } = setup()
  store.saveContent(store.overview().chapters[0].id, doc('mine'))
  store.close()
  const bad = path.join(dir, 'bad.braid')
  fs.writeFileSync(bad, 'not a database, but long enough to look like something'.repeat(50))
  assert.throws(() => swapIn(bad, file))
  assert.equal(new Store(file).overview().chapters[0].words, 1)
})

test('old backups are pruned but recent, daily and monthly ones stay', () => {
  const names = []
  for (let day = 0; day < 200; day++) for (const h of ['20', '12']) {
    const d = new Date(Date.UTC(2026, 11, 30) - day * 86_400_000).toISOString().slice(0, 10)
    names.push(`Braid ${d} ${h}.00.00.braid`)
  }
  const gone = new Set(backupsToDelete(names, new Date('2026-12-30T21:00:00')))
  const kept = names.filter((n) => !gone.has(n))
  assert.ok(names.slice(0, 20).every((n) => !gone.has(n)))
  assert.ok(kept.length < 85, String(kept.length))
  assert.ok(kept.some((n) => n.startsWith('Braid 2026-07')))
})

test('words are counted across languages', () => {
  assert.equal(countWords('Don’t go – the well-known Åse sagde: “nej”.'), 7)
})

test('a novel from the version before comments opens, and a copy is kept', () => {
  const { store, file } = setup()
  store.saveContent(store.overview().chapters[0].id, doc('older novel'))
  store.db.exec('DROP TABLE comments; DROP TABLE links; DROP TABLE suggestions; DROP TABLE proofs; ALTER TABLE characters DROP COLUMN description; ALTER TABLE characters DROP COLUMN picture; ALTER TABLE characters DROP COLUMN picture_at; ALTER TABLE characters DROP COLUMN deleted_at; PRAGMA user_version = 1')
  store.close()
  const now = new Store(file)
  assert.equal(now.overview().chapters[0].words, 2)
  assert.deepEqual(now.overview().comments, [])
  assert.ok(fs.existsSync(file + '.version-1'))
})

test('a character has a description and a picture, and both are in backups', async () => {
  const { store, file } = setup()
  const id = store.createCharacter('Anna')
  const picture = 'data:image/jpeg;base64,AAAA'
  store.updateCharacter(id, { description: 'A smith' })
  store.updateCharacter(id, { picture })
  const [anna] = store.overview().characters
  assert.equal(anna.description, 'A smith')
  assert.ok(anna.pictureAt)
  assert.equal(anna.picture, undefined) // not sent along with every small change
  assert.throws(() => store.updateCharacter(id, { picture: 'https://example.com/a.jpg' }))
  store.updateCharacter(id, { colour: COLOURS[4] })
  assert.equal(store.overview().characters.find((c) => c.id === id).colour, COLOURS[4])
  assert.throws(() => store.updateCharacter(id, { colour: 'red; }' }))
  store.db.exec(`VACUUM INTO '${file}.copy'`)
  const copy = new Store(file + '.copy')
  assert.equal(copy.picture(id), picture)
  copy.close()
  store.updateCharacter(id, { picture: null })
  assert.equal(store.picture(id), null)
  assert.equal(store.overview().characters[0].pictureAt, null)
  store.close()
})

test('a line between two chapters has no direction and survives the bin', () => {
  const { store } = setup()
  const a = store.createChapter({ title: 'a' }), b = store.createChapter({ title: 'b' })
  const id = store.createLink(b, a)
  assert.equal(store.createLink(a, b), id)
  store.setLinkNote(id, 'They meet')
  assert.equal(store.overview().links[0].note, 'They meet')
  assert.throws(() => store.createLink(a, a))
  store.deleteChapter(a)
  assert.deepEqual(store.overview().links, [])
  store.restoreChapter(a)
  assert.equal(store.overview().links.length, 1)
  store.deleteLink(id)
  assert.deepEqual(store.overview().links, [])
  store.close()
})

test('split and join: comments, lines and every book follow, and both can be undone', () => {
  const { store, order, clock } = setup()
  const said = (text, comment) => ({ type: 'paragraph', content: [{ type: 'text', text, ...(comment ? { marks: [{ type: 'comment', attrs: { id: comment } }] } : {}) }] })
  const whole = { type: 'doc', content: [said('first half', 'c1'), said('second half', 'c2')] }
  const anna = store.createCharacter('Anna')
  const a = store.createChapter({ characterId: anna, title: 'A', content: whole, orderId: order })
  const z = store.createChapter({ title: 'Z', orderId: order })
  const copy = store.createOrder('Other', order)
  store.saveComment({ id: 'c1', chapterId: a, body: '1' }); store.saveComment({ id: 'c2', chapterId: a, body: '2' })
  const state = () => { const o = store.overview(); return { chapters: o.chapters.map((c) => [c.id, c.title, c.words, c.characterId]), orders: o.orders.map((x) => x.chapterIds), comments: o.comments.map((c) => [c.id, c.chapterId]), links: o.links.map((l) => [l.a, l.b]), text: store.content(a) } }
  const before = state()
  const pieces = [{ title: 'A', content: { type: 'doc', content: [whole.content[0]] } }, { title: 'B', content: { type: 'doc', content: [whole.content[1]] } }]
  assert.throws(() => store.splitChapter(a, [pieces[0], { title: '', content: doc('') }]), /lost/)
  const undo = store.splitChapter(a, pieces)
  const b = undo.made[0]
  for (const o of store.overview().orders) assert.equal(o.chapterIds.indexOf(b), o.chapterIds.indexOf(a) + 1)
  assert.deepEqual(store.overview().comments.map((c) => c.chapterId), [a, b])
  assert.equal(store.overview().chapters.find((c) => c.id === b).characterId, anna)
  const chapters = store.overview().chapters.map((c) => c.id); assert.equal(chapters.indexOf(b), chapters.indexOf(a) + 1)

  store.createLink(b, z, 'they meet')
  const apart = state()
  const undoJoin = store.joinChapters(a, b, whole)
  assert.deepEqual(store.overview().comments.map((c) => c.chapterId), [a, a])
  assert.equal(store.overview().links[0].note, 'they meet')
  assert.ok([store.overview().links[0].a, store.overview().links[0].b].includes(a))
  clock.t += 1000
  store.undoRearrange(undoJoin)
  assert.deepEqual(state(), apart)
  store.deleteLink(store.overview().links[0].id)
  store.undoRearrange(undo)
  assert.deepEqual(state(), before)
  assert.ok(copy)
  store.close()
})

test('no red or green, different while there are free colours, and older novels get the new ones', () => {
  const store = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'braid-')), 'novel.db'), { create: true })
  const colours = () => store.overview().characters.map((c) => c.colour)
  const ids = Array.from({ length: COLOURS.length }, (_x, i) => store.createCharacter('C' + i)), all = colours()
  assert.equal(new Set(all).size, COLOURS.length)
  store.deleteCharacter(ids[2]); store.createCharacter('New'); assert.deepEqual(colours().sort(), [...all].sort())
  store.createCharacter('One more'); assert.equal(new Set(colours()).size, COLOURS.length)
  for (const id of store.overview().characters.map((c) => c.id).slice(5)) store.deleteCharacter(id)
  const old = ['#3b6fd4', '#c2513f', '#2f8a63', '#8a56c2', '#b7791f']
  store.overview().characters.forEach((c, i) => store.run('UPDATE characters SET colour = ? WHERE id = ?', old[i], c.id))
  store.renewColours()
  const now = colours()
  assert.deepEqual([now[0], now[3], now[4]], ['#3b6fd4', '#6540b0', '#b5820c']); for (const i of [1, 2]) assert.ok(COLOURS.includes(now[i]))
  store.renewColours(); assert.deepEqual(colours(), now)
  // What someone chose from the grid stays, also red
  store.updateCharacter(store.overview().characters[0].id, { colour: '#ff0000' }); store.renewColours(); assert.equal(colours()[0], '#ff0000')
})

test('several chapters move together, keep their order, and one undo puts all of them back', () => {
  const store = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'braid-')), 'novel.db'), { create: true })
  const order = store.overview().orders[0].id
  const [a] = store.overview().chapters.map((c) => c.id)
  const [b, c, d, e] = ['b', 'c', 'd', 'e'].map((title) => store.createChapter({ title, orderId: 'bc'.includes(title) ? order : null }))
  const now = () => [store.orderIds(order), store.overview().chapters.map((x) => x.id)]
  const start = now()
  const was = store.arrange(order, [b, d, e], true, c); assert.deepEqual(store.orderIds(order), [a, b, d, e, c])
  store.arrange(order, [a, c], false, d); assert.deepEqual(store.orderIds(order), [b, d, e])
  assert.equal(store.arrange(order, [b, d, e], true, null), null) // already there
  const extra = store.createChapter({ title: 'later', orderId: order })
  store.undoArrange(order, was); assert.deepEqual(now(), [[...start[0], extra], [...start[1], extra]])
})

test('a chapter replaced by as much other text: the text before it is kept', () => {
  const store = new Store(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'braid-')), 'novel.db'), { create: true })
  const id = store.createChapter({}).id ?? store.overview().chapters[0].id
  store.saveContent(id, doc('a'.repeat(300))); store.saveContent(id, doc('b'.repeat(300)))
  assert.ok(store.all('SELECT content FROM versions WHERE chapter_id = ?', id).some((v) => v.content.includes('aaaa')))
  store.close()
})
test('files left from a cut-off backup do not stop the next one, and a broken one is not offered', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'braid-')), backups = path.join(dir, 'backups'); fs.mkdirSync(backups)
  fs.writeFileSync(path.join(backups, 'Braid 2026-01-01 1000.braid.tmp'), 'half'); fs.writeFileSync(path.join(backups, 'Braid 2026-01-01 1000.braid'), 'ha')
  const store = new Store(path.join(dir, 'novel.db'), { create: true })
  const good = makeBackup(store, backups); assert.ok(good)
  assert.deepEqual(fs.readdirSync(backups).filter((n) => /braid/.test(n) && n !== path.basename(good)), [])
  fs.writeFileSync(path.join(backups, 'Braid 2026-01-02 1000.braid.tmp'), 'held')
  const real = fs.rmSync; t.mock.method(fs, 'rmSync', (f, o) => { if (String(f).endsWith('1000.braid.tmp')) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); return real(f, o) }); t.mock.method(console, 'error', () => {})
  store.saveContent(store.createChapter({}).id ?? store.overview().chapters[0].id, doc('more'))
  assert.ok(makeBackup(store, backups)); store.close()
})

test('two backups in the same second are two backups, and the second has the last words', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'braid-')), store = new Store(path.join(dir, 'novel.db'), { create: true }), id = store.overview().chapters[0].id
  store.saveContent(id, doc('one')); const a = makeBackup(store, path.join(dir, 'b')); store.saveContent(id, doc('two')); const b = makeBackup(store, path.join(dir, 'b'))
  assert.notEqual(a, b); const last = new Store(b); assert.match(JSON.stringify(last.content(id)), /two/); last.close(); store.close()
})

test('colours: all different, in the grid, and everyone gets their own until they run out', async () => {
  const { GRID } = await import('../src/colours.ts')
  for (const c of COLOURS) assert.ok(GRID.flat().includes(c), c)
  for (const [i, a] of COLOURS.entries()) {
    for (const b of COLOURS.slice(0, i)) assert.ok(difference(a, b) > 0.06, `${a} ${b}`)
    for (const orange of ['#d65a1f', '#b34813', '#f08a52']) assert.ok(difference(a, orange) > 0.09, `${a} is too close to Braid's orange`)
  }
  const { store } = setup()
  const add = (n) => Array.from({ length: n }, (_x, i) => store.createCharacter(`C${i}`))
  add(COLOURS.length)
  const colours = () => store.overview().characters.map((c) => c.colour)
  assert.equal(new Set(colours()).size, COLOURS.length)
  assert.ok(difference(...colours().slice(0, 2)) > 0.25, 'the first two differ a lot')
  store.createCharacter('One more')
  assert.equal(colours().length, COLOURS.length + 1)
})

test('proofreading: suggestions stay out of the text, follow their paragraph, and can be taken back', () => {
  const { store } = setup()
  const block = (text) => ({ type: 'paragraph', attrs: { id: crypto.randomUUID() }, content: [{ type: 'text', text }] })
  const [a, b] = [block('The sea was grey.'), block('It never came.')]
  const whole = { type: 'doc', content: [a, b] }
  const id = store.createChapter({ content: whole })
  const proof = store.keepProof('Book.docx', [{ id, heading: 'Anna', content: whole }])
  const make = (block, from, to, text) => ({ sentAs: id, chapterId: id, block, from, to, old: 'x', runs: [{ text, marks: '' }], was: '', look: '', author: 'Maria', at: 1 })
  const suggestions = [make(a.attrs.id, 12, 16, 'gray'), make(b.attrs.id, 18, 20, 'She')]
  assert.equal(store.takeProof(proof, { suggestions, comments: [], chapters: [] }), 2)
  assert.deepEqual(store.content(id), whole)
  const list = () => store.overview().suggestions
  assert.deepEqual(list().map((s) => [s.from, s.runs[0].text, s.decided]), [[12, 'gray', null], [18, 'She', null]])

  // The same file again, also after a no
  store.decide([list()[0].id], 'rejected')
  assert.equal(store.takeProof(proof, { suggestions, comments: [], chapters: [] }), 0)
  assert.equal(list().length, 1)

  // Splitting, joining and undoing that
  const undo = store.splitChapter(id, [{ title: '', content: { type: 'doc', content: [a] } }, { title: '', content: { type: 'doc', content: [b] } }])
  assert.equal(list()[0].chapterId, undo.made[0])
  assert.deepEqual(store.homes([a.attrs.id, b.attrs.id, 'gone']), { [a.attrs.id]: id, [b.attrs.id]: undo.made[0] })
  const back = store.joinChapters(id, undo.made[0], whole)
  assert.equal(list()[0].chapterId, id)
  store.undoRearrange(back)
  assert.equal(list()[0].chapterId, undo.made[0])
  store.undoRearrange(undo)
  assert.equal(list()[0].chapterId, id, 'and it was not deleted with the chapter')

  // Many at once
  const after = { type: 'doc', content: [a, block('She never came.')] }
  const note = store.acceptIn([{ id, content: after }], [list()[0].id])
  assert.deepEqual([store.content(id), list()[0].decided], [after, 'accepted'])
  store.undoAccept(note)
  assert.deepEqual([store.content(id), list()[0].decided], [whole, null])
  assert.ok(store.versions(id).length)
})
