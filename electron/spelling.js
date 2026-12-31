// English spelling works without the internet. Electron downloads a dictionary from Google the
// first time a language is used, unless the file is already in the folder where it keeps them.
// So Braid brings the English ones along and puts them there before Electron looks.
//
// The names have a version in them. If a new Electron wants a newer version, it goes back to
// downloading without saying so; test/spelling.e2e.mjs fails then. The new files are in
// hunspell_dictionaries.zip, beside every Electron release on GitHub.
const fs = require('node:fs')
const path = require('node:path')

const BROUGHT = path.join(__dirname, 'dictionaries')
/** Whether Braid brings the dictionary of this language, so that nothing has to be downloaded. */
const isIncluded = (code) => /^en(-|$)/.test(code)

/** Call this before the app is ready: that is when Electron looks for them. */
function placeDictionaries(dataFolder) {
  const folder = path.join(dataFolder, 'Dictionaries')
  fs.mkdirSync(folder, { recursive: true })
  for (const name of fs.readdirSync(BROUGHT).filter((n) => n.endsWith('.bdic'))) {
    const content = fs.readFileSync(path.join(BROUGHT, name))
    const file = path.join(folder, name)
    if (fs.existsSync(file) && fs.statSync(file).size === content.length) continue
    // Under another name first, so that half a dictionary is never taken for a whole one.
    fs.writeFileSync(file + '.tmp', content)
    fs.renameSync(file + '.tmp', file)
  }
}

module.exports = { placeDictionaries, isIncluded }
