// Runs on its own, beside Braid: reading a dictionary takes a moment, and that must not hold up your typing.
// It is told which dictionaries to use, and then answers two questions: which of these words are misspelled,
// and what could this one have been. spelling.js does the asking.
//
// The checking itself is Hunspell, which LibreOffice and Firefox use too.
const fs = require('node:fs')
const { readDictionary } = require('./bdic')

const LATIN = /\p{Script=Latin}/u
const loaded = new Map()
let inUse = []

async function load(file) {
  const { createHunspellFromStrings } = await import('hunspell-wasm')
  const { others, groups, affixes, replacements, words } = readDictionary(fs.readFileSync(file))
  const rules = [
    'SET UTF-8',
    ...others.filter((l) => !l.startsWith('SET ')),
    ...groups,
    ...affixes,
    `REP ${replacements.length}`,
    ...replacements,
  ]
  const engine = await createHunspellFromStrings(rules.join('\n') + '\n', [words.length, ...words].join('\n') + '\n')
  return { engine, latin: LATIN.test(words[words.length >> 1]), english: /[\\/]en-/.test(file) }
}
async function use(files) {
  for (const [file, { engine }] of loaded)
    if (!files.includes(file)) {
      engine.dispose()
      loaded.delete(file)
    }
  for (const file of files) if (!loaded.has(file)) loaded.set(file, await load(file))
  inUse = [...loaded.values()]
}

/** A Russian dictionary has nothing to say about a word in Latin letters, and the other way round. */
const voters = (word) => inUse.filter((d) => d.latin === LATIN.test(word))
function accepts({ engine, english }, word) {
  if (engine.testSpelling(word)) return true
  // "l'homme" is two words. In English, "dont't" would pass that way.
  const parts = word.split("'")
  return !english && parts.length > 1 && parts.every((p) => p.length < 2 || engine.testSpelling(p))
}
const isMisspelled = (word) => {
  const asked = voters(word)
  return asked.length > 0 && !asked.some((d) => accepts(d, word))
}
/** The best ones of each language first. */
function suggest(word) {
  const lists = voters(word).map((d) => d.engine.getSpellingSuggestions(word))
  const longest = Math.max(0, ...lists.map((l) => l.length))
  return [
    ...new Set(
      Array.from({ length: longest }, (_, i) => lists.map((l) => l[i]))
        .flat()
        .filter(Boolean),
    ),
  ].slice(0, 5)
}

const does = { use, misspelled: (words) => words.filter(isMisspelled), suggest }
let last = Promise.resolve() // one at a time, in the order they were asked
process.parentPort.on('message', ({ data: { id, what, value } }) => {
  last = last.then(async () => {
    try {
      process.parentPort.postMessage({ id, result: await does[what](value) })
    } catch (error) {
      process.parentPort.postMessage({ id, error: String(error?.message ?? error) })
    }
  })
})
