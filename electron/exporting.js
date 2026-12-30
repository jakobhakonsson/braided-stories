// Writing the book as Word, EPUB or (as HTML, which Electron prints) PDF.
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { pathToFileURL } = require('node:url')
const JSZip = require('jszip')
const D = require('docx')
const { escape, toHtml } = require('./backup')

/** Gather what to export. `what` is {kind:'book', orderId} or {kind:'character', id, orderId}. */
function collect(store, { what, heading, title, author }) {
  const { chapters, characters, orders } = store.overview()
  const byId = new Map(chapters.map((c) => [c.id, c]))
  const placed = orders.find((o) => o.id === what.orderId).chapterIds
  const list = what.kind === 'book' ? placed : [...placed, ...chapters.map((c) => c.id).filter((id) => !placed.includes(id))].filter((id) => byId.get(id).characterId === what.id)
  return {
    title, author,
    chapters: list.map((id, i) => {
      const c = byId.get(id)
      const who = characters.find((x) => x.id === c.characterId)?.name ?? ''
      const [main, sub] = {
        title: [c.title || `Chapter ${i + 1}`, ''],
        number: [`Chapter ${i + 1}`, c.title],
        character: [who || c.title || `Chapter ${i + 1}`, ''],
        both: [who || c.title || `Chapter ${i + 1}`, who ? c.title : ''],
      }[heading]
      return { heading: main, sub, content: store.content(id) }
    }),
  }
}

// -- Word --------------------------------------------------------------------
const PAGES = { A4: { width: 11906, height: 16838 }, Letter: { width: 12240, height: 15840 }, A5: { width: 8391, height: 11906 } }

async function toDocx(book, { page = 'A4' } = {}) {
  const runs = (node) => (node.content || []).map((n) => {
    if (n.type === 'hardBreak') return new D.TextRun({ break: 1 })
    const on = (type) => (n.marks || []).some((m) => m.type === type) || undefined
    return new D.TextRun({ text: n.text, bold: on('bold'), italics: on('italic'), underline: on('underline') ? {} : undefined })
  })
  const levels = [D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_2, D.HeadingLevel.HEADING_3]
  const blocks = (nodes, quoted = false) => nodes.flatMap((n, i) => {
    if (n.type === 'heading') return [new D.Paragraph({ heading: levels[n.attrs.level - 1], children: runs(n) })]
    if (n.type === 'blockquote') return blocks(n.content || [], true)
    if (n.type === 'horizontalRule') return [new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.TextRun('* * *')] })]
    const opening = i === 0 || nodes[i - 1].type !== 'paragraph'
    return [new D.Paragraph({ style: quoted ? 'Quote' : opening ? 'FirstParagraph' : 'BodyText', children: runs(n) })]
  })
  const children = [
    ...(book.title ? [new D.Paragraph({ heading: D.HeadingLevel.TITLE, spacing: { before: 3600 }, alignment: D.AlignmentType.CENTER, children: [new D.TextRun(book.title)] })] : []),
    ...(book.author ? [new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.TextRun(book.author)] })] : []),
    ...book.chapters.flatMap((c, i) => [
      new D.Paragraph({ heading: D.HeadingLevel.HEADING_1, pageBreakBefore: i > 0 || !!(book.title || book.author), children: [new D.TextRun(c.heading)] }),
      ...(c.sub ? [new D.Paragraph({ style: 'Subtitle', children: [new D.TextRun(c.sub)] })] : []),
      ...blocks(c.content.content || []),
    ]),
  ]
  const font = 'Times New Roman'
  const body = { spacing: { line: 360 } }
  const doc = new D.Document({
    title: book.title || undefined, creator: book.author || 'Braid',
    styles: {
      default: {
        document: { run: { font, size: 24 } },
        title: { run: { font, size: 56, color: '000000' } },
        heading1: { run: { font, size: 36, bold: true, color: '000000' }, paragraph: { spacing: { before: 1200, after: 480 } } },
        heading2: { run: { font, size: 28, bold: true, color: '000000' }, paragraph: { spacing: { before: 360, after: 180 } } },
        heading3: { run: { font, size: 24, bold: true, color: '000000' }, paragraph: { spacing: { before: 240, after: 120 } } },
      },
      paragraphStyles: [
        { id: 'BodyText', name: 'Body Text', basedOn: 'Normal', quickFormat: true, paragraph: { ...body, indent: { firstLine: 425 } } },
        { id: 'FirstParagraph', name: 'First Paragraph', basedOn: 'Normal', next: 'BodyText', quickFormat: true, paragraph: body },
        { id: 'Quote', name: 'Quote', basedOn: 'Normal', quickFormat: true, paragraph: { ...body, indent: { left: 567, right: 567 } } },
        { id: 'Subtitle', name: 'Subtitle', basedOn: 'Normal', next: 'FirstParagraph', quickFormat: true, run: { italics: true, size: 26 }, paragraph: { spacing: { after: 480 } } },
      ],
    },
    sections: [{
      properties: { page: { size: PAGES[page], margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } }, titlePage: true },
      footers: { default: new D.Footer({ children: [new D.Paragraph({ alignment: D.AlignmentType.CENTER, children: [new D.TextRun({ children: [D.PageNumber.CURRENT] })] })] }), first: new D.Footer({ children: [new D.Paragraph('')] }) },
      children: children.length ? children : [new D.Paragraph('')],
    }],
  })
  return D.Packer.toBuffer(doc)
}

// -- shared HTML -------------------------------------------------------------
const BOOK_CSS = `
h1 { font-size: 1.7em; line-height: 1.25; margin: 3em 0 1.6em; }
h1 small { display: block; font-size: .6em; font-weight: normal; font-style: italic; margin-top: .5em; }
h2, h3, h4 { font-size: 1.15em; margin: 1.6em 0 .5em; }
p { margin: 0; text-indent: 1.5em; }
h1 + p, h2 + p, h3 + p, h4 + p, .first, .first + p, blockquote p { text-indent: 0; }
blockquote { margin: 1em 1.5em; }
.titlepage { text-align: center; padding-top: 30%; }
.titlepage h1 { font-size: 2.2em; margin: 0 0 .5em; }
.titlepage p { text-indent: 0; }`
const body = (c) => toHtml(c.content).replace(/<p style="text-align:center">/g, '<p class="first" style="text-align:center;margin:1.2em 0">')
const chapterHtml = (c) => `<h1>${escape(c.heading)}${c.sub ? `<small>${escape(c.sub)}</small>` : ''}</h1>\n${body(c)}`
const titlePage = (book) => (book.title || book.author ? `<section class="titlepage"><h1>${escape(book.title || '')}</h1><p>${escape(book.author || '')}</p></section>` : '')

// -- PDF (this page is printed by Electron) ----------------------------------
function toPrintHtml(book, fontDir) {
  const fonts = require('node:fs').readdirSync(fontDir).filter((f) => /^literata-latin(-ext)?-wght-.*\.woff2$/.test(f)).map((f) => `@font-face { font-family: Literata; font-weight: 200 900; font-style: ${f.includes('italic') ? 'italic' : 'normal'}; ${f.includes('latin-ext') ? 'unicode-range: U+100-2BA, U+1E00-1EFF;' : 'unicode-range: U+20-FF, U+131, U+152-153, U+2000-206F, U+20AC, U+2122;'} src: url("${pathToFileURL(path.join(fontDir, f))}"); }`).join('\n')
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escape(book.title || 'Book')}</title><style>${fonts}
body { font: 11pt/1.55 Literata, Georgia, serif; margin: 0; overflow-wrap: break-word; } p { orphans: 2; widows: 2; } h1, h2, h3, h4 { break-after: avoid; }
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
    ...book.chapters.map((c, i) => ({ id: `chapter-${i + 1}`, label: [c.heading, c.sub].filter(Boolean).join(': '), html: xhtml(c.heading, `<section>${chapterHtml(c)}</section>`) })),
  ]
  // The format demands that this file comes first and is not compressed.
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`)
  zip.file('book/book.css', `body { font-family: serif; line-height: 1.5; }${BOOK_CSS}`)
  zip.file('book/nav.xhtml', xhtml('Contents', `<nav epub:type="toc"><h1>Contents</h1><ol>${pages.filter((p) => p.label).map((p) => `<li><a href="${p.id}.xhtml">${escape(p.label)}</a></li>`).join('')}</ol></nav>`))
  for (const p of pages) zip.file(`book/${p.id}.xhtml`, p.html)
  zip.file('book/book.opf', `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:uuid:${randomUUID()}</dc:identifier><dc:title>${escape(title)}</dc:title><dc:language>${lang}</dc:language>${book.author ? `<dc:creator>${escape(book.author)}</dc:creator>` : ''}
<meta property="dcterms:modified">${now.toISOString().slice(0, 19)}Z</meta></metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="book.css" media-type="text/css"/>${pages.map((p) => `<item id="${p.id}" href="${p.id}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest>
<spine>${pages.map((p) => `<itemref idref="${p.id}"/>`).join('')}</spine></package>`)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

module.exports = { collect, toDocx, toEpub, toPrintHtml }
