// The dictionaries, and the questions to them.
//
// Chapters are checked by speller.js. Titles and other small fields are left to the browser inside Electron. Both
// use the same dictionary files, in the folder where Electron keeps them. English comes with Braid and is put
// there before Electron looks, so that nobody has to be asked for it. Another language is downloaded from
// Google when you tick it. Electron does that, except on Windows for languages that Windows can check
// itself. Then Braid downloads the same file.
//
// The names of the files have a version in them. If a new Electron wants a newer version of the English ones, it
// goes back to downloading them without saying so; test/spelling.e2e.mjs fails then. The new files are in
// hunspell_dictionaries.zip, beside every Electron release on GitHub.
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { net, session, utilityProcess } = require('electron')

const BROUGHT = path.join(__dirname, 'dictionaries')
/** Whether Braid brings the dictionary of this language, so that nothing has to be downloaded. */
const isIncluded = (code) => /^en(-|$)/.test(code)

/** Under another name first, so that half a dictionary is never taken for a whole one. */
function put(file, content) {
  fs.writeFileSync(file + '.tmp', content)
  fs.renameSync(file + '.tmp', file)
}
let folder
/** Call this before the app is ready: that is when Electron looks for them. */
function placeDictionaries(dataFolder) {
  folder = path.join(dataFolder, 'Dictionaries')
  fs.mkdirSync(folder, { recursive: true })
  for (const name of fs.readdirSync(BROUGHT).filter((n) => n.endsWith('.bdic'))) {
    const content = fs.readFileSync(path.join(BROUGHT, name))
    const file = path.join(folder, name)
    if (!fs.existsSync(file) || fs.statSync(file).size !== content.length) put(file, content)
  }
}

// -- which file belongs to a language ("da" is da-DK-3-0.bdic) --

const VERSIONS = { en: '10-2', tr: '4-0', tg: '5-0', cy: '1-0', hy: '1-0', gl: '1-0', sh: '4-0', sr: '4-0', fa: '9-0', uk: '5-0' }
function fileOf(code) {
  const language = code.split('-')[0]
  let name = code
  if (language === 'es') name = 'es-ES'
  else if (language === 'tg') name = 'tg-TG'
  else if (code === language && !['gl', 'hy', 'ko', 'sh', 'sq', 'sr'].includes(code))
    name = `${code}-${new Intl.Locale(code).maximize().region}`
  return path.join(folder, `${name}-${VERSIONS[language] ?? '3-0'}.bdic`)
}
/** A dictionary carries a fingerprint of its contents. */
const isWhole = (file) =>
  file.length > 32 &&
  file.toString('latin1', 0, 4) === 'BDic' &&
  crypto
    .createHash('md5')
    .update(file.subarray(file.readUInt32LE(8)))
    .digest()
    .equals(file.subarray(16, 32))

const downloading = new Set()
async function download(file, done) {
  if (downloading.has(file)) return
  downloading.add(file)
  try {
    const answer = await net.fetch('https://redirector.gvt1.com/edgedl/chrome/dict/' + path.basename(file).toLowerCase())
    const content = Buffer.from(await answer.arrayBuffer())
    if (answer.ok && isWhole(content) && !fs.existsSync(file)) {
      put(file, content)
      done()
    }
  } catch {
    // No internet. It tries again at the next start.
  } finally {
    downloading.delete(file)
  }
}

// -- asking speller.js --

let child = null
let dictionaries = [] // the files in use
let asked = 0
const waiting = new Map()
function send(what, value) {
  return new Promise((resolve) => {
    waiting.set(++asked, resolve)
    child.postMessage({ id: asked, what, value })
  })
}
/** Never fails: without an answer, nothing is misspelled. */
function ask(what, value) {
  if (!child) {
    child = utilityProcess.fork(path.join(__dirname, 'speller.js'), [], { serviceName: 'Braid spelling' })
    child.on('message', ({ id, result, error }) => {
      if (error) console.error('Spelling:', error)
      waiting.get(id)?.(result ?? [])
      waiting.delete(id)
    })
    child.once('exit', () => {
      child = null // the next question starts it again
      for (const answer of waiting.values()) answer([])
      waiting.clear()
    })
    void send('use', dictionaries)
  }
  return send(what, value)
}
/** Takes the languages that are ticked now. `changed` is called again when one of them had to be downloaded first. */
async function useLanguages(changed) {
  const files = session.defaultSession.getSpellCheckerLanguages().map(fileOf)
  if (process.platform === 'win32') for (const f of files) if (!fs.existsSync(f)) void download(f, changed)
  dictionaries = files.filter((f) => fs.existsSync(f))
  await ask('use', dictionaries)
}
const misspelled = (words) => ask('misspelled', words)
/** What a misspelled word could have been. Without an answer in time, nothing. */
const suggest = (word) => Promise.race([ask('suggest', word), new Promise((r) => setTimeout(r, 1500, []))])

module.exports = { placeDictionaries, isIncluded, useLanguages, misspelled, suggest }
