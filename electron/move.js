// Puts a finished file in its place. Renaming is best, because it happens at once or not at
// all. But on some computers Windows refuses it, and then a copy is better than nothing.
const fs = require('node:fs')

function moveFile(from, to) {
  try { fs.renameSync(from, to) } catch (error) {
    if (['ENOENT', 'ENOSPC'].includes(error.code)) throw error
    fs.copyFileSync(from, to)
    fs.rmSync(from, { force: true })
  }
}
module.exports = { moveFile }
