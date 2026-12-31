// Everything Braid contains comes with its license, and none of them clashes with Braid's own.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { parts, notices } = require('../build/notices.js')

// These may be part of a program under GPL-3.0. Before adding one here, look it up on gnu.org/licenses/license-list.html.
const FINE = ['MIT', 'ISC', 'BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'BlueOak-1.0.0', 'Python-2.0', 'PSF-2.0', 'OFL-1.1', 'Apache-2.0', '0BSD',
  '(MIT AND Zlib)', '(MIT OR GPL-3.0-or-later)', '(LGPL-2.0 OR GPL-2.0 OR MPL-1.1)']

test('every part of Braid may be shared under its license, and is named', () => {
  const all = parts(), text = notices()
  assert.ok(all.length > 60, String(all.length))
  for (const place of all) {
    const { name, version, license } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', place, 'package.json'), 'utf8'))
    assert.ok(FINE.includes(license), `${name}: ${license}`)
    assert.ok(text.includes(`${name} ${version}\n`), name)
  }
  for (const name of ['hunspell-wasm', 'react', '@tiptap/core', 'prosemirror-model', 'SCOWL', 'Literata', 'Pablo Stanley', '(c) 2020 Luna']) assert.ok(text.includes(name), name)
})
