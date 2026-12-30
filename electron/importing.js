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
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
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
  zip.file('word/document.xml', xml.replace(/<w:commentRange(Start|End)\b[^>]*?w:id="(\d+)"[^>]*?(?:\/>|>\s*<\/w:commentRange\1>)/g,
    (_all, side, id) => `<w:r><w:t>${side === 'Start' ? '\uE000' : '\uE002'}${id}\uE001</w:t></w:r>`))
  return { buffer: await zip.generateAsync({ type: 'nodebuffer' }), comments: await comments.async('string') }
}

async function readForImport(file) {
  const ext = path.extname(file).slice(1).toLowerCase()
  const name = path.basename(file, path.extname(file))
  try {
    const bytes = await fs.readFile(file)
    if (ext === 'docx') {
      const { buffer, comments } = await markComments(bytes)
      const { value } = await mammoth.convertToHtml({ buffer }, {
        ignoreEmptyParagraphs: false,
        // Word keeps alignment outside the styles mammoth looks at, so lend it a style name.
        transformDocument: mammoth.transforms.paragraph((p) => (['center', 'right', 'both'].includes(p.alignment) && !/heading|title/i.test(p.styleName ?? '') && !p.numbering ? { ...p, styleId: null, styleName: `Braid ${p.alignment}` } : p)),
        styleMap: ["br[type='page'] => hr.page", "p[style-name='Braid center'] => p.center:fresh", "p[style-name='Braid right'] => p.right:fresh", "p[style-name='Braid both'] => p.justify:fresh", 'u => u', "p[style-name='Title'] => h1:fresh"],
        convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
      })
      const notes = /<li id="(foot|end)note-/.test(value)
      return { name, kind: 'html', html: value, notes, comments }
    }
    if (ext === 'odt') {
      const zip = await JSZip.loadAsync(bytes)
      const part = async (entry) => (zip.file(entry) ? zip.file(entry).async('string') : '')
      return { name, kind: 'odt', content: await part('content.xml'), styles: await part('styles.xml') }
    }
    if (ext === 'txt' || ext === 'md') return { name, kind: 'text', text: decode(bytes) }
    if (ext === 'doc') throw new Error('This is the old Word format. Open it in Word and save it as .docx first.')
    throw new Error('Braid can read .docx, .odt and .txt files.')
  } catch (error) {
    const locked = error.code === 'EBUSY' || error.code === 'EPERM' ? 'The file is locked. Close it in Word and try again.' : null
    return { name, kind: 'error', error: locked ?? error.message }
  }
}

module.exports = { readForImport, decode, EXTENSIONS }
