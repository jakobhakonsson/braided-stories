// Backups and Word files are written here, in a process of its own (started by helping.js).
// Those folders may be synced, on a network, or being scanned, and then one file can take
// minutes to answer. In the main process that would freeze the whole window.
const { Store } = require('./store')
const { makeBackup } = require('./backup')
const { updateCopies } = require('./copies')

process.parentPort.once('message', async ({ data: { task, file, args } }) => {
  if (process.env.BRAID_DATA && process.env.BRAID_STUCK) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0) // for the test: a folder that never answers
  let answer
  try {
    const store = new Store(file) // a second connection to the same novel; it only reads
    try { answer = { result: task === 'backup' ? makeBackup(store, args.dir, args) : await updateCopies(store, args) } } finally { store.close() }
  } catch (error) { answer = { error: error.message } }
  process.parentPort.postMessage(answer)
})
