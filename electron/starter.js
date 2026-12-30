// Runs in a process of its own (see launching.js): starts one file and reports what became of it.
const path = require('node:path')
const { spawn } = require('node:child_process')

function begin({ file, args, alive, wait, attempt }, answer) {
  const hold = process.env.BRAID_UPDATES && Number(process.env.BRAID_HOLD) // for the test: held, and then refused, the first time
  if (hold && attempt === 1) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, hold)
    return answer({ code: 'EACCES', message: 'held and refused, for the test' })
  }
  try {
    const child = spawn(file, args, { detached: true, stdio: 'ignore', cwd: path.dirname(file) })
    child.once('error', (error) => answer({ code: error.code, message: error.message }))
    child.once('spawn', () => {
      if (wait) return
      answer({ spawned: true })
      setTimeout(() => {
        child.unref()
        answer({ ok: true })
      }, alive)
    })
    child.once('exit', (exit) =>
      answer(wait && exit === 0 ? { ok: true } : { code: 'EXIT', message: `It stopped right away (${exit}).` }),
    )
  } catch (error) {
    answer({ code: error.code, message: error.message })
  }
}
process.parentPort?.once('message', ({ data }) => begin(data, (message) => process.parentPort.postMessage(message)))
module.exports = { begin }
