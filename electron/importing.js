// Reading other programs' files. This half only gets the contents out; the window
// turns them into chapters (src/importing.ts), because it knows the editor's rules.
const fs = require('node:fs/promises')
const path = require('node:path')
const JSZip = require('jszip')
const mammoth = require('mammoth')

const EXTENSIONS = ['docx', 'odt', 'txt', 'md']

/** Text files don't say how they are encoded. Try UTF-8 strictly, then the old Windows encoding. */
function decode(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/**
 * mammoth drops the information about WHICH words a Word comment is about. So before it
 * runs, write that into the text itself, using characters no real text contains:
 * \uE000 7 \uE001 = comment 7 starts here, \uE002 7 \uE001 = it ends here.
 */
async function markComments(bytes) {
  const zip = await JSZip.loadAsync(bytes)
  const comments = zip.file('word/comments.xml')
  if (!comments) return { buffer: bytes, comments: '' }
  const xml = await zip.file('word/document.xml').async('string')
  zip.file(
    'word/document.xml',
    xml.replace(
      /<w:commentRange(Start|End)\b([^<>]*)>(?:\s*<\/w:commentRange\1>)?/g, // [^<>] keeps this fast on any file
      (all, side, inside) => {
        const id = /\bw:id="(\d+)"/.exec(inside)?.[1]
        return id === undefined ? all : `<w:r><w:t>${side === 'Start' ? '\uE000' : '\uE002'}${id}\uE001</w:t></w:r>`
      },
    ),
  )
  return { buffer: await zip.generateAsync({ type: 'nodebuffer' }), comments: await comments.async('string') }
}

const plainXml = (xml) =>
  xml
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(x?)([0-9a-f]+);/gi, (_all, hex, n) => String.fromCodePoint(parseInt(n, hex ? 16 : 10)))
    .replace(/&amp;/g, '&')
/** All words of a Word file, read in the simplest way there is. The import compares its chapters with this. */
async function plainWord(bytes) {
  const zip = await JSZip.loadAsync(bytes)
  const xml = (await zip.file('word/document.xml')?.async('string')) ?? ''
  return plainXml(
    xml
      .replace(/<mc:Choice\b.*?<\/mc:Choice>/gs, '')
      .replace(/<\/w:p>|<w:(?:br|tab|cr)\b[^>]*>/g, '\n')
      .replace(/<w:(delText|instrText)\b[^>]*>.*?<\/w:\1>/gs, '')
      .replace(/<(?!\/?w:t[ >])[^>]*>/g, ''),
  ) // what is left between tags is text
}
const plainOdt = (xml) =>
  plainXml(
    (/<office:text\b.*<\/office:text>/s.exec(xml)?.[0] ?? '')
      .replace(
        /<(text:tracked-changes|office:annotation|text:note-citation|svg:title|svg:desc|text:sequence-decls)\b[^>]*>.*?<\/\1>/gs,
        '',
      )
      .replace(/<\/text:[ph]>|<text:(?:s|tab|line-break)\b[^>]*>/g, ' '),
  )

async function readForImport(file) {
  const ext = path.extname(file).slice(1).toLowerCase()
  const name = path.basename(file, path.extname(file))
  try {
    const bytes = await fs.readFile(file)
    if (ext === 'docx') {
      const { buffer, comments } = await markComments(bytes)
      const { value } = await mammoth.convertToHtml(
        { buffer },
        {
          ignoreEmptyParagraphs: false,
          // Word keeps alignment outside the styles mammoth looks at, so lend it a style name.
          transformDocument: mammoth.transforms.paragraph((p) =>
            ['center', 'right', 'both'].includes(p.alignment) && !/heading|title/i.test(p.styleName ?? '') && !p.numbering
              ? { ...p, styleId: null, styleName: `Braid ${p.alignment}` }
              : p,
          ),
          styleMap: [
            "br[type='page'] => br.page",
            "p[style-name='Braid center'] => p.center:fresh",
            "p[style-name='Braid right'] => p.right:fresh",
            "p[style-name='Braid both'] => p.justify:fresh",
            'u => u',
            "p[style-name='Title'] => h1:fresh",
          ],
          convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
        },
      )
      const notes = /<li id="(foot|end)note-/.test(value)
      const xml = (await (await JSZip.loadAsync(bytes)).file('word/document.xml')?.async('string')) ?? ''
      const tracked = /<w:(?:ins|del|moveFrom|moveTo) /.test(xml)
      return { name, kind: 'html', html: value, notes, comments, tracked, plain: await plainWord(bytes) }
    }
    if (ext === 'odt') {
      const zip = await JSZip.loadAsync(bytes)
      const part = async (entry) => (zip.file(entry) ? zip.file(entry).async('string') : '')
      const content = await part('content.xml')
      return {
        name,
        kind: 'odt',
        content,
        styles: await part('styles.xml'),
        plain: plainOdt(content),
        notes: /<text:note[ >]/.test(content),
        left: (content.match(/<office:annotation[ >]/g) ?? []).length,
      }
    }
    if (ext === 'txt' || ext === 'md') return { name, kind: 'text', text: decode(bytes) }
    if (ext === 'doc') throw new Error('This is the old Word format. Open it in Word and save it as .docx first.')
    throw new Error('Braid can read .docx, .odt and .txt files.')
  } catch (error) {
    const locked = error.code === 'EBUSY' || error.code === 'EPERM' ? 'The file is locked. Close it in Word and try again.' : null
    const gone = error.code === 'ENOENT' ? 'This file is not there any more. It may have been moved or renamed.' : null
    const odd = /central directory|corrupted zip|end of data/i.test(error.message)
      ? 'This file could not be read. It may be damaged, or still on its way from the cloud.'
      : null
    return { name, kind: 'error', error: locked ?? gone ?? odd ?? error.message }
  }
}

/** The parts of a proofread Word file that src/proofWord.ts reads. */
async function readProof(file) {
  const name = path.basename(file)
  if (!/\.docx$/i.test(file))
    throw new Error('This has to be a Word file (.docx). In Google Docs, choose File, Download, Microsoft Word.')
  let bytes, zip
  try {
    bytes = await fs.readFile(file)
  } catch (error) {
    throw new Error(
      ['EBUSY', 'EPERM'].includes(error.code)
        ? 'The file is locked. Close it in Word and try again.'
        : 'This file could not be opened.',
    )
  }
  try {
    zip = await JSZip.loadAsync(bytes)
  } catch {
    throw new Error('This file could not be read. It may be damaged, or still on its way from the cloud.')
  }
  const part = async (entry) => (zip.file(entry) ? zip.file(entry).async('string') : '')
  const custom = await part('docProps/custom.xml')
  return {
    name,
    document: await part('word/document.xml'),
    comments: await part('word/comments.xml'),
    core: await part('docProps/core.xml'),
    proof: /name="BraidProof"[^>]*>\s*<vt:lpwstr>([\w-]{36})</.exec(custom)?.[1] ?? null,
  }
}

module.exports = { readForImport, readProof, decode, EXTENSIONS }
