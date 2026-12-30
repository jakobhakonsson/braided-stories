// Starts the installer of an update, and only answers once it is really running.
//
// Windows or a virus scanner may refuse a file nobody has seen before, or hold it for a while
// first. Holding stops whoever starts the file, so that happens in a thread beside Braid.
const { Worker } = require('node:worker_threads')

const START = `
const { workerData: { file, args, alive, wait }, parentPort } = require('node:worker_threads')
const { spawn } = require('node:child_process')
try {
  const child = spawn(file, args, { detached: true, stdio: 'ignore', cwd: require('node:path').dirname(file) })
  child.once('error', (error) => parentPort.postMessage({ code: error.code, message: error.message }))
  child.once('spawn', () => {
    if (!wait) setTimeout(() => { child.unref(); parentPort.postMessage({ ok: true }) }, alive)
  })
  child.once('exit', (exit) => parentPort.postMessage(wait && exit === 0 ? { ok: true } : { code: 'EXIT', message: 'It stopped right away (' + exit + ').' }))
} catch (error) { parentPort.postMessage({ code: error.code, message: error.message }) }`

/** Answers { ok } when it still runs after `alive` ms (or, with `wait`, has ended well), else { code, message }. */
function launch(file, args, { alive = 1500, wait = false, patience = 5 * 60_000 } = {}) {
  return new Promise((resolve) => {
    const worker = new Worker(START, { eval: true, workerData: { file, args, alive, wait } })
    const end = (result) => { clearTimeout(timer); resolve(result) } // the worker is not stopped: it may be inside a start that is being held
    const timer = setTimeout(() => end({ code: 'HELD', message: 'Windows or a security program is still holding it.' }), patience)
    worker.once('message', end)
    worker.once('error', (error) => end({ code: error.code, message: error.message }))
    worker.unref()
  })
}
module.exports = { launch }
