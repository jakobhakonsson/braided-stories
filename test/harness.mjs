// Starts the real app against a throwaway folder and drives it like a person would.
import { _electron } from 'playwright-core'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export const newFolder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'braid-e2e-'))
export async function start(data) {
  const app = await _electron.launch({ ...(process.env.BRAID_APP ? { executablePath: process.env.BRAID_APP, args: ['--no-sandbox'] } : { args: ['--no-sandbox', '.'] }), env: { ...process.env, BRAID_DATA: data }, colorScheme: null })
  const page = await app.firstWindow()
  page.setDefaultTimeout(6000)
  const problems = []
  page.on('pageerror', (e) => problems.push(String(e)))
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()) })
  await page.waitForSelector('.app')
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
  const db = new DatabaseSync(path.join(data, 'novel.db'))
  try { return db.prepare(sql).all(...args) } finally { db.close() }
}
export const wait = (ms) => new Promise((r) => setTimeout(r, ms))
