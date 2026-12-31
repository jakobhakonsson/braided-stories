// Windows only. Clicks with the actual mouse pointer. Playwright's clicks go straight
// to the page, so they cannot notice when Windows takes a click for itself, which it
// does in any part of the window that can be used to drag it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { command, newFolder, quit, start, wait } from './harness.mjs'
import { novel } from './fixture.mjs'

const data = newFolder(); novel(data)
const run = await start(data); const { page, app } = run
await page.waitForSelector('.section .tiptap')
await app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows()[0]; w.setBounds({ x: 0, y: 0, width: 1000, height: 640 }); w.setAlwaysOnTop(true); w.focus() })
await wait(600)

async function click(selector) {
  const r = await page.locator(selector).first().evaluate((e) => { const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } })
  const at = await app.evaluate(({ BrowserWindow, screen }, p) => { const c = BrowserWindow.getAllWindows()[0].getContentBounds(); return screen.dipToScreenPoint({ x: Math.round(c.x + p.x), y: Math.round(c.y + p.y) }) }, r)
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -Namespace U -Name M -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, System.UIntPtr e);'; [void][U.M]::SetProcessDPIAware(); [void][U.M]::SetCursorPos(${at.x}, ${at.y}); Start-Sleep -Milliseconds 150; [U.M]::mouse_event(2,0,0,0,[UIntPtr]::Zero); Start-Sleep -Milliseconds 60; [U.M]::mouse_event(4,0,0,0,[UIntPtr]::Zero)`])
  await wait(500)
}
const failed = []
const check = (name, ok) => { console.log(ok ? '✓' : '✗', name); if (!ok) failed.push(name) }

// First prove the mouse works at all here, on something well away from the top bar.
await click('.new button'); check('control: New chapter', await page.locator('ol .row').count() === 7)
await click('.format-bar [aria-label^=Sidebar]'); check('sidebar button', await page.locator('.with-sidebar').count() === 0)
await click('.format-bar [aria-label^=Sidebar]'); check('sidebar button, sidebar closed', await page.locator('.with-sidebar').count() === 1)
await click('.format-bar [aria-label^=Side\\ by]'); check('side by side button', await page.locator('.pane').count() === 2)
// Ctrl+S on the actual keyboard
await click('.section .tiptap'); execFileSync('powershell', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^s')"]); await wait(500); check('Ctrl+S', await page.locator('.saved-note').count() === 1)
// The menus are in the strip that moves the window
await click('.menubar button:text-is("Edit")'); check('Edit menu', await page.locator('.menu').count() === 1)
await click('.menubar button:text-is("File")'); check('from one menu to the next', await page.getAttribute('.menu', 'aria-label') === 'File')
await click('.project-name'); check('a click in the empty part closes it', await page.locator('.menu').count() === 0)
// So is the update button. Only the click counts here, nothing is installed.
await command(run, 'update', { version: '99.0.0' }); await page.waitForSelector('.drag .update')
await page.evaluate(() => window.addEventListener('click', (e) => { if (e.target.closest('.update')) { e.stopPropagation(); window.updateClicked = true } }, true))
await click('.update'); check('the update button', await page.evaluate(() => window.updateClicked === true))
await click('.menubar button:text-is("View")'); await click('.entry:has-text("Chapter Overview")'); check('a menu item', await page.locator('.board').count() === 1)
await click('.menubar button:text-is("View")'); await click('.menubar button:text-is("View")'); check('a second click closes it', await page.locator('.menu').count() === 0)
await click('.tabs button:text-is("Book")')
if (await page.locator('.toolbar').count()) {
  const before = await page.locator('.page-dark').count()
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1020, height: 640 }))
  if (await page.locator('.pane').count() === 2) await page.click('.format-bar [aria-label^=Side\\ by]')
  if (await page.locator('.with-sidebar').count()) await page.click('.format-bar [aria-label^=Sidebar]')
  await wait(400)
  check('narrow: the whole toolbar is visible', await page.$eval('.toolbar', (t) => t.scrollWidth <= t.clientWidth))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ x: 0, y: 0, width: 1140, height: 640 }))
  await wait(400)
  check('the toolbar is in the third bar', await page.$eval('.toolbar', (t) => t.getBoundingClientRect().top) === 74)
  await click('.dark-switch'); check('the switch for light and dark', await page.locator('.page-dark').count() !== before)
}
await quit(run)
assert.deepEqual(failed, [])
console.log('Real mouse passed')
