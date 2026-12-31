// Every version says what is new, because the writer reads it before installing.
const test = require('node:test')
const assert = require('node:assert/strict')
const { notesFor } = require('../build/notes.js')
const { version } = require('../package.json')

test('the changelog has a part about this version', () => {
  assert.ok(notesFor(version).length > 40)
  assert.ok(!notesFor(version).includes('## '), 'only this version')
  assert.throws(() => notesFor('0.0.1'))
})
