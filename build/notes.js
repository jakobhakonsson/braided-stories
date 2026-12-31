// Takes what CHANGELOG.md says about one version, for the text on its download page.
// `node build/notes.js` prints it for the version in package.json.
const fs = require('node:fs')
const path = require('node:path')

function notesFor(version) {
  const parts = fs
    .readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8')
    .replace(/\r/g, '')
    .split(/^## /m)
  const part = parts.find((p) => p.startsWith(`${version}\n`))
  if (!part) throw new Error(`CHANGELOG.md says nothing about ${version}`)
  return part.slice(version.length).trim()
}

module.exports = { notesFor }
if (require.main === module) console.log(notesFor(require('../package.json').version))
