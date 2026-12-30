// Hands slow file work to helper.js. One job at a time; a job that takes too long is stopped.
// Stopping is safe: every file is written beside the old one and only then takes its place.
const path = require('node:path')
const { utilityProcess } = require('electron')

let last = Promise.resolve()
let running = null

function start(task, file, args, patience) {
  return new Promise((resolve, reject) => {
    const child = utilityProcess.fork(path.join(__dirname, 'helper.js'), [], { serviceName: 'Braid files' })
    const end = (settle, value) => {
      clearTimeout(timer)
      if (running === stop) running = null
      settle(value)
    }
    const stop = () => {
      child.kill()
      end(reject, new Error('The folder does not answer.'))
    }
    const timer = setTimeout(stop, patience)
    running = stop
    child.once('message', ({ result, error }) => {
      error ? end(reject, new Error(error)) : end(resolve, result)
      child.kill()
    }) // it has closed the novel's file by now
    child.once('exit', () => end(reject, new Error('The files could not be written.'))) // does nothing if it has answered
    child.postMessage({ task, file, args, braid: process.pid })
  })
}
function help(task, file, args, patience = 180_000) {
  const job = last.then(() => start(task, file, args, patience))
  last = job.catch(() => {})
  return job
}
/** Waits until nothing uses the novel's file any more, but no longer than this. */
async function helpersDone(patience) {
  let waiting = true
  const timer = setTimeout(() => {
    const again = () => {
      if (waiting) {
        running?.()
        setTimeout(again, 50)
      }
    }
    again()
  }, patience)
  await last
  waiting = false
  clearTimeout(timer)
}
module.exports = { help, helpersDone }
