// Proofreading, word by word: whatever comes back, accepting everything must give exactly the text of
// the proofreader, and rejecting everything exactly the text that was sent.
const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const JSZip = require('jszip')
const { DOMParser } = require('@xmldom/xmldom')
const { toDocx } = require('../electron/exporting')

const parse = (xml) => new DOMParser().parseFromString(xml, 'text/xml')
let P
test.before(async () => {
  const { bundle } = await import('./bundle.mjs')
  P = await bundle(`export * from './proofText'; export * from './proofWord'; export * from './proofreading'
    export { schema } from './editing'; export { Transform } from '@tiptap/pm/transform'`)
})

const p = (...content) => ({
  type: 'paragraph',
  attrs: { id: randomUUID() },
  content: content.filter(Boolean).map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)),
})
const look = (text, ...marks) => ({ type: 'text', text, marks: marks.map((type) => ({ type })) })
const item = (...content) => ({ type: 'listItem', content })
const doc = (...content) => ({ type: 'doc', content })
const lines = (...texts) => doc(...texts.map((t) => p(t)))
const node = (json) => P.schema.nodeFromJSON(json)
const textOf = (json) => P.flatten(node(json)).text

/** Changes one text into another by way of suggestions, in any order, and checks every step. */
function through(before, after, order = (list) => list, undo = true) {
  const S = P.flatten(node(before))
  const F = P.flatten(node(after))
  const suggestions = P.differences(S.text, F.text, true).map((c, i) => ({
    id: String(i),
    from: c.from,
    to: c.to,
    old: S.text.slice(c.from, c.to),
    runs: P.runsBetween(F, c.at, c.until),
    decided: null,
  }))
  let now = node(before)
  const left = order([...suggestions])
  while (left.length) {
    const all = P.locate(S, P.flatten(now), suggestions)
    const placed = left.map((s) => all.find((x) => x.suggestion === s))
    for (const x of all)
      assert.equal(
        x.state,
        left.includes(x.suggestion) ? 'open' : 'done',
        `${JSON.stringify(x.suggestion)}\n${S.text}\n---\n${F.text}\n---\n${P.flatten(now).text}`,
      )
    const tr = new P.Transform(now)
    assert.deepEqual(P.acceptAll(tr, [placed[0]]), [])
    now = tr.doc
    left.shift().decided = 'accepted'
  }
  assert.equal(P.flatten(now).text, F.text, JSON.stringify([S.text, F.text, P.flatten(now).text, suggestions], null, 1))
  const tr = new P.Transform(node(before))
  assert.deepEqual(
    P.acceptAll(
      tr,
      P.locate(
        S,
        S,
        suggestions.map((x) => ({ ...x, decided: null })),
      ),
    ),
    [],
  )
  assert.equal(P.flatten(tr.doc).text, F.text)
  // Undoing one of them opens it again, and only that one
  for (const s of undo ? suggestions : []) {
    const without = P.locate(
      S,
      S,
      suggestions.map((x) => ({ ...x, decided: null })),
    ).filter((x) => x.suggestion.id !== s.id)
    const tr = new P.Transform(node(before))
    P.acceptAll(tr, without)
    const open = P.locate(S, P.flatten(tr.doc), suggestions).filter((x) => x.state === 'open')
    assert.deepEqual(
      open.map((x) => x.suggestion.id),
      [s.id],
      JSON.stringify([S.text, F.text, P.flatten(tr.doc).text, suggestions], null, 1),
    )
  }
  return suggestions
}

test('every kind of change, alone', () => {
  const base = lines('The sea was grey.', 'Anna waited for the boat.', 'It never came.')
  const cases = [
    lines('The sea was gray.', 'Anna waited for the boat.', 'It never came.'),
    lines('The sea was grey.', 'Anna waited for the boat.', 'Nobody spoke.', 'It never came.'),
    lines('First.', 'The sea was grey.', 'Anna waited for the boat.', 'It never came.', 'Last.'),
    lines('Anna waited for the boat.', 'It never came.'),
    lines('The sea was grey.', 'Anna waited for the boat.'),
    lines('The sea was grey.', 'Anna waited.', 'For the boat.', 'It never came.'),
    lines('The sea was grey. Anna waited for the boat.', 'It never came.'),
    lines('It never came.', 'The sea was grey.', 'Anna waited for the boat.'),
    lines('Something else entirely.'),
    lines(''),
  ]
  for (const after of cases) through(base, after)
})

test('suggestions are whole words, and a rewritten sentence is one', () => {
  const s = (a, b) => through(lines(a), lines(b)).map((x) => [x.old, x.runs.map((r) => r.text).join('')])
  assert.deepEqual(s('I recieve the letter.', 'I receive the letter.'), [['recieve', 'receive']])
  assert.deepEqual(s('He recieved a leter today.', 'He received a letter today.'), [
    ['recieved', 'received'],
    ['leter', 'letter'],
  ])
  assert.equal(s('She walked slowly down to the harbour.', 'She ran all the way to the quay.').length <= 2, true)
})

// The first has the same few words over and over, which is the hardest to keep apart.
const FEW = 'the a sea boat Anna waited and then very very grey , . “ ” came never it was'.split(' ')
const MANY = [...FEW, ...Array.from({ length: 400 }, (_x, i) => 'w' + i.toString(36))]
for (const [name, vocabulary] of [
  ['few', FEW],
  ['many', MANY],
])
  test(`any change to any text comes out right, whatever the order of accepting, with ${name} words`, () => {
    let seed = 7
    const random = (n) => (seed = (seed * 48271) % 2147483647) % n
    const sentence = () => Array.from({ length: 1 + random(9) }, () => vocabulary[random(vocabulary.length)]).join(' ')
    for (let round = 0; round < 600; round++) {
      const a = Array.from({ length: 1 + random(6) }, () => (random(9) ? sentence() : ''))
      const b = [...a]
      for (let i = 0; i < 1 + random(5); i++) {
        const at = random(b.length)
        const w = b[at].split(' ')
        const what = random(7)
        if (what === 0) b.splice(at, 0, sentence())
        else if (what === 1 && b.length > 1) b.splice(at, 1)
        else if (what === 2) b.splice(at, 1, w.slice(0, w.length >> 1).join(' '), w.slice(w.length >> 1).join(' '))
        else if (what === 3 && at) b.splice(at - 1, 2, b[at - 1] + ' ' + b[at])
        else if (what === 4) b[at] = [...w.slice(0, 1), 'new', ...w.slice(1)].join(' ')
        else if (what === 5) b[at] = w.slice(1).join(' ')
        else b[at] = sentence()
      }
      through(
        lines(...a),
        lines(...b),
        (list) => (random(2) ? list.reverse() : list.sort(() => random(3) - 1)),
        vocabulary === MANY,
      )
    }
  })
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { readProof } = require('../electron/importing')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'braid-proof-'))
test.after(() => fs.rmSync(dir, { recursive: true, force: true }))

const FORMAT = { font: 'Times New Roman', size: 12, spacing: 1.15 }
const heading = (text) => ({ type: 'heading', attrs: { level: 2, id: randomUUID() }, content: [{ type: 'text', text }] })
/** Two chapters with everything a chapter may hold. */
const sample = () => ({
  id: randomUUID(),
  sentAt: 1,
  chapters: [
    {
      id: 'one',
      heading: 'Anna',
      content: doc(
        p('The sea was ', look('very', 'italic'), ' grey, and the “boat” was late.  Two spaces.'),
        p('Anna waited for the boat.', { type: 'hardBreak' }, 'It never came.'),
        { type: 'horizontalRule' },
        heading('A letter'),
        { type: 'blockquote', attrs: { id: randomUUID() }, content: [p('Dear Anna,'), p('I will be late.')] },
        { type: 'bulletList', content: [item(p('bread')), item(p('salt'))] },
        p(),
        p(look('Bold', 'bold'), ' and ', look('all of it', 'bold', 'italic', 'underline', 'strike'), '.'),
      ),
    },
    { id: 'two', heading: 'Bran', content: lines('Bran saw the light go out.', 'He ran down the long road to the harbour.') },
    { id: 'three', heading: 'Anna', content: lines('In the morning the harbour was empty.', 'Anna went home alone and slept.') },
  ],
})
async function send(sent) {
  const file = path.join(dir, `${randomUUID()}.docx`)
  const book = { format: FORMAT, comments: new Map(), chapters: sent.chapters }
  fs.writeFileSync(file, await toDocx(book, { proof: sent.id }))
  return file
}
/** What a proofreader's program does to the file: `change` gets the text part, as XML. */
async function edit(file, change) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file))
  zip.file('word/document.xml', change(await zip.file('word/document.xml').async('string')))
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
}
async function look_(sent, file) {
  const back = await readProof(file)
  return P.findSuggestions(sent, P.readReturned(back, parse), P.schema, 5)
}
const brief = (found) => found.suggestions.map((s) => [s.sentAs, s.old, s.runs && s.runs.map((r) => r.text).join('')])

test('a file that comes back unchanged has nothing to say, and knows where it is from', async () => {
  const sent = sample()
  const file = await send(sent)
  assert.equal((await readProof(file)).proof, sent.id)
  const zip = await JSZip.loadAsync(fs.readFileSync(file))
  assert.match(await zip.file('word/settings.xml').async('string'), /<w:trackRevisions/)
  assert.deepEqual(await look_(sent, file), { suggestions: [], comments: [], missing: [], notes: [] })
})

test('also after LibreOffice has saved it', { skip: !fs.existsSync('/usr/bin/soffice') }, async () => {
  const sent = sample()
  const file = await send(sent)
  const out = path.join(dir, 'office')
  execFileSync(
    'soffice',
    ['--headless', `-env:UserInstallation=file://${dir}/profile`, '--convert-to', 'docx', '--outdir', out, file],
    {
      stdio: 'ignore',
    },
  )
  const back = path.join(out, path.basename(file))
  assert.equal((await readProof(back)).proof, sent.id)
  assert.deepEqual(await look_(sent, back), { suggestions: [], comments: [], missing: [], notes: [] })

  // And with suggestions in it, which LibreOffice then writes in its own way
  await edit(file, (xml) =>
    swap(xml, 'Bran saw the light go out.', run('Bran saw the '), gone('light'), added('lamp'), run(' go out.')),
  )
  execFileSync(
    'soffice',
    ['--headless', `-env:UserInstallation=file://${dir}/profile`, '--convert-to', 'docx', '--outdir', out, file],
    { stdio: 'ignore' },
  )
  const found = await look_(sent, back)
  assert.deepEqual([brief(found), found.suggestions[0].author], [[['two', 'light', 'lamp']], 'Maria Lind'])
})

/**
 * As Google Docs writes a file: it forgets the hidden id, renames the styles, wraps things in boxes of its own,
 * says of every run what it is not, and adds an empty paragraph. Made after examples, not by Google Docs itself.
 */
async function likeGoogle(file) {
  await edit(file, (xml) =>
    xml
      .replace(/<w:pStyle w:val="(?!Heading)\w+"\/>/g, '')
      .replace(/<w:r>(?!<w:rPr>)/g, '<w:r><w:rPr></w:rPr>')
      .replace(/<w:rPr>(.*?)<\/w:rPr>/g, (all, x) =>
        /w:(ins|del) /.test(x)
          ? all
          : `<w:rPr>${x.replace(/<w:(b|i|strike)\/>/g, '<w:$1 w:val="1"/>')}${/<w:b\/>/.test(x) ? '' : '<w:bCs w:val="0"/>'}<w:rtl w:val="0"/></w:rPr>`,
      )
      .replace(
        /(<w:(ins|del) [^>]*>(?:(?!<\/w:\2>).)*<\/w:\2>)/g,
        '<w:sdt><w:sdtPr><w:tag w:val="goog_rdk_1"/></w:sdtPr><w:sdtContent>$1</w:sdtContent></w:sdt>',
      )
      .replace('<w:sectPr', '<w:p><w:pPr><w:rPr/></w:pPr></w:p><w:sectPr'),
  )
  const zip = await JSZip.loadAsync(fs.readFileSync(file))
  zip.remove('docProps/custom.xml')
  zip.remove('docProps/core.xml')
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
}

const BY = 'w:id="901" w:author="Maria Lind" w:date="2026-12-30T10:00:00Z"'
const run = (text, look = '') => `<w:r>${look && `<w:rPr>${look}</w:rPr>`}<w:t xml:space="preserve">${text}</w:t></w:r>`
const gone = (text) => `<w:del ${BY}><w:r><w:delText xml:space="preserve">${text}</w:delText></w:r></w:del>`
const added = (text) => `<w:ins ${BY}>${run(text)}</w:ins>`
/** Swaps one run, found by its text, for something else. */
const swap = (xml, text, ...by) => {
  const parts = xml.split('<w:r>')
  const i = parts.findIndex((x) => x.includes(`>${text}<`))
  assert.ok(i > 0, `there is no run “${text}”`)
  const end = parts[i].indexOf('</w:r>') + 6
  parts[i] = by.join('') + parts[i].slice(end)
  return (
    parts.slice(0, i).join('<w:r>') +
    parts[i] +
    parts
      .slice(i + 1)
      .map((x) => '<w:r>' + x)
      .join('')
  )
}

test('tracked changes, with who made them and when, and comments', async () => {
  const sent = sample()
  const file = await send(sent)
  await edit(file, (xml) =>
    swap(
      swap(
        xml,
        'Bran saw the light go out.',
        run('Bran saw the '),
        gone('light'),
        added('lamp'),
        run(' go out'),
        gone('.'),
        added(', and ran.'),
      ),
      'Anna went home alone and slept.',
      run('Anna went '),
      '<w:commentRangeStart w:id="7"/>',
      run('home alone'),
      '<w:commentRangeEnd w:id="7"/><w:r><w:commentReference w:id="7"/></w:r>',
      run(' and slept.'),
    ),
  )
  const zip = await JSZip.loadAsync(fs.readFileSync(file))
  zip.file(
    'word/comments.xml',
    `<w:comments xmlns:w="w"><w:comment w:id="7" w:author="Maria Lind" w:date="2026-12-30T11:00:00Z"><w:p>${run('Alone?')}</w:p><w:p>${run('Really?')}</w:p></w:comment></w:comments>`,
  )
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  const found = await look_(sent, file)
  assert.deepEqual(brief(found), [
    ['two', 'light', 'lamp'],
    ['two', '', ', and ran'],
  ])
  for (const s of found.suggestions) assert.deepEqual([s.author, s.at], ['Maria Lind', Date.parse('2026-12-30T10:00:00Z')])
  const [c] = found.comments
  const text = textOf(sent.chapters[2].content)
  assert.deepEqual(
    [c.sentAs, text.slice(c.from, c.to), c.author, c.body],
    ['three', 'home alone', 'Maria Lind', 'Alone?\nReally?'],
  )
})

test('changes made without Track Changes are found all the same', async () => {
  const sent = sample()
  const file = await send(sent)
  await edit(file, (xml) => {
    xml = xml.replace('the light go out', 'the lamp go out').replace('and slept.', 'and slept. The end.')
    // A paragraph of its own, and one that is gone
    xml = swap(xml, 'He ran down the long road to the harbour.', run('He ran.'), '</w:p><w:p>', run('Nobody followed.'))
    return xml.replace(/<w:p>(?:(?!<\/w:p>).)*I will be late\..*?<\/w:p>/, '')
  })
  const found = await look_(sent, file)
  assert.deepEqual(brief(found), [
    ['one', 'I will be late.\n', ''],
    ['two', 'light', 'lamp'],
    ['two', ' down the long road to the harbour', '.\nNobody followed'],
    ['three', '', ' The end.'],
  ])
  assert.equal(found.suggestions[0].author, 'Proofreader')
})

test('a deleted paragraph end joins two, and italics are a suggestion too', async () => {
  const sent = sample()
  const file = await send(sent)
  await edit(file, (xml) => {
    const at = xml.indexOf('Bran saw the light')
    const start = xml.lastIndexOf('<w:pPr>', at)
    xml = xml.slice(0, start) + xml.slice(start).replace('</w:pPr>', `<w:rPr><w:del ${BY}/></w:rPr></w:pPr>`)
    return swap(xml, 'Anna went home alone and slept.', run('Anna went '), run('home', '<w:i/>'), run(' alone and slept.'))
  })
  const found = await look_(sent, file)
  assert.deepEqual(brief(found), [
    ['two', '\n', ''],
    ['three', 'home', null],
  ])
  assert.deepEqual([found.suggestions[1].was, found.suggestions[1].look], ['', 'i'])
})

test('chapters are recognised when they are moved, renamed, left out or have lost their heading', async () => {
  const sent = sample()
  const chapters = (xml) => {
    const start = xml.indexOf('<w:p>', xml.indexOf('<w:body>')),
      end = xml.lastIndexOf('<w:sectPr')
    const parts = xml.slice(start, end).split(/(?=<w:p><w:pPr><w:pStyle w:val="Heading1"\/>)/)
    assert.equal(parts.length, 3)
    return { parts, make: (list) => xml.slice(0, start) + list.join('') + xml.slice(end) }
  }
  const after = async (change) => {
    const file = await send(sent)
    await edit(file, (xml) => {
      const { parts, make } = chapters(xml.replace('the light go', 'the lamp go'))
      return make(change(parts))
    })
    return look_(sent, file)
  }
  const lamp = [['two', 'light', 'lamp']]
  const moved = await after(([a, b, c]) => [c, a, b])
  assert.deepEqual([brief(moved), moved.missing, moved.notes], [lamp, [], []])
  const out = await after(([, b]) => [b])
  assert.deepEqual([brief(out), out.missing], [lamp, ['one', 'three']])
  const renamed = await after(([a, b, c]) => [a, b.replace('>Bran<', '>Brandon<'), c])
  assert.deepEqual([brief(renamed), renamed.missing, renamed.notes.length], [lamp, [], 1])
  const bare = await after(([a, b, c]) => [a, b, c.replace(/^<w:p>.*?<\/w:p>/, '')])
  assert.deepEqual([brief(bare), bare.missing], [lamp, []])
})

test('everything a chapter may hold can be changed, and the rest of it stays', async () => {
  const sent = sample()
  const json = sent.chapters[0].content
  const base = textOf(json)
  const S = P.flatten(node(json))
  const changes = [
    [base.replace('\nA letter', ''), 'the heading goes'],
    [base.replace('* * *\n', ''), 'the scene break goes'],
    [base.replace('\nI will be late.', ''), 'a line of the quote goes'],
    [base.replace('\nbread\nsalt', ''), 'the list goes'],
    [base.replace('bread\n', 'bread\nbutter\n'), 'one more in the list'],
    [base.replace('bread', 'white bread'), ''],
    [base.replace('boat.\u2028It', 'boat. It'), 'the line break goes'],
    [base.replace('late.  Two', 'late.\nTwo'), 'a split'],
    [base.replace('Dear Anna,\nI', 'Dear Anna, I'), 'a join in the quote'],
    [base + '\nMore.', 'more at the end'],
    ['Nothing left.', 'all of it'],
  ]
  for (const [text, name] of changes) {
    const F = P.lay(text.split('\n').map((t) => ({ id: null, text: t, runs: [{ text: t, marks: '' }], pos: 0, kind: 'text' })))
    const suggestions = P.differences(base, text, true).map((c, i) => ({
      id: String(i),
      from: c.from,
      to: c.to,
      runs: P.runsBetween(F, c.at, c.until),
      decided: null,
    }))
    assert.ok(suggestions.length, name)
    const tr = new P.Transform(node(json))
    assert.deepEqual(P.acceptAll(tr, P.locate(S, S, suggestions)), [], name)
    assert.equal(P.flatten(tr.doc).text, text, name)
  }
})

test('you can write on in the meantime', () => {
  const sent = lines('The sea was grey.', 'Anna waited for the boat.', 'It never came.', 'She went home.')
  const back = lines('The sea was gray.', 'Anna waited for a boat.', 'It never came.', 'Nobody spoke.', 'She walked home.')
  const S = P.flatten(node(sent)),
    F = P.flatten(node(back))
  const suggestions = P.differences(S.text, F.text, true).map((c, i) => ({
    id: String(i),
    from: c.from,
    to: c.to,
    runs: P.runsBetween(F, c.at, c.until),
    decided: null,
  }))
  const states = (now) => P.locate(S, P.flatten(node(now)), suggestions).map((x) => x.state)
  assert.deepEqual(states(sent), ['open', 'open', 'open', 'open'])
  assert.deepEqual(
    states(lines('New start.', 'The big sea was grey.', 'Anna waited there for the boat.', 'It never came!', 'She went home.')),
    ['open', 'open', 'open', 'open'],
  )
  // Corrected by yourself, rewritten, and thrown out
  assert.deepEqual(states(lines('The sea was gray.', 'Anna slept.', 'It never came.')), ['done', 'lost', 'lost', 'lost'])
  const now = lines('New start.', 'The big sea was grey.', 'Anna waited there for the boat.', 'It never came!', 'She went home.')
  const tr = new P.Transform(node(now))
  assert.deepEqual(P.acceptAll(tr, P.locate(S, P.flatten(tr.doc), suggestions)), [])
  assert.equal(
    P.flatten(tr.doc).text,
    'New start.\nThe big sea was gray.\nAnna waited there for a boat.\nIt never came!\nNobody spoke.\nShe walked home.',
  )
})

test('a file that Google Docs has rewritten is recognised by its words', async () => {
  const [sent, other] = [
    sample(),
    {
      ...sample(),
      chapters: [
        { id: 'x', heading: 'Anna', content: lines('Quite another story altogether.', 'It is not about boats at all.') },
      ],
    },
  ]
  const plain = await send(sent)
  await likeGoogle(plain)
  const same = await readProof(plain)
  assert.equal(same.proof, null)
  assert.deepEqual(await look_(sent, plain), { suggestions: [], comments: [], missing: [], notes: [] })
  const file = await send(sent)
  await edit(file, (xml) =>
    swap(xml, 'Bran saw the light go out.', run('Bran saw the '), gone('light'), added('lamp'), run(' go out.')),
  )
  await likeGoogle(file)
  const back = P.readReturned(await readProof(file), parse)
  assert.ok(P.likeness(sent, back, P.schema) > 0.8)
  assert.equal(P.likeness(other, back, P.schema), 0)
  const found = await look_(sent, file)
  assert.deepEqual([brief(found), found.suggestions[0].author], [[['two', 'light', 'lamp']], 'Maria Lind'])
})

test('fast enough to look again at every letter you type', () => {
  const chapter = lines(
    ...Array.from({ length: 150 }, (_x, i) => Array.from({ length: 40 }, (_y, k) => `w${(i * 7 + k * k * 13) % 997}`).join(' ')),
  )
  const S = P.flatten(node(chapter))
  const changed = S.text.replace(/w12\b/g, 'other').replace(/w50 /g, '')
  const F = P.lay(changed.split('\n').map((t) => ({ id: null, text: t, runs: [{ text: t, marks: '' }], pos: 0, kind: 'text' })))
  const suggestions = P.differences(S.text, F.text, true).map((c, i) => ({
    id: String(i),
    from: c.from,
    to: c.to,
    runs: P.runsBetween(F, c.at, c.until),
    decided: i % 2 ? 'accepted' : null,
  }))
  assert.ok(suggestions.length > 5)
  const now = node(lines('Mine.', ...S.text.split('\n')))
  const start = performance.now()
  for (let i = 0; i < 10; i++) P.locate(S, P.flatten(now), suggestions)
  const each = (performance.now() - start) / 10
  assert.ok(each < 60, `${each} ms, with ${suggestions.length} suggestions`)
  console.log(`# ${each.toFixed(1)} ms with ${suggestions.length} suggestions in 6,000 words`)
})

test('replacing a word everywhere leaves suggestions about other words where they belong', () => {
  const S = P.flatten(node(lines('Anna saw the light, and Anna ran.', 'Bran saw Anna go out.')))
  const F = P.flatten(node(lines('Anna saw the lamp, and Anna ran.', 'Bran saw Eva go out.')))
  const suggestions = P.differences(S.text, F.text, true).map((c, i) => ({
    id: String(i),
    from: c.from,
    to: c.to,
    runs: P.runsBetween(F, c.at, c.until),
    decided: null,
  }))
  const states = (...now) => P.locate(S, P.flatten(node(lines(...now))), suggestions).map((p) => p.state)
  assert.deepEqual(states('Anna saw the light, and Anna ran.', 'Bran saw Anna go out.'), ['open', 'open'])
  // "Bran" to "Bo", next to both
  assert.deepEqual(states('Anna saw the light, and Anna ran.', 'Bo saw Anna go out.'), ['open', 'open'])
  // "Anna" to "Maja": the first still fits, the second is about a word that is gone
  assert.deepEqual(states('Maja saw the light, and Maja ran.', 'Bran saw Maja go out.'), ['open', 'lost'])
})
