// Starting an update's installer when Windows holds or refuses it.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { launch: real } = require('../electron/launching')
const { begin } = require('../electron/starter')

// Here without the process of its own, which only exists inside Braid
const start = (job, tell, patience) => new Promise((resolve) => { setTimeout(() => resolve({ code: 'HELD' }), patience).unref(); begin(job, (m) => (m.spawned ? tell('spawned') : resolve(m))) })
const launch = (file, args, options) => real(file, args, { start, tries: 1, ...options })

const script = (body, mode = 0o755) => { const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'braid-launch-')), 'setup'); fs.writeFileSync(file, '#!/bin/sh\n' + body, { mode }); return file }
const skip = process.platform === 'win32'

test('an installer that keeps running has started, one that is refused, gone or stops at once has not', { skip }, async () => {
  assert.deepEqual(await launch(script('sleep 3'), [], { alive: 300 }), { ok: true })
  assert.equal((await launch(script('sleep 3', 0o644), [], { alive: 300 })).code, 'EACCES')
  assert.equal((await launch('/nowhere/setup', [], { alive: 300 })).code, 'ENOENT')
  assert.equal((await launch(script('exit 5'), [], { alive: 300 })).code, 'EXIT')
  assert.deepEqual(await launch(script('exit 0'), [], { wait: true }), { ok: true })
  assert.equal((await launch(script('exit 1'), [], { wait: true })).code, 'EXIT')
  assert.equal((await launch(script('sleep 3'), [], { wait: true, patience: 200 })).code, 'HELD')
})

test('a file that is held and then refused is tried again', async () => {
  const heard = [], notes = []
  const start = async ({ attempt }, tell) => { if (attempt < 3) { await new Promise((r) => setTimeout(r, 60)); return { code: 'EACCES', message: 'held' } } tell('spawned'); return { ok: true } }
  assert.deepEqual(await real('setup', [], { start, pause: 5, slow: 20, tell: (w) => heard.push(w), note: (t) => notes.push(t) }), { ok: true })
  assert.equal(heard[0], 'held'); assert.equal(heard.at(-1), 'spawned'); assert.equal(notes.filter((n) => /did not start|runs/.test(n)).length, 3)
  assert.equal((await real('setup', [], { start: async () => ({ code: 'EACCES' }), pause: 1 })).code, 'EACCES')
})
