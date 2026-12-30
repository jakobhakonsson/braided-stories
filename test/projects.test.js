// Projects, the move of an older novel into one, and restoring that is cut off halfway.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Store } = require('../electron/store')
const { makeBackup, swapIn } = require('../electron/backup')
const { Projects, fingerprint } = require('../electron/projects')

const doc = (...lines) => ({ type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) })
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'braid-'))
function older(data, text = 'Snow fell.') {
  const store = new Store(path.join(data, 'novel.db'), { create: true })
  const anna = store.createCharacter('Anna'), bran = store.createCharacter('Bran')
  const order = store.overview().orders[0].id
  const a = store.createChapter({ characterId: anna, title: 'Road', content: doc(text), orderId: order })
  const b = store.createChapter({ characterId: bran, content: doc('He waited.') })
  store.createLink(a, b)
  store.updateCharacter(anna, { description: 'Tired.' })
  const print = fingerprint(store)
  store.close()
  return print
}
const printOf = (file) => { const s = new Store(file); try { return fingerprint(s) } finally { s.close() } }
const aside = (data) => fs.readdirSync(data).filter((n) => n.startsWith('before projects'))
const backup = (made) => (store) => { made.push(fingerprint(store)); return true }

test('the older novel becomes the first project, unchanged, and the old file is kept', () => {
  const data = folder(), projects = new Projects(data), made = []
  const print = older(data)
  const id = projects.adopt({ backup: backup(made), settings: { order: 'x', panes: [1], theme: 'dark' } })
  assert.deepEqual(made, [print])
  assert.equal(printOf(projects.database(id)), print)
  assert.equal(aside(data).length, 1)
  assert.equal(printOf(path.join(data, aside(data)[0])), print)
  assert.ok(!fs.existsSync(path.join(data, 'novel.db')))
  const [p] = projects.list()
  assert.equal(p.name, 'My novel'); assert.equal(p.folder, 'My novel'); assert.equal(p.words, 4)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(projects.dir(id), 'settings.json'))), { order: 'x', panes: [1] })
  assert.equal(projects.adopt({ backup: backup(made) }), null)
  assert.equal(projects.list().length, 1)
})
test('without a backup nothing is moved', () => {
  const data = folder(), projects = new Projects(data)
  const print = older(data)
  assert.throws(() => projects.adopt({ backup: () => null }), /backed up/)
  assert.throws(() => projects.adopt({ backup: () => { throw new Error('disk full') } }), /disk full/)
  assert.equal(printOf(path.join(data, 'novel.db')), print)
  assert.deepEqual(projects.list(), [])
})
test('interrupted right after copying, it does not become two projects', () => {
  const data = folder(), projects = new Projects(data)
  older(data)
  projects.setAside = () => { throw new Error('power cut') }
  assert.throws(() => projects.adopt({ backup: () => true }), /power cut/)
  delete projects.setAside
  assert.equal(projects.adopt({ backup: () => true }), null)
  assert.equal(projects.list().length, 1)
  assert.equal(aside(data).length, 1)
})
test('starts over from what a failed attempt left behind, and tidies up only copies of this novel', () => {
  const data = folder(), projects = new Projects(data)
  const print = older(data)
  // As 0.13.0 left it when Windows refused to rename the folder: complete, but still called .new. Twice.
  for (const id of ['1804e435-aaaa', '2204e435-bbbb']) {
    fs.mkdirSync(path.join(projects.root, id + '.new'), { recursive: true })
    fs.copyFileSync(path.join(data, 'novel.db'), path.join(projects.root, id + '.new', 'novel.db'))
    fs.writeFileSync(path.join(projects.root, id + '.new', 'project.json'), JSON.stringify({ name: 'My novel', folder: 'My novel', adopted: print }))
  }
  fs.mkdirSync(path.join(projects.root, 'half.new')); fs.writeFileSync(path.join(projects.root, 'half.new', 'novel.db'), 'half')
  fs.mkdirSync(path.join(projects.root, 'other.new')); older(path.join(projects.root, 'other.new'), 'Something else.')
  fs.mkdirSync(path.join(projects.root, 'cut')); fs.writeFileSync(path.join(projects.root, 'cut', 'unfinished'), ''); fs.writeFileSync(path.join(projects.root, 'cut', 'novel.db'), 'half')
  assert.deepEqual(projects.list(), [])
  const id = projects.adopt({ backup: () => true })
  assert.equal(printOf(projects.database(id)), print)
  assert.deepEqual(projects.list().map((p) => p.name), ['My novel'])
  assert.deepEqual(fs.readdirSync(projects.root).sort(), ['cut', 'half.new', 'other.new', id].sort())
  assert.equal(printOf(path.join(data, aside(data)[0])), print)
})
for (const [what, refuses] of [['folders', (from) => fs.statSync(from).isDirectory()], ['anything', () => true]]) test(`works where Windows refuses to rename ${what}`, (t) => {
  const data = folder(), projects = new Projects(data)
  const print = older(data), rename = fs.renameSync
  t.mock.method(fs, 'renameSync', (from, to) => { if (refuses(from)) throw Object.assign(new Error('EISDIR: illegal operation on a directory, rename'), { code: 'EISDIR' }); rename(from, to) })
  const id = projects.adopt({ backup: () => true })
  assert.equal(printOf(projects.database(id)), print); assert.equal(printOf(path.join(data, aside(data)[0])), print)
  assert.ok(!fs.existsSync(path.join(data, 'novel.db')))
  const store = new Store(projects.database(id)); projects.count(id, store); store.close()
  projects.create('Another'); assert.equal(projects.list().length, 2)
})
test('leftovers beside a project that 0.13.0 did manage to make are tidied up', () => {
  const data = folder(), projects = new Projects(data)
  const print = older(data)
  fs.mkdirSync(path.join(projects.root, 'try.new'), { recursive: true }); fs.copyFileSync(path.join(data, 'novel.db'), path.join(projects.root, 'try.new', 'novel.db'))
  fs.mkdirSync(path.join(projects.root, 'done')); fs.copyFileSync(path.join(data, 'novel.db'), path.join(projects.root, 'done', 'novel.db')); fs.rmSync(path.join(data, 'novel.db'))
  projects.write('done', { name: 'My novel', folder: 'My novel', adopted: print })
  const store = new Store(projects.database('done')); store.createCharacter('Dagny'); store.close()
  assert.equal(projects.adopt({ backup: () => true }), null); projects.tidyAll()
  assert.deepEqual(fs.readdirSync(projects.root), ['done']); assert.equal(projects.list()[0].name, 'My novel')
})
test('when the old file cannot step aside, Braid opens anyway, and it is not taken twice', (t) => {
  const data = folder(), projects = new Projects(data)
  older(data)
  const refuse = () => { throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }) }
  const a = t.mock.method(fs, 'renameSync', refuse), c = t.mock.method(console, 'error', () => {})
  const copy = fs.copyFileSync; const d = t.mock.method(fs, 'copyFileSync', (from, to) => { if (String(to).includes('before projects')) refuse(); copy(from, to) })
  const id = projects.adopt({ backup: () => true })
  const store = new Store(projects.database(id)); store.createCharacter('Dagny'); store.close() // and the writer goes on
  a.mock.restore(); d.mock.restore(); c.mock.restore()
  assert.equal(projects.adopt({ backup: () => true }), null)
  assert.equal(projects.list().length, 1); assert.equal(aside(data).length, 1)
})
test('text written in an older version later becomes a project beside the first, an empty one does not', () => {
  const data = folder(), projects = new Projects(data)
  older(data); projects.adopt({ backup: () => true })
  new Store(path.join(data, 'novel.db'), { create: true }).close()
  assert.equal(projects.adopt({ backup: () => true }), null)
  assert.equal(projects.list().length, 1)
  older(data, 'Written later.'); projects.adopt({ backup: () => true })
  assert.deepEqual(projects.list().map((p) => p.name).sort(), ['My novel', 'My novel (from an older Braid)'])
})
test('a real backup of the old novel can be made before the move', () => {
  const data = folder(), projects = new Projects(data), dir = path.join(data, 'Backups')
  older(data)
  projects.adopt({ backup: (s) => makeBackup(s, dir, { force: true }) })
  assert.ok(fs.readdirSync(dir).some((n) => n.endsWith('.braid')))
})
test('projects are separate, and the same name gets its own folder', () => {
  const projects = new Projects(folder())
  const a = projects.create('Winter'), b = projects.create('winter')
  const store = new Store(projects.database(a)); store.createCharacter('Anna'); store.close()
  const other = new Store(projects.database(b)); assert.equal(other.overview().characters.length, 0); other.close()
  assert.deepEqual(projects.list().map((p) => p.folder).sort(), ['Winter', 'winter 2'])
  assert.throws(() => projects.create('  '), /name/)
  assert.throws(() => projects.dir('../x'), /Unknown/)
})
test('a project with a damaged description still shows', () => {
  const projects = new Projects(folder())
  const a = projects.create('Winter')
  fs.writeFileSync(path.join(projects.dir(a), 'project.json'), '{')
  assert.equal(projects.list()[0].name, 'Unnamed project')
})
test('stopped in the middle of restoring a backup: the project shows, with the novel from before', () => {
  const projects = new Projects(folder()), id = projects.create('Winter'), file = projects.database(id)
  const store = new Store(file); store.createCharacter('Anna'); store.close()
  const print = printOf(file)
  fs.copyFileSync(file, file + '.replaced-2026-01-01 10.00.00'); const older = new Store(file + '.replaced-2026-01-01 10.00.00'); older.createCharacter('Old'); older.close()
  fs.renameSync(file, file + '.replaced-2026-02-01 10.00.00')
  fs.writeFileSync(file + '.incoming-2026-02-01 10.00.00', 'the backup on its way in')
  assert.equal(projects.list()[0].name, 'Winter'); assert.equal(printOf(file), print)
  assert.deepEqual(fs.readdirSync(projects.dir(id)).filter((n) => n.includes('incoming')), [])
  for (const name of fs.readdirSync(projects.dir(id))) if (name.startsWith('novel.db')) fs.rmSync(path.join(projects.dir(id), name))
  assert.equal(projects.list()[0].name, 'Winter', 'also without any novel: then opening it says what is wrong')
  assert.throws(() => new Store(file), /missing/)
})

test('a new project does not take the folder of one that was deleted', () => {
  const projects = new Projects(folder()), left = new Set(['Winter'])
  const id = projects.create('Winter', null, (name) => left.has(name))
  assert.equal(projects.read(id).folder, 'Winter 2'); assert.equal(projects.read(id).name, 'Winter')
})

test('a novel that goes missing later is not replaced by an old one', () => {
  const projects = new Projects(folder()), id = projects.create('Winter'), file = projects.database(id), backup = path.join(folder(), 'b.braid')
  fs.copyFileSync(file, backup); swapIn(backup, file)
  fs.renameSync(file, file + '.gone')
  assert.equal(projects.list()[0].name, 'Winter'); assert.ok(!fs.existsSync(file)); assert.throws(() => new Store(file), /missing/)
})
test('stopped while a copy was on its way: the novel from before, with its last words', () => {
  for (const how of ['copying the backup in', 'copying the novel out', 'only -wal moved']) {
    const projects = new Projects(folder()), id = projects.create('Winter'), file = projects.database(id), at = '2026-02-01 10.00.00'
    const store = new Store(file); store.createCharacter('Anna'); store.close(); const print = printOf(file)
    fs.writeFileSync(`${file}.incoming-${at}`, 'the backup')
    if (how === 'copying the backup in') { fs.renameSync(file, `${file}.replaced-${at}`); fs.writeFileSync(file, 'the ba') }
    if (how === 'copying the novel out') fs.writeFileSync(`${file}.replaced-${at}`, fs.readFileSync(file).subarray(0, 5000))
    if (how === 'only -wal moved') { fs.writeFileSync(`${file}.replaced-${at}-wal`, '') ; }
    projects.list(); assert.equal(printOf(file), print, how)
    assert.deepEqual(fs.readdirSync(projects.dir(id)).filter((n) => /incoming/.test(n)), [], how)
  }
})

test('a damaged novel is never given up for a fragment of itself', (t) => {
  const projects = new Projects(folder()), id = projects.create('Winter'), file = projects.database(id), backup = path.join(folder(), 'b.braid')
  fs.copyFileSync(file, backup)
  const bytes = fs.readFileSync(file); bytes.fill(255, 8192, 12288); fs.writeFileSync(file, bytes)
  const fail = (code) => { throw Object.assign(new Error(code), { code }) }
  const { renameSync, copyFileSync } = fs
  t.mock.method(fs, 'renameSync', (a, b) => (String(b).includes('.replaced-') ? fail('EPERM') : renameSync(a, b)))
  t.mock.method(fs, 'copyFileSync', (a, b) => { if (!String(b).includes('.replaced-')) return copyFileSync(a, b); fs.writeFileSync(b, bytes.subarray(0, 5000)); fail('EIO') })
  assert.throws(() => swapIn(backup, file, 50)); t.mock.restoreAll()
  assert.equal(fs.statSync(file).size, bytes.length)
})
