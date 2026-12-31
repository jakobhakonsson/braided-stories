// Import and Export as you see them: choosing the files, and writing the result. How a Word file
// is read and written is in importing.js and exporting.js.
const { app, dialog, session, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { readForImport, readProof, EXTENSIONS } = require('./importing')
const { collect, toDocx, toEpub, toPrintHtml } = require('./exporting')

/** Lets you choose files and answers with their contents, or null. The window shows them in the import dialog. */
async function chooseImports(win) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Import',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Documents', extensions: EXTENSIONS },
      { name: 'All files', extensions: ['*'] },
    ],
  })
  return canceled ? null : Promise.all(filePaths.map(readForImport))
}

async function chooseProof(win) {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: 'Open file with suggestions',
    properties: ['openFile'],
    filters: [{ name: 'Word document', extensions: ['docx'] }],
  })
  return canceled ? null : readProof(filePaths[0])
}

/** Electron can print any page to PDF, so the book is laid out as a web page in a window you never see. */
async function printToPdf(html, page) {
  const file = path.join(app.getPath('temp'), `braid-${process.pid}-${Date.now()}.html`)
  const printer = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true } })
  try {
    fs.writeFileSync(file, html)
    await printer.loadFile(file)
    return await printer.webContents.printToPDF({
      pageSize: page,
      generateTaggedPDF: true,
      generateDocumentOutline: true,
      margins: page === 'A5' ? { top: 0.75, bottom: 0.75, left: 0.7, right: 0.7 } : { top: 1, bottom: 1, left: 1, right: 1 },
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="width:100%;text-align:center;font:9px Georgia,serif;color:#555"><span class="pageNumber"></span></div>',
    })
  } finally {
    printer.destroy()
    fs.rmSync(file, { force: true })
  }
}

/**
 * Asks where the export should go and writes it. `lastDir` is where the one before went. Answers with the new file, or null.
 * For proofreading the text is kept as it is now, to compare with the file that comes back.
 */
async function exportBook(win, store, options, lastDir) {
  const { format, page } = options
  const proofread = !!options.proofread && format === 'docx'
  const book = collect(store, proofread ? { ...options, author: '', title: '' } : options)
  const who = options.what.kind === 'character' ? store.overview().characters.find((c) => c.id === options.what.id).name : null
  const name =
    ([options.title || (who ? null : 'My book'), who, proofread && 'for suggestions'].filter(Boolean).join(' - ') || 'Book')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
      .trim() || 'Book'
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: 'Export',
    defaultPath: path.join(lastDir ?? app.getPath('documents'), `${name}.${format}`),
    filters: [{ name: { docx: 'Word document', pdf: 'PDF', epub: 'E-book' }[format], extensions: [format] }],
  })
  if (canceled) return null
  const proof = proofread ? store.keepProof(path.basename(filePath), book.chapters) : undefined
  const data =
    format === 'docx'
      ? await toDocx(book, { page, proof })
      : format === 'epub'
        ? await toEpub(book, { language: session.defaultSession.getSpellCheckerLanguages()[0] ?? app.getLocale() })
        : await printToPdf(toPrintHtml(book, path.join(__dirname, '..', 'dist', 'assets')), page)
  try {
    await fs.promises.writeFile(filePath, data)
  } catch (error) {
    if (proof) store.dropProof(proof)
    throw new Error(
      ['EBUSY', 'EPERM'].includes(error.code) ? 'That file is open in another program. Close it and try again.' : error.message,
    )
  }
  return filePath
}

module.exports = { chooseImports, chooseProof, exportBook }
