// Writing the book as Word, EPUB or (as HTML, which Electron prints) PDF.
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { pathToFileURL } = require('node:url')
const JSZip = require('jszip')
const D = require('docx')
const { escape, toHtml } = require('./backup')

/** Gather what to export. `what` is {kind:'book', orderId}, {kind:'character', id, orderId} or {kind:'chapters', ids, orderId}. */
function collect(store, { what, title, author, comments: withComments = false }) {
  const { chapters, characters, orders, comments } = store.overview()
  const byId = new Map(chapters.map((c) => [c.id, c]))
  const placed = orders.find((o) => o.id === what.orderId).chapterIds
  const list =
    what.kind === 'book'
      ? placed
      : [...placed, ...chapters.map((c) => c.id).filter((id) => !placed.includes(id))].filter((id) =>
          what.kind === 'chapters' ? what.ids.includes(id) : byId.get(id).characterId === what.id,
        )
  return {
    title,
    author,
    format: store.format(),
    comments: new Map(withComments ? comments.filter((c) => !c.resolvedAt).map((c) => [c.id, c]) : []),
    chapters: list.map((id, i) => {
      const c = byId.get(id)
      const who = characters.find((x) => x.id === c.characterId)?.name ?? ''
      // The title of a character's chapter is a note to the writer, and stays out of the book.
      return { id, heading: who || c.title || `Chapter ${i + 1}`, content: store.content(id) }
    }),
  }
}

// -- Word --------------------------------------------------------------------
const PROOF = 'BraidProof' // read again in importing.js
const PAGES = { A4: { width: 11906, height: 16838 }, Letter: { width: 12240, height: 15840 }, A5: { width: 8391, height: 11906 } }

/** `proof` is the id of a copy kept for proofreading: then Word starts with Track Changes on, and the file can be recognised. */
async function toDocx(book, { page = 'A4', proof } = {}) {
  // Word wants to know where each comment starts and ends, so find its first and last piece of text.
  const pieces = []
  const gather = (n) => {
    if (n.type === 'text') pieces.push(n)
    ;(n.content || []).forEach(gather)
  }
  book.chapters.forEach((c) => gather(c.content))
  const begins = new Map(),
    ends = new Map(),
    numbers = new Map()
  for (const n of pieces)
    for (const id of new Set(
      (n.marks || []).filter((m) => m.type === 'comment' && book.comments.has(m.attrs.id)).map((m) => m.attrs.id),
    )) {
      if (!numbers.has(id)) {
        numbers.set(id, numbers.size)
        begins.set(n, [...(begins.get(n) ?? []), id])
      }
      for (const [other, list] of ends)
        ends.set(
          other,
          list.filter((x) => x !== id),
        )
      ends.set(n, [...(ends.get(n) ?? []), id])
    }
  const runs = (node) =>
    (node.content || []).flatMap((n) => [
      ...(begins.get(n) ?? []).map((id) => new D.CommentRangeStart(numbers.get(id))),
      run(n),
      ...(ends.get(n) ?? []).flatMap((id) => [
        new D.CommentRangeEnd(numbers.get(id)),
        new D.TextRun({ children: [new D.CommentReference(numbers.get(id))] }),
      ]),
    ])
  const run = (n) => {
    if (n.type === 'hardBreak') return new D.TextRun({ break: 1 })
    const on = (type) => (n.marks || []).some((m) => m.type === type) || undefined
    return new D.TextRun({
      text: n.text,
      bold: on('bold'),
      italics: on('italic'),
      underline: on('underline') ? {} : undefined,
      strike: on('strike'),
    })
  }
  const levels = [D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_3]
  const align = (n) =>
    ({ center: D.AlignmentType.CENTER, right: D.AlignmentType.RIGHT, justify: D.AlignmentType.JUSTIFIED })[n.attrs?.textAlign]
  let lists = 0 // every numbered list gets its own counter, or the second would go on from the first
  const starts = []
  const list = (node, level) => {
    const numbered = node.type === 'orderedList'
    const instance = ++lists
    const reference = numbered ? `numbers-${instance}` : 'bullets'
    if (numbered) starts.push({ reference, start: node.attrs?.start ?? 1 })
    return (node.content || []).flatMap((item) =>
      (item.content || []).flatMap((n, i) =>
        /List$/.test(n.type)
          ? list(n, level + 1)
          : n.type === 'paragraph'
            ? [
                new D.Paragraph({
                  style: 'ListParagraph',
                  alignment: align(n),
                  children: runs(n),
                  ...(i === 0
                    ? { numbering: { reference, level: Math.min(level, 4) } }
                    : { indent: { left: 720 * (level + 1) } }),
                }),
              ]
            : blocks([n]),
      ),
    )
  }
  const blocks = (nodes, quoted = false) =>
    nodes.flatMap((n, i) => {
      if (n.type === 'heading')
        return [new D.Paragraph({ heading: levels[n.attrs.level - 1], alignment: align(n), children: runs(n) })]
      if (n.type === 'blockquote') return blocks(n.content || [], true)
      if (/List$/.test(n.type)) return list(n, 0)
      if (n.type === 'horizontalRule')
        return [
          new D.Paragraph({
            style: 'FirstParagraph',
            alignment: D.AlignmentType.CENTER,
            spacing: { before: 240, after: 240 },
            children: [new D.TextRun('* * *')],
          }),
        ]
      const opening = i === 0 || nodes[i - 1].type !== 'paragraph' || ['center', 'right'].includes(n.attrs?.textAlign)
      return [
        new D.Paragraph({
          style: quoted ? 'Quote' : opening ? 'FirstParagraph' : 'BodyText',
          alignment: align(n),
          children: runs(n),
        }),
      ]
    })
  const children = [
    ...(book.title
      ? [
          new D.Paragraph({
            heading: D.HeadingLevel.TITLE,
            spacing: { before: 3600 },
            alignment: D.AlignmentType.CENTER,
            children: [new D.TextRun(book.title)],
          }),
        ]
      : []),
    ...(book.author ? [new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.TextRun(book.author)] })] : []),
    ...book.chapters.flatMap((c, i) => [
      new D.Paragraph({
        heading: D.HeadingLevel.HEADING_1,
        pageBreakBefore: i > 0 || !!(book.title || book.author),
        children: [new D.TextRun(c.heading)],
      }),
      ...blocks(c.content.content || []),
    ]),
  ]
  const { font, size, spacing } = book.format
  const body = { spacing: { line: Math.round(240 * spacing), after: 160 } }
  const pt = (scale) => Math.round(size * scale) * 2 // Word counts in half points
  const levelsOf = (format, text) =>
    [0, 1, 2, 3, 4].map((level) => ({
      level,
      format,
      text: text(level),
      alignment: D.AlignmentType.LEFT,
      style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
    }))
  const doc = new D.Document({
    title: book.title || undefined,
    creator: book.author || 'Braid',
    ...(proof && { features: { trackRevisions: true }, customProperties: [{ name: PROOF, value: proof }] }),
    styles: {
      default: {
        document: { run: { font, size: size * 2 } },
        title: { run: { font, size: pt(2.2), color: '000000' } },
        heading1: {
          run: { font, size: pt(1.5), bold: true, color: '000000' },
          paragraph: { spacing: { before: 0, after: 360 } },
        },
        heading2: {
          run: { font, size: pt(1.25), bold: true, color: '000000' },
          paragraph: { spacing: { before: 360, after: 180 } },
        },
        heading3: {
          run: { font, size: pt(1.08), bold: true, color: '000000' },
          paragraph: { spacing: { before: 240, after: 120 } },
        },
      },
      paragraphStyles: [
        { id: 'BodyText', name: 'Body Text', basedOn: 'Normal', quickFormat: true, paragraph: body },
        {
          id: 'FirstParagraph',
          name: 'First Paragraph',
          basedOn: 'Normal',
          next: 'BodyText',
          quickFormat: true,
          paragraph: body,
        },
        {
          id: 'Quote',
          name: 'Quote',
          basedOn: 'Normal',
          quickFormat: true,
          paragraph: { ...body, indent: { left: 567, right: 567 } },
        },
        {
          id: 'Subtitle',
          name: 'Subtitle',
          basedOn: 'Normal',
          next: 'FirstParagraph',
          quickFormat: true,
          run: { italics: true, size: pt(1.1) },
          paragraph: { spacing: { after: 360 } },
        },
        { id: 'ListParagraph', name: 'List Paragraph', basedOn: 'Normal', quickFormat: true, paragraph: body },
      ],
    },
    comments: numbers.size
      ? {
          children: [...numbers].map(([id, n]) => {
            const c = book.comments.get(id)
            const author = c.author || book.author || 'Author'
            return {
              id: n,
              author,
              initials: author
                .split(/\s+/)
                .map((w) => w[0])
                .join('')
                .slice(0, 3),
              date: new Date(c.createdAt),
              children: c.body.split('\n').map((line) => new D.Paragraph(line)),
            }
          }),
        }
      : undefined,
    numbering: {
      config: [
        { reference: 'bullets', levels: levelsOf(D.LevelFormat.BULLET, () => '•') },
        ...starts.map(({ reference, start }) => ({
          reference,
          levels: levelsOf(D.LevelFormat.DECIMAL, (level) => `%${level + 1}.`).map((l) => (l.level ? l : { ...l, start })),
        })),
      ],
    },
    sections: [
      {
        properties: {
          page: { size: PAGES[page], margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } },
          titlePage: true,
        },
        footers: {
          default: new D.Footer({
            children: [
              new D.Paragraph({
                alignment: D.AlignmentType.CENTER,
                children: [new D.TextRun({ children: [D.PageNumber.CURRENT] })],
              }),
            ],
          }),
          first: new D.Footer({ children: [new D.Paragraph('')] }),
        },
        children: children.length ? children : [new D.Paragraph('')],
      },
    ],
  })
  return D.Packer.toBuffer(doc)
}

// -- shared HTML -------------------------------------------------------------
const BOOK_CSS = `
h1 { font-size: 1.5em; line-height: 1.25; margin: 0 0 1.2em; }
h2, h3, h4 { font-size: 1.15em; margin: 1.6em 0 .5em; }
p { margin: 0 0 .67em; }
li p { margin: 0; }
.break { text-align: center; margin: 1.2em 0; }
blockquote { margin: 1em 1.5em; }
.titlepage { text-align: center; padding-top: 30%; }
.titlepage h1 { font-size: 2.2em; margin: 0 0 .5em; }`
const body = (c) => toHtml(c.content)
const chapterHtml = (c) => `<h1>${escape(c.heading)}</h1>\n${body(c)}`
const titlePage = (book) =>
  book.title || book.author
    ? `<section class="titlepage"><h1>${escape(book.title || '')}</h1><p>${escape(book.author || '')}</p></section>`
    : ''

// -- PDF (this page is printed by Electron) ----------------------------------
function toPrintHtml(book, fontDir) {
  const { font, size, spacing } = book.format
  const fonts = require('node:fs')
    .readdirSync(fontDir)
    .filter((f) => /^literata-latin(-ext)?-wght-.*\.woff2$/.test(f))
    .map(
      (f) =>
        `@font-face { font-family: Literata; font-weight: 200 900; font-style: ${f.includes('italic') ? 'italic' : 'normal'}; ${f.includes('latin-ext') ? 'unicode-range: U+100-2BA, U+1E00-1EFF;' : 'unicode-range: U+20-FF, U+131, U+152-153, U+2000-206F, U+20AC, U+2122;'} src: url("${pathToFileURL(path.join(fontDir, f))}"); }`,
    )
    .join('\n')
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src file:"><title>${escape(book.title || 'Book')}</title><style>${fonts}
body { font: ${size}pt/${spacing * 1.15} "${font}", ${/Calibri|Arial/.test(font) ? 'sans-serif' : /Courier/.test(font) ? 'monospace' : 'Georgia, serif'}; margin: 0; overflow-wrap: break-word; } p { orphans: 2; widows: 2; } h1, h2, h3, h4 { break-after: avoid; }
${BOOK_CSS}
section + section { break-before: page; }</style></head><body>${titlePage(book)}${book.chapters.map((c) => `<section>${chapterHtml(c)}</section>`).join('')}</body></html>`
}

// -- EPUB --------------------------------------------------------------------
async function toEpub(book, { language = 'en', now = new Date() } = {}) {
  const zip = new JSZip()
  const title = book.title || 'Untitled'
  const lang = escape(language)
  const xhtml = (name, inner) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}"><head><meta charset="utf-8"/><title>${escape(name)}</title><link rel="stylesheet" href="book.css"/></head><body>${inner}</body></html>`
  const front = titlePage(book)
  const pages = [
    ...(front ? [{ id: 'titlepage', html: xhtml(title, front) }] : []),
    ...book.chapters.map((c, i) => ({
      id: `chapter-${i + 1}`,
      label: c.heading,
      html: xhtml(c.heading, `<section>${chapterHtml(c)}</section>`),
    })),
  ]
  // The format demands that this file comes first and is not compressed.
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  )
  zip.file('book/book.css', `body { font-family: serif; line-height: 1.5; }${BOOK_CSS}`)
  zip.file(
    'book/nav.xhtml',
    xhtml(
      'Contents',
      `<nav epub:type="toc"><h1>Contents</h1><ol>${pages
        .filter((p) => p.label)
        .map((p) => `<li><a href="${p.id}.xhtml">${escape(p.label)}</a></li>`)
        .join('')}</ol></nav>`,
    ),
  )
  for (const p of pages) zip.file(`book/${p.id}.xhtml`, p.html)
  zip.file(
    'book/book.opf',
    `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:uuid:${randomUUID()}</dc:identifier><dc:title>${escape(title)}</dc:title><dc:language>${lang}</dc:language>${book.author ? `<dc:creator>${escape(book.author)}</dc:creator>` : ''}
<meta property="dcterms:modified">${now.toISOString().slice(0, 19)}Z</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="book.css" media-type="text/css"/>${pages.map((p) => `<item id="${p.id}" href="${p.id}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest>
<spine>${pages.map((p) => `<itemref idref="${p.id}"/>`).join('')}</spine></package>`,
  )
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

module.exports = { collect, toDocx, toEpub, toPrintHtml }
