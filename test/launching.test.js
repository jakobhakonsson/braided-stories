const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { launch } = require('../electron/launching')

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
