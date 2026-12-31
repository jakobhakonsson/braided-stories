# Developing Braid

How to run Braid from source, how it fits together, where it keeps your writing, and all shortcuts.

## Run it from source

Needs [Node.js](https://nodejs.org) 22.13 or newer (the published installers are made with version 24), and internet,
because npm downloads Electron and the other parts. Get the code with git, or as a
[zip file](https://github.com/jakobhakonsson/braided-stories/archive/refs/heads/main.zip) to unpack. Then, in that folder:

    npm ci             # download the parts Braid is made with
    npm start          # build and open the app
    npm test           # test the storage and backups
    npm run test:app   # drive the real app; the import/export part needs pandoc, LibreOffice and poppler
    npm run dist       # make the Windows installer, in release/

To use Braid without the published installer, you only need `npm ci` and then `npm start` or `npm run dist`.
An installer you make yourself isn't signed either, so Windows may still warn about it.

## The website

`site/` is the whole website: plain HTML, CSS and JavaScript, no build step. Open `site/index.html` to see it.
`site/pictures.mjs` takes its pictures from the real app, with a made-up novel; run it again when Braid looks different.
On `main`, `.github/workflows/website.yml` puts the site online with the newest version on the download button.

## How it fits together

An Electron app is two programs. The **main process** may touch your files. The
**window** is a web page, which may not. They talk through a short, fixed list of requests.

### Where to start reading

Every file opens with a few lines on what it is for. In this order, each one builds on the last:

1. `src/views.ts` is short, and it is the idea the whole app rests on: the book, a character's
   document and a single chapter are questions about the same list of chapters.
2. `electron/store.js` is where that list is kept: the tables, and everything that can be done to them.
3. `electron/preload.js` is the complete list of what the window may ask for.
4. `src/hub.ts` saves what you type, and keeps two views of one chapter the same.
5. `src/App.tsx` ties the screen together. Read the top and the names of the functions first.
6. `electron/main.js` does the same for the window, your files, and closing safely.

### In the main process (`electron/`)

| File | What it does |
|---|---|
| `main.js` | Starts everything; projects, backups and closing, in the right order |
| `menu.js` | The menus, and the right-click menu |
| `spelling.js` | The dictionaries: puts the English ones in place, downloads others when you tick them |
| `speller.js` | The spell checker, in a process of its own |
| `bdic.js` | Reads the dictionary files |
| `preload.js` | The list of requests the window may make |
| `store.js` | The database. A chapter's text is stored once; a book order is only a list of chapter ids. |
| `projects.js` | One folder per project, and moving an older novel into one |
| `backup.js` | Backups, the readable copy, restoring |
| `copies.js` | Keeps a Word file for every character up to date |
| `folders.js` | Where the backups and Word files of a project go |
| `helping.js`, `helper.js` | Writes both in a process of its own, so a slow folder cannot freeze the window |
| `move.js` | Puts a finished file in its place, also where Windows refuses to rename |
| `documents.js` | Import and Export as you see them: choosing files, saving the result |
| `importing.js`, `exporting.js` | Reading and writing Word, OpenOffice, PDF, EPUB |
| `updating.js` | Finds, downloads and installs a new version, when you ask |
| `launching.js`, `starter.js` | Starts its installer, and notices when Windows does not allow it |

### In the window (`src/`)

| File | What it does |
|---|---|
| `main.tsx`, `Start.tsx` | Where the window begins, and the page with your projects |
| `App.tsx`, `context.ts` | What the parts of the screen share |
| `views.ts` | Book, character and chapter views, as questions about the same chapters |
| `hub.ts` | Autosave, and mirroring a chapter that is open twice |
| `Pane.tsx`, `ChapterEditor.tsx` | A view as one long document, and one chapter in it |
| `editing.ts` | What a chapter may contain, and finding words in it |
| `Toolbar.tsx`, `format.ts` | Formatting, and the font, size and spacing of the whole book |
| `Sidebar.tsx`, `OrderMenu.tsx` | The lists on the left, and the menu with other orders of the book |
| `Board.tsx` | The Chapter Overview tab |
| `lists.tsx` | The three lists of the left panel: their heights, and folding them away |
| `Characters.tsx`, `Chart.tsx` | The POV Characters tab: profiles, a dot per chapter, and the lines between them |
| `comments.ts`, `CommentLayer.tsx` | Comments: a mark in the text, the words in the database |
| `spelling.ts` | The red lines under misspelled words |
| `searching.ts`, `searching.worker.ts`, `FindBar.tsx` | Find and replace. Regular expressions run in the worker, so a slow one cannot freeze Braid. |
| `proofText.ts` | Compares two texts, first by paragraph and then by word |
| `proofWord.ts` | Reads a Word file that comes back, with who changed what |
| `proofreading.ts` | Turns that into suggestions, and finds their place in the text as it is now |
| `suggestions.ts`, `useSuggestions.ts`, `SuggestionBar.tsx`, `TakeProof.tsx` | Shows them, and accepts or rejects them. A suggestion is only drawn over the text until you accept it. |
| `drag.ts`, `selection.ts`, `SelectionBar.tsx` | Dragging chapters, and selecting several |
| `splitting.ts`, `Scissors.tsx`, `SplitDialog.tsx` | Cutting and joining chapters |
| `importing.ts`, `ImportDialog.tsx` | Turning a file into chapters |
| `colours.ts` | The colors a character can have, and how each stays readable |
| `styles.css` | All colours, sizes and spacing. The variables are at the top. |

The rest are small pieces, named after what they show. `test/` holds the tests: `*.test.js` check
one part by itself, `*.e2e.mjs` start the real app and use it like a person would.

## Licenses

Braid is under [GPL-3.0](../LICENSE). `build/notices.js` collects the licenses of everything Braid is made with, and
`test/notices.test.js` fails when a new package has one that nobody has looked at yet. Hunspell, the spell
checker, comes from [hunspell-wasm](https://github.com/rotemdan/hunspell-wasm), unchanged. The sources of the English
dictionaries are named in `electron/dictionaries/NOTICE.txt`. The drawings in `src/art/doodles` are Open Doodles by Pablo Stanley (CC0).

## Releasing a new version

Raise `version` in `package.json`, write what is new in `CHANGELOG.md`, and push to `main`. GitHub builds the installer on Windows
and runs every test on it. If they all pass, it becomes a release, and Braid offers it to
anyone who has an older version.

## Where your writing is

- Your projects: `%APPDATA%\Braid\projects`, one folder with one `novel.db` for each
- The novel from before 0.11, kept after it was moved into a project: `%APPDATA%\Braid\before projects ….db`
- Backups: `Documents\Braid backups\<project>`, or `<save folder>\<project>\Backups` once you chose a save folder
- A Word file for every character: `Documents\Braid Word files\<project>`, or
  `<save folder>\<project>\Word files`, updated every 15
  minutes and when Braid closes. These are copies; Braid does not read them back.
- `Readable copy.html` in the backup folder opens in Word or a browser, without Braid

There are two kinds of network traffic. Braid checks for a newer version on GitHub, at startup
and every hour. And when you tick a language other than English in the Spelling menu, its
dictionary is downloaded from Google. English comes with Braid. Your text is not sent anywhere. If your Documents folder
is synced by OneDrive, the backups are too.

## Shortcuts

| | |
|---|---|
| New chapter | Ctrl+N |
| Save (Braid also does this by itself) | Ctrl+S |
| Find in what is on screen | Ctrl+F |
| Find and replace | Ctrl+H |
| Older versions of this chapter | Ctrl+Alt+H |
| Comment on the selected text | Ctrl+Shift+M |
| Start a new chapter at the cursor | Ctrl+Enter |
| Select several chapters | Ctrl+click, Shift+click, Ctrl+A |
| Import / Export | Ctrl+O / Ctrl+E |
| Let others suggest changes | File, Export for suggestions… and Open file with suggestions… |
| Sidebar | F9 |
| Side by side | F8 |
| Chapter Overview | Ctrl+Shift+B |
| Unfold a chapter in the Chapter Overview, go to the next | Enter, arrow up and down |
| POV Characters | Ctrl+Shift+H |
| Full screen | F11 |
| Zoom the page, or the chart in POV Characters | Ctrl+mouse wheel, Ctrl+Plus, Ctrl+Minus, Ctrl+0 |
| Bold, italic, underline, strikethrough | Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+Shift+S |
| Open in the other half | Ctrl+click in the sidebar |
| Open a chapter on its own | Double-click in the sidebar |
| Split a chapter | Right-click in the text, or the scissors in the toolbar for many cuts |
| Join two chapters | The ⋯ menu of a chapter |
| Spelling languages | Spelling, in the top bar |
| Connect two chapters | In the POV Characters tab, drag from one dot to another |
| Move a chapter | Drag, or Alt+Up / Alt+Down in the sidebar |
| Move a character in the chart by book order | Drag, or Alt+Left / Alt+Right |
