// Windows only. Clicks with the actual mouse pointer. Playwright's clicks go straight
// to the page, so they cannot notice when Windows takes a click for itself, which it
// does in any part of the window that can be used to drag it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { newFolder, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'

const data = newFolder(); novel(data)
const run = await start(data); const { page, app } = run
await page.waitForSelector('.section .tiptap')
await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setBounds({ x: 0, y: 0, width: 1000, height: 640 }); w.setAlwaysOnTop(true); w.focus() })
await wait(600)

async function click(selector) {
  const r = await page.$eval(selector, (e) => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } })
  const at = await app.evaluate(({ BrowserWindow, screen }, p) => { const c = BrowserWindow.getAllWindows()[0].getContentBounds(); return screen.dipToScreenPoint({ x: Math.round(c.x + p.x), y: Math.round(c.y + p.y) }) }, r)
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -Namespace U -Name M -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, System.UIntPtr e);'; [void][U.M]::SetProcessDPIAware(); [void][U.M]::SetCursorPos(${at.x}, ${at.y}); Start-Sleep -Milliseconds 150; [U.M]::mouse_event(2,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [U.M]::mouse_event(4,0,0,0,[UIntPtr]::Zero)`])
  await wait(500)
}
const failed = []
const check = (name, ok) => { console.log(ok ? '✓' : '✗', name); if (!ok) failed.push(name) }

// First prove the mouse works at all here, on something well away from the title bar.
await click('.new'); check('control: New chapter', await page.locator('ol .row').count() === 7)
await click('.bar button:nth-child(1)'); check('sidebar button', await page.locator('.with-sidebar').count() === 0)
await click('.bar button:nth-child(1)'); check('sidebar button, sidebar closed', await page.locator('.with-sidebar').count() === 1)
await click('.bar button:nth-child(2)'); check('side by side button', await page.locator('.pane').count() === 2)
await app.evaluate(({ Menu }) => { globalThis.menus = 0; Menu.getApplicationMenu().popup = () => { globalThis.menus++ } })
await click('.bar button:nth-child(3)'); check('menu button', await app.evaluate(() => globalThis.menus) === 1)
if (await page.locator('.toolbar').count()) {
  const before = await page.locator('.page-dark').count()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1020, height: 640 }))
  if (await page.locator('.pane').count() === 2) await page.click('.bar button:nth-child(2)')
  if (await page.locator('.with-sidebar').count()) await page.click('.bar button:nth-child(1)') // closed: the toolbar shares the title bar's row
  await wait(400)
  check('narrow: the whole toolbar is visible', await page.$eval('.toolbar', (t) => t.scrollWidth <= t.clientWidth))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1140, height: 640 }))
  await wait(400)
  check('the toolbar is in the title bar', await page.$eval('.toolbar', (t) => t.getBoundingClientRect().top) === 0)
  await click('.toolbar button[aria-label$=" page"]'); check('toolbar button', await page.locator('.page-dark').count() !== before)
}
await quit(run)
assert.deepEqual(failed, [])
console.log('Real mouse passed')
