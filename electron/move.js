// Puts a finished file in its place. Renaming is best, because it happens at once or not at
// all. But on some computers Windows refuses it, and then a copy is better than nothing.
const fs = require('node:fs')
const path = require('node:path')

function moveFile(from, to) {
  try {
    fs.renameSync(from, to)
  } catch (error) {
    if (['ENOENT', 'ENOSPC'].includes(error.code)) throw error
    fs.copyFileSync(from, to)
    if (!fs.readFileSync(from).equals(fs.readFileSync(to))) {
      fs.rmSync(to, { force: true })
      throw new Error(`The copy of ${path.basename(to)} was not complete.`)
    }
    try {
      fs.rmSync(from, { force: true })
    } catch {
      /* the copy is what counts; the first file stays behind */
    }
  }
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
/** For the novel itself: virus scanners hold a new file for a moment, so this waits and tries again before it gives up. */
function moveSurely(from, to, patience = 4000) {
  const until = Date.now() + patience
  for (let pause = 50; ; pause *= 2) {
    try {
      return fs.renameSync(from, to)
    } catch (error) {
      if (error.code === 'ENOENT') throw error
      if (Date.now() + pause > until) return moveFile(from, to)
    }
    sleep(pause)
  }
}
module.exports = { moveFile, moveSurely }
