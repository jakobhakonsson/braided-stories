const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { Store } = require('../electron/store')
const { makeBackup } = require('../electron/backup')
const { Projects, fingerprint } = require('../electron/projects')

const doc = (...lines) => ({ type: 'doc', content: lines.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })) })
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'braid-'))
function older(data, text = 'Snow fell.') {
  const store = new Store(path.join(data, 'novel.db'))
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
test('interrupted halfway through copying, it starts over', () => {
  const data = folder(), projects = new Projects(data)
  const print = older(data)
  fs.mkdirSync(path.join(projects.root, 'abc.new'), { recursive: true })
  fs.writeFileSync(path.join(projects.root, 'abc.new', 'novel.db'), 'half')
  const id = projects.adopt({ backup: () => true })
  assert.equal(printOf(projects.database(id)), print)
  assert.equal(projects.list().length, 1)
})
test('text written in an older version later becomes a project beside the first, an empty one does not', () => {
  const data = folder(), projects = new Projects(data)
  older(data); projects.adopt({ backup: () => true })
  new Store(path.join(data, 'novel.db')).close()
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
