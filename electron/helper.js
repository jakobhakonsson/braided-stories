// Backups and Word files are written here, in a process of its own (started by helping.js).
// Those folders may be synced, on a network, or being scanned, and then one file can take
// minutes to answer. In the main process that would freeze the whole window.
const { Worker } = require('node:worker_threads')
const { once } = require('node:events')
const { Store } = require('./store')
const { makeBackup } = require('./backup')
const { updateCopies } = require('./copies')
const { tryFolder, copyBackups } = require('./folders')

// If Braid ends while a folder does not answer, this process would stay behind, and then no
// installer could replace Braid. So a thread beside the work looks whether Braid is still there.
const WATCH = `const { workerData } = require('node:worker_threads')
setInterval(() => { try { process.kill(workerData, 0) } catch { process.kill(process.pid, 'SIGKILL') } }, 500)`

process.parentPort.once('message', async ({ data: { task, file, args, braid } }) => {
  await once(new Worker(WATCH, { eval: true, workerData: braid }), 'online')
  if (process.env.BRAID_DATA && process.env.BRAID_STUCK) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0) // for the test: a folder that never answers
  let answer
  try {
    if (task === 'move') {
      tryFolder(args.dir)
      answer = { result: copyBackups(args.from, args.to) }
    } else {
      const store = new Store(file) // a second connection to the same novel; it only reads
      try {
        answer = { result: task === 'backup' ? makeBackup(store, args.dir, args) : await updateCopies(store, args) }
      } finally {
        store.close()
      }
    }
  } catch (error) {
    answer = { error: error.message }
  }
  process.parentPort.postMessage(answer)
})
