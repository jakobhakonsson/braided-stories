// The dictionary files, read and used by the real spell checker.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')
const { readDictionary } = require('../electron/bdic')

const file = (name) => fs.readFileSync(path.join(__dirname, '../electron/dictionaries', name))
const names = fs.readdirSync(path.join(__dirname, '../electron/dictionaries')).filter((n) => n.endsWith('.bdic'))

test('a dictionary is read whole, with its rules', () => {
  for (const name of names) {
    const { words, groups, affixes } = readDictionary(file(name))
    assert.ok(words.length > 45_000, name)
    assert.equal(Number(groups[0].split(' ')[1]), groups.length - 1, 'as many groups as it says')
    assert.ok(affixes.length > 50)
  }
  assert.throws(() => readDictionary(Buffer.from('something else, long enough to be a file')), /Not a dictionary/)
})
test('Hunspell understands it', async () => {
  const { createHunspellFromStrings } = await import('hunspell-wasm')
  for (const [name, right, wrong] of [['en-US-10-2.bdic', 'color', 'colour'], ['en-GB-10-2.bdic', 'colour', 'color']]) {
    const { others, groups, affixes, words } = readDictionary(file(name))
    const engine = await createHunspellFromStrings(['SET UTF-8', ...others, ...groups, ...affixes].join('\n'), [words.length, ...words].join('\n'))
    for (const w of [right, 'walking', 'walked', 'unhappiness', "don't", '3rd']) assert.ok(engine.testSpelling(w), w)
    for (const w of [wrong, 'wrongg', 'writed', 'dont']) assert.ok(!engine.testSpelling(w), w)
    assert.ok(engine.getSpellingSuggestions('wrongg').includes('wrong'))
    engine.dispose()
  }
})
