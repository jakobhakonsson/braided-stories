// The menus: File, Edit, View and Spelling at the top, and the one you get with a right-click.
//
// Windows' own menu bar does not fit in Braid's title bar, so the real menus stay invisible. They
// still handle the keyboard shortcuts. The window asks for their contents (`menus`), draws them
// itself (src/MenuBar.tsx), and says which entry was clicked (`run-menu`).
//
// Most entries only send a command to the window: a name like 'zoom-in', which src/App.tsx knows.
const { app, Menu, ipcMain, session } = require('electron')
const { isIncluded, suggest, useLanguages } = require('./spelling')

/**
 * `command` sends a command to the window. `actions` are the entries that need files, which
 * main.js does itself. `hasProject` tells whether a book is open, `theme` which colours are chosen,
 * `commentsShown` and `suggestionsShown` whether those are.
 */
function setUpMenus({ window, command, actions, hasProject, theme, commentsShown, suggestionsShown }) {
  // The languages in use come first. The order only changes when the menu opens again, so nothing jumps while you choose.
  function languageItems() {
    const names = new Intl.DisplayNames(['en'], { type: 'language' })
    const { defaultSession } = session
    const on = defaultSession.getSpellCheckerLanguages()
    const items = defaultSession.availableSpellCheckerLanguages
      .filter((code) => code !== 'en' || on.includes(code)) // the same dictionary as American English
      .map((code) => {
        let label = code
        try {
          label = names.of(code)
        } catch {
          /* a code it does not know */
        }
        return { label, code, type: 'checkbox', checked: on.includes(code), always: true, click: () => toggleLanguage(code) }
      })
      .sort((a, b) => a.label.localeCompare(b.label))
    const used = items.filter((i) => i.checked)
    const rest = items.filter((i) => !i.checked)
    const included = rest.filter((i) => isIncluded(i.code))
    const groups = [
      used,
      included,
      [{ label: 'Downloaded from Google when you tick them:', enabled: false }, ...rest.filter((i) => !isIncluded(i.code))],
    ]
    return groups.filter((g) => g.length).flatMap((g, i) => (i ? [{ type: 'separator' }, ...g] : g))
  }
  /** At the start, when a language is ticked, and when its dictionary has been downloaded. */
  const checkSpelling = () => useLanguages(checkSpelling).then(() => command('spelling-changed'))
  void app.whenReady().then(() => {
    session.defaultSession.on('spellcheck-dictionary-initialized', checkSpelling)
    void checkSpelling()
  })
  let languagesChanged = false
  function toggleLanguage(code) {
    const { defaultSession } = session
    const now = defaultSession.getSpellCheckerLanguages()
    defaultSession.setSpellCheckerLanguages(now.includes(code) ? now.filter((c) => c !== code) : [...now, code])
    languagesChanged = true
    void checkSpelling()
  }
  function buildMenu() {
    languagesChanged = false
    const template = [
      {
        label: 'File',
        submenu: [
          { label: 'New project…', click: actions.newProject },
          { label: 'All projects', accelerator: 'CmdOrCtrl+Shift+P', click: actions.showProjects },
          { type: 'separator' },
          { label: 'New chapter', accelerator: 'CmdOrCtrl+N', click: () => command('new-chapter') },
          { label: 'Save', accelerator: 'CmdOrCtrl+S', click: () => command('save') },
          { type: 'separator' },
          { label: 'Import…', accelerator: 'CmdOrCtrl+O', click: actions.importFiles },
          { label: 'Export…', accelerator: 'CmdOrCtrl+E', click: () => command('export') },
          { type: 'separator' },
          { label: 'Export for suggestions…', click: () => command('export-proof') },
          { label: 'Open file with suggestions…', click: () => command('open-proof') },
          { type: 'separator' },
          { label: 'Back up now', click: actions.backUpNow },
          { label: 'Open backup folder', click: actions.openBackups },
          { label: 'Open Word files folder', click: actions.openWordFiles },
          { label: 'Choose save folder…', click: actions.chooseSaveFolder },
          { label: 'Restore from a backup…', click: actions.restoreBackup },
          { type: 'separator' },
          { label: 'Check for updates…', click: actions.checkForUpdates },
          { type: 'separator' },
          { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: () => window().close() },
        ],
      },
      {
        label: 'Edit',
        submenu: [
          { label: 'Undo', accelerator: 'CmdOrCtrl+Z', registerAccelerator: false, click: () => command('undo') },
          { label: 'Redo', accelerator: 'CmdOrCtrl+Y', registerAccelerator: false, click: () => command('redo') },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'pasteAndMatchStyle', label: 'Paste without formatting' },
          { type: 'separator' },
          { label: 'Find', accelerator: 'CmdOrCtrl+F', click: () => command('find') },
          { label: 'Find and replace', accelerator: 'CmdOrCtrl+H', click: () => command('replace') },
          { label: 'Comment', accelerator: 'CmdOrCtrl+Shift+M', click: () => command('comment') },
          {
            label: 'Split chapter at the cursor',
            accelerator: 'CmdOrCtrl+Enter',
            registerAccelerator: false,
            click: () => command('split-cursor'),
          },
          { label: 'Split with the scissors', click: () => command('scissors') },
          { label: 'Split at “Chapter” lines…', click: () => command('find-chapters') },
        ],
      },
      {
        label: 'View',
        submenu: [
          { label: 'Sidebar', accelerator: 'F9', click: () => command('toggle-sidebar') },
          { label: 'Chapter Overview', accelerator: 'CmdOrCtrl+Shift+B', click: () => command('board') },
          { label: 'POV Characters', accelerator: 'CmdOrCtrl+Shift+H', click: () => command('characters') },
          { label: 'Side by side', accelerator: 'F8', click: () => command('split') },
          { label: 'Full screen', accelerator: 'F11', click: actions.toggleFullScreen },
          { type: 'separator' },
          { label: 'Zoom in', accelerator: 'CmdOrCtrl+=', click: () => command('zoom-in') },
          { label: 'Zoom in', accelerator: 'CmdOrCtrl+Plus', visible: false, click: () => command('zoom-in') }, // the same for the other plus key
          { label: 'Zoom out', accelerator: 'CmdOrCtrl+-', click: () => command('zoom-out') },
          { label: 'Zoom to 100%', accelerator: 'CmdOrCtrl+0', click: () => command('zoom-reset') },
          { type: 'separator' },
          { label: 'Show comments', type: 'checkbox', checked: commentsShown(), click: () => command('toggle-comments') },
          { label: 'Show or hide resolved comments', click: () => command('resolved-comments') },
          {
            label: 'Show suggestions',
            type: 'checkbox',
            checked: suggestionsShown(),
            click: () => command('toggle-suggestions'),
          },
          { type: 'separator' },
          { label: 'Older versions of this chapter', accelerator: 'CmdOrCtrl+Alt+H', click: () => command('versions') },
          { label: 'Deleted chapters', click: () => command('bin') },
          { type: 'separator' },
          ...[
            ['system', 'App colours: match Windows'],
            ['light', 'App colours: light'],
            ['dark', 'App colours: dark'],
          ].map(([value, text]) => ({
            label: text,
            type: 'radio',
            checked: theme() === value,
            click: () => actions.setTheme(value),
          })),
          { label: 'Light or dark for the page only', click: () => command('page-theme') },
        ],
      },
      { label: 'Spelling', submenu: languageItems() },
    ]
    // On the start page, only what makes sense without a book.
    const general = /^(New project|Check for updates|Quit|Full screen|App colours)/
    if (!hasProject())
      for (const menu of template)
        for (const item of menu.submenu) if (item.label && !item.always && !general.test(item.label)) item.enabled = false
    Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  }

  /** In a chapter Braid checks the spelling itself (src/spelling.ts), so the window knows which word this is. */
  const wordAt = (at) =>
    new Promise((resolve) => {
      const answer = (_event, found) => {
        clearTimeout(late)
        resolve(found)
      }
      const late = setTimeout(() => {
        ipcMain.off('word-at', answer)
        resolve(null)
      }, 1000)
      ipcMain.once('word-at', answer)
      command('word-at', at)
    })

  /** The right-click menu. In a chapter it can also comment and split, exactly where you clicked. */
  async function contextMenu(_event, params) {
    if (!params.isEditable && !params.selectionText) return
    const items = []
    const at = { x: params.x, y: params.y }
    const inChapter = params.isEditable && ['none', undefined].includes(params.formControlType) // not a title or a search field
    const own = inChapter ? await wordAt(at) : null
    const suggestions = own ? await suggest(own) : params.dictionarySuggestions
    if (!window()) return
    const wrong = own ?? params.misspelledWord
    if (wrong) {
      for (const word of suggestions.slice(0, 5))
        items.push({
          label: word,
          click: () => (own ? command('correct', word) : window().webContents.replaceMisspelling(word)),
        })
      if (!items.length) items.push({ label: 'No suggestions', enabled: false })
      items.push(
        {
          label: 'Add to dictionary',
          click: () => {
            session.defaultSession.addWordToSpellCheckerDictionary(wrong)
            command('spelling-changed')
          },
        },
        { type: 'separator' },
      )
    }
    if (inChapter)
      items.push(
        {
          label: 'Comment',
          accelerator: 'CmdOrCtrl+Shift+M',
          registerAccelerator: false,
          click: () => command('comment-here', at),
        },
        { type: 'separator' },
      )
    items.push(
      { role: 'cut', enabled: params.editFlags.canCut },
      { role: 'copy', enabled: params.editFlags.canCopy },
      { role: 'paste', enabled: params.editFlags.canPaste },
      { role: 'pasteAndMatchStyle', label: 'Paste without formatting', enabled: params.editFlags.canPaste },
    )
    if (inChapter)
      items.push(
        { type: 'separator' },
        {
          label: 'Split chapter here',
          accelerator: 'CmdOrCtrl+Enter',
          registerAccelerator: false,
          click: () => command('split-here', at),
        },
      )
    Menu.buildFromTemplate(items).popup({ window: window() })
  }

  // The top bar draws the menus itself, next to the window's own buttons.
  const KEYS = { cut: 'Ctrl+X', copy: 'Ctrl+C', paste: 'Ctrl+V', pasteandmatchstyle: 'Ctrl+Shift+V' }
  const keysOf = (item) =>
    KEYS[item.role?.toLowerCase()] ?? item.accelerator?.replace('CmdOrCtrl', 'Ctrl').replace('+=', '++') ?? ''
  ipcMain.handle('menus', () => {
    if (languagesChanged) buildMenu()
    return Menu.getApplicationMenu().items.map(({ label, submenu }) => ({
      label,
      entries: submenu.items
        .map((item, index) => ({
          index,
          type: item.type,
          label: item.label.replace('&', ''),
          keys: keysOf(item),
          enabled: item.enabled,
          checked: item.checked,
          visible: item.visible,
        }))
        .filter((e) => e.visible),
    }))
  })
  ipcMain.on('run-menu', (_event, menu, index) => {
    const item = Menu.getApplicationMenu().items[menu]?.submenu.items[index]
    if (item?.enabled) item.click({}, window(), window().webContents)
  })

  return { buildMenu, contextMenu }
}
module.exports = { setUpMenus }
