# Braid

A small Windows app for writing a novel with several point-of-view characters.
"Braid" is a working name.

## Run it from source

Needs [Node.js](https://nodejs.org) 22.13 or newer.

    npm install
    npm start          # build and open the app
    npm test           # test the storage and backups
    npm run test:app   # drive the real app; the import/export part needs pandoc, LibreOffice and poppler
    npm run dist       # make the Windows installer, in release/

## How it fits together

An Electron app is two programs. The **main process** may touch your files. The
**window** is a web page, which may not. They talk through a short, fixed list of requests.

| Where | What it does |
|---|---|
| `electron/store.js` | The database. A chapter's text is stored once; a book order is only a list of chapter ids. |
| `electron/move.js` | Puts a finished file in its place, also where Windows refuses to rename |
| `electron/helping.js`, `electron/helper.js` | Writes backups and Word files in a process of its own, so a slow folder cannot freeze the window |
| `electron/projects.js` | One folder per project, and moving an older novel into one |
| `electron/backup.js` | Backups, the readable copy, restoring |
| `electron/copies.js` | Keeps a Word file for every character up to date |
| `electron/main.js` | Window, menu, closing safely |
| `electron/updating.js` | Finds, downloads and installs a new version, when you ask |
| `electron/preload.js` | The list of requests the window may make |
| `electron/importing.js`, `exporting.js` | Reading and writing Word, OpenOffice, PDF, EPUB |
| `src/hub.ts` | Autosave, and mirroring a chapter that is open twice |
| `src/views.ts` | Book, character and chapter views, as questions about the same chapters |
| `src/Pane.tsx` | Shows a view as one long document |
| `src/Toolbar.tsx`, `src/format.ts` | Formatting, and the font, size and spacing of the whole book |
| `src/comments.ts`, `src/CommentLayer.tsx` | Comments: a mark in the text, the words in the database |
| `src/Chart.tsx` | The chart: a dot per chapter, and the lines between them |
| `src/selection.ts`, `src/SelectionBar.tsx` | Selecting several chapters, and moving them together |
| `src/OrderMenu.tsx` | The name of the book order, and the menu to choose another |
| `src/Characters.tsx` | The Characters tab, and the picture and description above a character's chapters |
| `src/splitting.ts` | Recognises lines like "Chapter 4", and cuts or joins texts |
| `src/styles.css` | All colours, sizes and spacing. The variables are at the top. |

Start with `src/views.ts`: it is short, and it is the idea the whole app rests on.

## Releasing a new version

Raise `version` in `package.json` and push to `main`. GitHub builds the installer on Windows
and runs every test on it. If they all pass, it becomes a release, and Braid offers it to
anyone who has an older version.

## Where your writing is

- Your projects: `%APPDATA%\Braid\projects`, one folder with one `novel.db` for each
- The novel from before 0.11, kept after it was moved into a project: `%APPDATA%\Braid\before projects ….db`
- Backups: `Documents\Braid backups\<project>` (changeable in the File menu)
- A Word file for every character: `Documents\Braid Word files\<project>` (changeable in the File menu), updated every 15
  minutes and when Braid closes. These are copies; Braid does not read them back.
- `Readable copy.html` in the backup folder opens in Word or a browser, without Braid

There are two kinds of network traffic: the spelling dictionary, which Electron downloads
from Google the first time a language is used, and the check for a newer version on GitHub,
at startup and every six hours. Your text is not sent anywhere. If your Documents folder
is synced by OneDrive, the backups are too.

## Shortcuts

| | |
|---|---|
| New chapter | Ctrl+N |
| Save (Braid also does this by itself) | Ctrl+S |
| Find in what is on screen | Ctrl+F |
| Older versions of this chapter | Ctrl+H |
| Comment on the selected text | Ctrl+Shift+M |
| Start a new chapter at the cursor | Ctrl+Enter |
| Select several chapters | Ctrl+click, Shift+click, Ctrl+A |
| Import / Export | Ctrl+O / Ctrl+E |
| Sidebar | F9 |
| Side by side | F8 |
| Outline | Ctrl+Shift+B |
| Characters | Ctrl+Shift+H |
| Full screen | F11 |
| Page zoom | Ctrl+mouse wheel, Ctrl+Plus, Ctrl+Minus, Ctrl+0 |
| Bold, italic, underline, strikethrough | Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+Shift+S |
| Open in the other half | Ctrl+click in the sidebar |
| Open a chapter on its own | Double-click in the sidebar |
| Split a chapter | Right-click in the text, or the scissors in the toolbar for many cuts |
| Join two chapters | The ⋯ menu of a chapter |
| Spelling languages | Spelling, in the top bar |
| Connect two chapters | In the Characters tab, drag from one dot to another |
| Move a chapter | Drag, or Alt+Up / Alt+Down in the sidebar |
