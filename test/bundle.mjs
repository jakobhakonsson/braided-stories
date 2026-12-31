// Lets a test use the window's own TypeScript, with the editor's real rules for what a chapter may contain.
import { build } from 'vite'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export async function bundle(code) {
  globalThis.window ??= globalThis
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'braid-bundle-'))
  const entry = path.join(import.meta.dirname, '..', 'src', 'only-for-the-test.ts') // never a real file
  await build({
    configFile: false,
    logLevel: 'error',
    plugins: [{ name: 'entry', resolveId: (id) => (id === entry ? id : null), load: (id) => (id === entry ? code : null) }],
    ssr: { noExternal: true },
    build: { ssr: entry, outDir: dir, emptyOutDir: false, rollupOptions: { output: { entryFileNames: 'code.mjs' } } },
  })
  return import(pathToFileURL(path.join(dir, 'code.mjs')))
}
