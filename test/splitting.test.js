// Which lines start a chapter, and that a cut never loses a word.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allChapterLines, chapterLines, findChapters, cut, isChapterLine, noteFrom, join, textOf } from '../src/splitting.ts'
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

const story = (...lines) => lines.flatMap((l) => [l, 'He walked down to the harbour and waited there for the boat.'])
const found = (...lines) => { const { sure, maybe } = findChapters(lines); return [sure.map((i) => lines[i]), maybe.map((i) => lines[i])] }
test('a number or the word chapter on a line of its own starts a chapter', () => {
  assert.deepEqual(found(...story('1', '2.', ' 3 ', '4')), [['1', '2.', ' 3 ', '4'], []])
  assert.deepEqual(found(...story('2', '5', '9', '14')), [['2', '5', '9', '14'], []], 'one character has only some of the numbers')
  assert.deepEqual(found(...story('I', 'II', 'III.', 'IV')), [['I', 'II', 'III.', 'IV'], []])
  assert.deepEqual(found(...story('1', '2', '3', '1', '2')), [['1', '2', '3', '1', '2'], []], 'again in a second part')
  assert.deepEqual(found(...story('Prologue', '1', '2', 'Epilogue')), [['Prologue', '1', '2', 'Epilogue'], []])
  assert.deepEqual(found(...story('Chapter', 'CHAPTER', 'Kapitel')), [['Chapter', 'CHAPTER', 'Kapitel'], []])
  for (const line of ['7)', '- 7 -', '7. The road north', '#7', 'Seven', 'mix', 'He was 7']) assert.deepEqual(found(...story('6', line, '8'))[0], ['6', '8'], line)
})
test('a number that is not part of a series is only offered', () => {
  assert.deepEqual(found(...story('1', '2048', '2', '3')), [['1', '2', '3'], ['2048']])
  assert.deepEqual(found(...story('7')), [[], ['7']])
  assert.deepEqual(found(...story('I')), [[], ['I']])
  assert.deepEqual(found('He counted.', '3', '2', '1', 'It went off with a bang.'), [[], ['3', '2', '1']])
  assert.deepEqual(found(...story('Chapter 1', '1', '2', 'Chapter 2', '1', '2')), [['Chapter 1', 'Chapter 2'], ['1', '2', '1', '2']], 'scenes')
})
test('page numbers are not chapters, also not between chapters', () => {
  const page = (n) => ['They had walked along the river for most of the day and', String(n), 'nobody had said a word.']
  assert.deepEqual(found(...page(1), ...page(2), ...page(3))[0], [])
  assert.deepEqual(found('1', ...page(1), ...page(2), '2', ...page(3), ...page(4), '3', ...page(5)), [['1', '2', '3'], ['1', '2', '3', '4', '5']])
})
test('cutting at numbers: "Chapter" with its number below is one line, and no word is lost', () => {
  const text = doc(p('Chapter'), p(''), p('7'), p('One'), p('Chapter'), p('8.'), p('Two'))
  assert.deepEqual(chapterLines(text), [0, 4])
  assert.deepEqual(cut(text, [0, 4], 'T').map((x) => [x.title, x.content.content.map(textOf)]), [['Chapter 7', ['One']], ['Chapter 8.', ['Two']]])
  const numbers = doc(p('Before'), p('7'), p('One'), p('8'), p('Two'), p('99'), p('Bottles'))
  assert.deepEqual(allChapterLines(numbers), { places: [1, 3, 5], maybe: [5] })
  assert.deepEqual(cut(numbers, [1, 3], 'T', 'Anna').map((x) => [x.title, x.line, x.content.content.map(textOf)]), [['T', undefined, ['Before']], ['', '7', ['One']], ['', '8', ['Two', '99', 'Bottles']]])
  assert.deepEqual(cut(doc(p('One'), p('Seven')), [1], 'T').map((x) => x.content.content.map(textOf)), [['One'], ['Seven']])
})
