// Starts the installer of an update, and only answers once it is really running.
//
// Windows or a security program may hold a file nobody has seen before, for a minute or more, and
// then refuse it. Holding stops whoever starts the file, so starter.js does it in a process of its
// own while Braid goes on working.
const path = require('node:path')

function inOwnProcess(job, tell, patience) {
  const { utilityProcess } = require('electron')
  return new Promise((resolve) => {
    const child = utilityProcess.fork(path.join(__dirname, 'starter.js'), [], { serviceName: 'Braid update' })
    const end = (result) => {
      clearTimeout(timer)
      child.kill()
      resolve(result)
    }
    const timer = setTimeout(() => end({ code: 'HELD', message: 'Windows or a security program is still holding it.' }), patience)
    child.on('message', (message) => (message.spawned ? tell('spawned') : end(message)))
    child.once('exit', () => end({ code: 'GONE', message: 'The start was cut off.' }))
    child.postMessage(job)
  })
}

/**
 * Answers { ok } when it still runs after `alive` ms (or, with `wait`, has ended well), else { code, message }.
 * A refused file is tried again, because it may have been checked by then. `tell` hears 'held' when it
 * takes long, and 'spawned' the moment the installer runs.
 */
async function launch(
  file,
  args,
  {
    alive = 700, // the installer gives Braid little more than a second to close before it ends it by force
    wait = false,
    patience = 5 * 60_000,
    tries = 3,
    pause = 20_000,
    slow = 3000,
    tell = () => {},
    note = () => {},
    start = inOwnProcess,
  } = {},
) {
  for (let n = 1; ; n++) {
    const began = Date.now()
    const timer = setTimeout(() => tell('held'), n > 1 ? 0 : slow)
    const result = await start(
      { file, args, alive, wait, attempt: n },
      (what) => {
        clearTimeout(timer)
        if (what === 'spawned') note(`attempt ${n}: started`)
        tell(what)
      },
      patience,
    )
    clearTimeout(timer)
    note(
      `attempt ${n}, ${Math.round((Date.now() - began) / 1000)} s: ${result.ok ? 'the installer runs' : `did not start: ${result.code} ${result.message}`}`,
    )
    if (result.ok || n >= tries || !['EACCES', 'EPERM', 'EBUSY', 'UNKNOWN'].includes(result.code)) return result
    tell('held')
    await new Promise((r) => setTimeout(r, pause))
  }
}
module.exports = { launch }
