// Braid is made with the work of many others, and their licenses ask that their names and terms come along.
// This collects them from node_modules into dist/third-party.txt, which is installed beside Braid. It
// runs with every build, so a new package cannot be forgotten.
const fs = require('node:fs')
const path = require('node:path')
const root = path.join(__dirname, '..')
const { packages } = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))

/** Only needed to build or test Braid, so not part of it. */
const TOOLS = /^(@types\/|@vitejs\/|electron$|electron-builder$|playwright-core$|typescript$|vite$)/

/** Where node_modules has the package that `from` means by this name: the nearest one. */
function find(name, from) {
  for (let at = from; ; at = at.slice(0, Math.max(0, at.lastIndexOf('node_modules/') - 1))) {
    const place = `${at ? at + '/' : ''}node_modules/${name}`
    if (packages[place]) return place
    if (!at) return null
  }
}
/** Every package that is part of Braid, with the ones those need. */
function parts() {
  const found = new Set()
  const add = (names, from) => {
    for (const name of names) {
      const place = find(name, from)
      if (!place || found.has(place) || TOOLS.test(name)) continue
      found.add(place)
      const { dependencies, peerDependencies } = packages[place]
      add(Object.keys({ ...dependencies, ...peerDependencies }), place)
    }
  }
  add(Object.keys({ ...packages[''].dependencies, ...packages[''].devDependencies }), '')
  return [...found].sort()
}
/** For the few packages that name this license but do not bring its text. */
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`
/** Not a package any more: the drawings in src/art/doodles, on Braid's empty pages. */
const DRAWINGS = `Open Doodles by Pablo Stanley, https://www.opendoodles.com
License: CC0-1.0, https://creativecommons.org/publicdomain/zero/1.0/

Taken from react-open-doodles 1.0.5, https://github.com/lunahq/react-open-doodles
License: MIT

Copyright (c) 2020 Luna

${MIT}
`
const line = '\n' + '-'.repeat(90) + '\n\n'
function notices() {
  const texts = parts().map((place) => {
    const folder = path.join(root, place)
    const { name, version, license, licenses, author, repository, homepage } = JSON.parse(
      fs.readFileSync(path.join(folder, 'package.json'), 'utf8'),
    )
    const terms =
      license ??
      [licenses]
        .flat()
        .map((l) => l?.type)
        .join(' or ')
    const files = fs
      .readdirSync(folder)
      .filter((f) => /^(licen[cs]e|copying|notice)/i.test(f) && fs.statSync(path.join(folder, f)).isFile())
    const by = typeof author === 'string' ? author : author?.name
    const from = homepage ?? repository?.url ?? repository
    const about = [`${name} ${version}`, `License: ${terms}`, by && `By: ${by}`, from && `From: ${from}`]
      .filter(Boolean)
      .join('\n')
    const texts = files.map((f) => fs.readFileSync(path.join(folder, f), 'utf8').trim())
    if (!texts.length && terms === 'MIT') texts.push(MIT)
    if (!texts.length) throw new Error(`${place} does not say what its license is`)
    return [about, ...texts].join('\n\n') + '\n'
  })
  const dictionaries = fs.readFileSync(path.join(root, 'electron/dictionaries/NOTICE.txt'), 'utf8')
  return [
    'Braid contains the work of others. These are their names and terms. Those of Electron and Chromium\nare in LICENSE.electron.txt and LICENSES.chromium.html.\n',
    dictionaries,
    DRAWINGS,
    ...texts,
  ].join(line)
}
module.exports = { parts, notices }
if (require.main === module) fs.writeFileSync(path.join(root, 'dist', 'third-party.txt'), notices())
