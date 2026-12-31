// Starts the real app against a throwaway folder and drives it like a person would.
import { _electron } from 'playwright-core'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export const newFolder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'braid-e2e-'))
/** The folder of the project used last. Novels from a fixture get moved into one when Braid starts. */
export function projectDir(data) {
  const root = path.join(data, 'projects')
  const about = (id) => JSON.parse(fs.readFileSync(path.join(root, id, 'project.json'), 'utf8'))
  const [id] = fs.readdirSync(root).filter((n) => !n.includes('.')).sort((a, b) => about(b).openedAt - about(a).openedAt)
  return path.join(root, id)
}
export async function start(data, ...extra) {
  const keepQuestion = extra.includes('--keep-question') // how a new project starts, see starting.e2e.mjs
  const app = await _electron.launch({ ...(process.env.BRAID_APP ? { executablePath: process.env.BRAID_APP, args: ['--no-sandbox', ...extra] } : { args: ['--no-sandbox', ...extra, '.'] }), env: { ...process.env, BRAID_DATA: data }, colorScheme: null })
  const page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  const problems = []
  page.on('pageerror', (e) => problems.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()) })
  await page.waitForSelector('.app, .start')
  if (await page.locator('.start').count()) { // nothing here yet
    await page.click('.new-project'); await page.fill('.new-project input', 'My novel'); await page.keyboard.press('Enter')
    await page.waitForSelector('.app')
    if (!keepQuestion) { await page.click('.way:first-child'); await page.waitForSelector('.tiptap:focus') } // ready to type
  }
  if (process.env.SHOTS) process.on('uncaughtExceptionMonitor', () => console.log('page problems:', problems))
  return { app, page, problems, data }
}
// Kills the app itself. On Windows, the process Playwright started can be only a wrapper around it.
export const kill = async ({ app }) => {
  const gone = new Promise((r) => app.process().once('exit', r))
  process.kill(await app.evaluate(() => process.pid), 'SIGKILL')
  await gone
}
export const quit = async ({ app }) => { const gone = new Promise((r) => app.process().once('exit', r)); await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()).catch(() => {}); await gone }
export const command = ({ app }, name, value) => app.evaluate(({ BrowserWindow }, [n, v]) => BrowserWindow.getAllWindows()[0].webContents.send('command', n, v), [name, value])
export function query(data, sql, ...args) {
  const db = new DatabaseSync(path.join(projectDir(data), 'novel.db'), { timeout: 5000 }) // the app may be writing just now
  try { return db.prepare(sql).all(...args) } finally { db.close() }
}
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
