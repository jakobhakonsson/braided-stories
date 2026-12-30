// Which lines start a chapter, and that a cut never loses a word.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chapterLines, cut, isChapterLine, noteFrom, join, textOf } from '../src/splitting.ts'
const p = (text, marks) => ({ type: 'paragraph', attrs: { id: text }, ...(text ? { content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] } : {}) })
const doc = (...content) => ({ type: 'doc', content })

test('lines that start a chapter', () => {
  for (const line of ['Chapter 1', 'chapter 12', 'CHAPTER IV', ' Chapter Four ', 'Chapter twenty-one', 'Chapter 4.', 'Chapter 4:', 'Chapter 4: The inn', 'Chapter 4 – The inn', 'Chapter 4 The Inn', 'Kapitel 3', 'Part Two', 'Del 2', 'Prologue', 'Epilog']) assert.ok(isChapterLine(line), line)
  for (const line of ['Part of him wanted to leave.', 'Chapter one of her life was over.', 'Chapter 4 was the hardest to write.', 'Part two of the plan was simple.', 'Chapter', 'Chapters 1', 'In chapter 4', 'Prologues are hard.', 'Part one-sided', 'I', '4', '', 'Part one. He left.', 'Chapter 4. Then it rained!', 'Chapter 4: ' + 'x'.repeat(80)]) assert.ok(!isChapterLine(line), line)
})
test('a cut keeps every word, and the line becomes the title', () => {
  const text = doc(p('Before'), p(''), p('Chapter 1'), p(''), p('One'), p('Chapter 2'), p('Two'))
  assert.deepEqual(chapterLines(text), [2, 5])
  const pieces = cut(text, [2, 5], 'Anna')
  assert.deepEqual(pieces.map((x) => [x.title, x.content.content.map(textOf)]), [['Anna', ['Before']], ['Chapter 1', ['One']], ['Chapter 2', ['Two']]])
  assert.deepEqual(cut(doc(p('Chapter 1'), p('One'), p('Chapter 2'), p('Two')), [0, 2], 'file name').map((x) => x.title), ['Chapter 1', 'Chapter 2'])
  assert.deepEqual(cut(doc(p('One'), p('Two')), [1], 'T').map((x) => x.title), ['T', ''])
})
test('a title with a comment also stays in the text', () => {
  const [, second] = cut(doc(p('One'), p('Chapter 2', [{ type: 'comment', attrs: { id: 'c' } }]), p('Two')), [1], '')
  assert.deepEqual([second.title, second.content.content.length], ['Chapter 2', 2])
})
test('joining keeps the second title as a line and gives every paragraph its own id', () => {
  const both = join(doc(p('a')), doc(p('a'), p('b')), 'Chapter 2')
  assert.deepEqual(both.content.map(textOf), ['a', 'Chapter 2', 'a', 'b'])
  assert.equal(new Set(both.content.map((b) => b.attrs.id)).size, 4)
})
test('a title that only repeats the numbering is dropped, a real one is kept', () => {
  for (const [title, note] of [['Chapter 3', ''], ['CHAPTER IV.', ''], ['anna', ''], ['Chapter 4: The inn', 'The inn'], ['Chapter 4 The Inn', 'The Inn'], ['Chapter twenty-one – Snow', 'Snow'], ['Prologue', 'Prologue'], ['The road north', 'The road north'], ['', '']]) assert.equal(noteFrom(title, 'Anna'), note, title)
  assert.deepEqual(cut(doc(p('One'), p('Chapter 2'), p('Two')), [1], '', 'Anna').map((x) => [x.title, x.line]), [['', undefined], ['', 'Chapter 2']])
})
