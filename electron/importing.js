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

async function readForImport(file) {
  const ext = path.extname(file).slice(1).toLowerCase()
  const name = path.basename(file, path.extname(file))
  try {
    const bytes = await fs.readFile(file)
    if (ext === 'docx') {
      const { value } = await mammoth.convertToHtml({ buffer: bytes }, {
        ignoreEmptyParagraphs: false,
        // Word keeps alignment outside the styles mammoth looks at, so lend it a style name.
        transformDocument: mammoth.transforms.paragraph((p) => (['center', 'right', 'both'].includes(p.alignment) && !/heading|title/i.test(p.styleName ?? '') && !p.numbering ? { ...p, styleId: null, styleName: `Braid ${p.alignment}` } : p)),
        styleMap: ["br[type='page'] => hr.page", "p[style-name='Braid center'] => p.center:fresh", "p[style-name='Braid right'] => p.right:fresh", "p[style-name='Braid both'] => p.justify:fresh", 'u => u', "p[style-name='Title'] => h1:fresh"],
        convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
      })
      const notes = /<li id="(foot|end)note-/.test(value)
      return { name, kind: 'html', html: value, notes }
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
