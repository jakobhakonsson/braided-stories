// Find and replace: what matches, and that replacing touches nothing else.
import assert from 'node:assert/strict'
import test from 'node:test'
import { bundle } from './bundle.mjs'

const F = await bundle(`export * from './searching'; export { schema } from './editing'; export { Transform } from '@tiptap/pm/transform'`)
const p = (...content) => ({ type: 'paragraph', attrs: { id: 'p' }, content: content.map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)) })
const t = (text, ...marks) => ({ type: 'text', text, marks: marks.map((m) => (m.startsWith('#') ? { type: 'comment', attrs: { id: m.slice(1) } } : { type: m })) })
const doc = (...ps) => F.schema.nodeFromJSON({ type: 'doc', content: ps })
const options = (text, more = {}) => ({ ...F.PLAIN, text, ...more })
const look = (d, o) => {
  const s = F.compile(o)
  // What the worker does in the app
  if (o.regex) for (const { text } of F.paragraphs(d)) s.known.set(text, F.matchAll(s.pattern, text, true))
  return F.matchesIn(s, d)
}
const found = (text, query, more) => look(doc(p(text)), options(query, more)).map((m) => m.text)
const replaced = (d, query, by, more) => {
  const o = options(query, more), tr = new F.Transform(d)
  F.replaceMatches(tr, o, look(d, o), by)
  tr.doc.check()
  return tr.doc
}
const short = (d) => d.toJSON().content.map((b) => (b.content ?? []).map((n) => (n.type === 'hardBreak' ? '|' : n.text + (n.marks ? `[${n.marks.map((m) => m.attrs?.id ?? m.type)}]` : ''))))

test('capitals, whole words and quotes', () => {
  assert.deepEqual(found('Anna and anna, Annabel', 'anna'), ['Anna', 'anna', 'Anna'])
  assert.deepEqual(found('Anna and anna, Annabel', 'anna', { matchCase: true }), ['anna'])
  assert.deepEqual(found('Anna and anna, Annabel', 'Anna', { whole: true }), ['Anna', 'anna'])
  assert.deepEqual(found('hår är här', 'är', { whole: true }), ['är'])
  assert.deepEqual(found('It’s “here”. (a.b)', "it's \"here\""), ['It’s “here”'])
  assert.deepEqual(found('a.b acb', 'a.b'), ['a.b'])
})
test('accents only when you ask for it', () => {
  assert.deepEqual(found('har här', 'har'), ['har'])
  assert.deepEqual(found('har här Hår', 'har', { ignoreAccents: true }), ['har', 'här', 'Hår'])
  assert.deepEqual(found('cafe\u0301 e café', 'café', { ignoreAccents: true }), ['cafe\u0301', 'café'])
  assert.deepEqual(found('Søren 😀 soren', 'søren', { ignoreAccents: true }), ['Søren', 'soren'])
})
test('regular expressions', () => {
  assert.deepEqual(found('Anna 12, Bran 7', '(\\w+) (\\d+)', { regex: true }), ['Anna 12', 'Bran 7'])
  assert.deepEqual(found('aaa', 'x*', { regex: true }), [])
  assert.throws(() => F.compile(options('(', { regex: true })))
  assert.throws(() => F.compile(options('a) (b', { regex: true, whole: true })))
  assert.deepEqual(short(replaced(doc(p('Lind, Anna')), '(\\w+), (\\w+)', '$2 $1 $$ $9 $&', { regex: true })), [['Anna Lind $ $9 Lind, Anna']])
  assert.deepEqual(short(replaced(doc(p('one two')), ' ', '\\n', { regex: true })), [['one', '|', 'two']])
  assert.deepEqual(short(replaced(doc(p('one', { type: 'hardBreak' }, 'two')), '\\n', ' ', { regex: true })), [['one two']])
  assert.deepEqual(short(replaced(doc(p('one')), 'one', '$1\\n')), [['$1\\n']], 'only then these mean anything')
})
test('looks and comments stay', () => {
  assert.deepEqual(short(replaced(doc(p('the ', t('colour', 'bold'), ' red')), 'colour', 'color')), [['the ', 'color[bold]', ' red']])
  assert.deepEqual(short(replaced(doc(p('Mr ', t('Smith', '#c1'), ' left')), 'smith', 'Jones')), [['Mr ', 'Jones[c1]', ' left']])
  assert.deepEqual(short(replaced(doc(p('John ', t('Smith', '#c1'), ' left')), 'John Smith', 'Eva Berg')), [['Eva Berg[c1]', ' left']])
  assert.deepEqual(short(replaced(doc(p('a ', t('b', 'italic'), 'c')), 'bc', '')), [['a ']])
  assert.deepEqual(short(replaced(doc(p('😀😀')), '😀', '😁')), [['😁😁']])
})
test('every match, and nothing else, also when the new words contain the old', () => {
  const d = doc(p('cat cat'), p('concat'), p('dog'))
  assert.deepEqual(short(replaced(d, 'cat', 'cats')), [['cats cats'], ['concats'], ['dog']])
  assert.deepEqual(short(replaced(d, 'cat', 'cat')), short(d))
})
