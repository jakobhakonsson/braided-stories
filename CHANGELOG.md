# What is new in Braid

Newest first. The part about a version is also the text on its download page.

## 0.22.3

- The Outline tab is now called "Chapter Overview".
- Book, Chapter Overview and POV Characters look like tabs, each with an icon.
- First page: "Braid" is centered above your projects.
- First page: "Change", after the folder of a project, chooses another save folder.
- POV Characters, "By character": drag a character left or right there too. The order is the same one as "Custom" under
  "By book order".

## 0.22.2

- Characters, by book order: "Sort by" is a dropdown with "Custom" and "First appearance". In Custom, drag a character
  left or right to give it another place, or press Alt+Left or Alt+Right. Each project remembers its own order.
- The empty Outline says how to begin: "Ready to get started?", with "Write new chapter" and "Import document".
- The empty Outline, Characters tab and first page show another drawing each time Braid starts or you open a project.
- The Characters tab, and the list on the left, are called "POV Characters".
- The Book tab of a project without chapters is an empty page. Type on it, and that becomes the first chapter.
- In dark mode, the drawings are orange lines without filled areas, instead of nearly white.
- A new project puts the cursor on the page also when the computer is slow.
- The update button is at the top, right after the version number.
- Import window: the "i" is to the right of the dropdown, and its text opens outside the window. In a narrow window it gets
  a place of its own instead of covering the list.
- The text about the scissors is one line between the toolbar and the page.
- Outline: the first lines of a chapter end in "…" after a whole word. The empty "What happens here?" line is gone: choose
  "Write a summary" in the "⋯" menu instead.
- Outline: the characters above "Not in the book" are tags in their own color. Those you chose have the full color and a ring.
- First page: the plait is always at the bottom of the window, and your projects lie on top of it.
- In the import window, a chapter without text says "Only a title" instead of "0 words".

## 0.22.0

- A new project asks how you want to start: write from scratch, or import a document.
- An "i" explains the automatic chapter divider in the import window, and one explains the scissors. Each opens by
  itself once. After that, point at the "i".
- The automatic chapter divider also cuts at a line with only a number, such as "7" or "7.", and at a line with only the
  word "Chapter". Numbers that do not follow on from each other are listed, but not cut unless you say so.
- In the import window you can say no to a single cut, with "Don't cut here".
- Characters, by book order: "Sort by first appearance" puts the characters in the order the book brings them in.
- Empty pages have a drawing and a button to start with. The drawings are Open Doodles by Pablo Stanley, with a muted orange.
- A faint plait along the bottom of the first page.
- The arrow back to the first page also works right after you make your very first project.
- Braid always ends after you close it, also when a part of it hangs.

## 0.21.0

- Characters, by book order: a curve leads from each chapter to the next one in the book, so you can follow
  the reading order across the characters. Point at a dot to see only its own steps.
- "Reading order", above the chart, hides and shows these curves.

## 0.20.2

- Braid is open source, under the GNU General Public License, version 3: anyone may use, study, change and
  share it. The licenses of Braid and of everything it is made with are installed beside it.

## 0.20.1

- Misspelled words are underlined in any look. The line used to disappear when you made existing text
  italic, bold or underlined.
- A chapter you open shows its misspelled words at once. Before, only text you had just typed was checked.
- Braid has its own spell checker now, so it works the same on every computer.

## 0.20.0

- Find and replace, with Ctrl+H, or the arrow in the Find box. Replace one at a time, or all of them.
- Options: match case, whole words only, ignore accents, and regular expressions with a short help.
- Choose where to look: this chapter, the whole book, or all chapters, also those not in the book.
- Replacing all is undone with one Ctrl+Z, and every chapter keeps an older version from before.
- Ctrl+F starts with the words you have selected, and Esc closes it from anywhere in the text.
- Older versions of a chapter are now opened with Ctrl+Alt+H.

## 0.19.0

- Let others suggest changes: File, "Export for suggestions…" makes a Word file, with a message to send
  along. It is meant for Word and for Google Docs, but not yet tested with a file from Google Docs itself.
- File, "Open file with suggestions…" puts what comes back into your chapters, with names and comments.
  Your text only changes when you accept something, and Ctrl+Z takes that back.
- Accept or reject one at a time, or everything in a chapter or the whole book.
- Also finds changes that were made without marking them, and lists suggestions that no longer fit
  because you have changed the same words since.
- An ordinary import now says when a file has suggested changes in it.

## 0.18.4

- Characters: a grid of 80 colors, behind the "Color" button on a character's card. A dot marks colors
  that others have, and pointing at one says who. The arrow keys work too.
- Any color can be chosen. Names and letters in it get a shade you can read, light and dark.
- New characters get a color that nobody has yet and that differs clearly from the others.

## 0.18.3

- Left panel: when you drag a chapter, nothing changes size any more, so you can reach the end of the
  list. The list keeps scrolling while you hold a chapter near its edge or just past it.
- Outline: one line for each chapter. A click unfolds it, with your summary or else how the chapter
  begins. The arrow keys go on to the next one, and Esc folds it.
- Outline: the buttons on a card only show when you point at it.
- Left panel: how a chapter without a title begins now only shows when you point at it.
- Characters: open a character to choose another of the eight colors. A letter in a circle says who else
  has that color.
- Braid no longer waits for a folder that does not answer. That could make the window freeze.
- `error.log` now tells a freeze from a computer that was asleep, and says how Braid closed for an update.

## 0.18.2

- You can delete a character: in the "⋯" menu beside the name in the left panel, and on the character's
  own card. Braid says how many chapters go along, and asks you to type the name. They stay under View, Deleted
  chapters, and restoring one brings back the character too, with picture and description.
- "Select all" and "Deselect all" wherever you can choose several chapters: when importing, above both
  lists in the Outline and in the left panel, and in Deleted chapters. With a character filter on, only
  the chapters you see are selected.
- Deleted chapters: restore several at once.
- Characters: zoom the chart with Ctrl and the scroll wheel, with − and + at the bottom right, or show all
  of it with "Fit". Names stay readable from far away.
- Left panel: drag the lines between the lists to make one larger. A double-click on a line brings
  the automatic sizes back.
- Left panel: click a heading to fold that list away. A chapter held over a folded list opens it.
- Left panel: chapters without a title show how they begin, so you can tell them apart.
- Outline: pick up a card anywhere on it, also by its text. A click still edits.
- Outline: above the book you see how many chapters, words and characters (with spaces) it has.
- Updating: Braid closes faster once the installer runs, and notes in `error.log` if one of its
  processes ends unexpectedly.
- Braid looks for a new version every hour while it is open, instead of every six hours.
- Other orders of the book are now behind the "⋯" beside "In the book". The name of an order only
  shows once you have more than one.
- Outline: the filter above "Not in the book" shows the names in full, on several rows if needed.

## 0.18.0

- Braid has a new logo: a b made of two ribbons. The name Braid is in its orange, and nothing else is.
- File menu: "New project…" saves the open book and goes to the first page, ready for a title.
- View menu: "Show comments" hides or shows all comments, beside the page and in the text. While they
  are hidden, the comment button shows how many there are in the chapter.
- Older versions, deleted chapters and resolved comments moved from the Edit menu to View.
- Import buttons where you need them: under the chapters in the left panel, and at the top of
  "Not in the book" in the Outline. The first suggests adding the chapters to the book.
- A calmer Outline: a chapter without a summary shows its first line instead of a question, and an
  empty title stays hidden until you point at the card. Click the first line to write a summary.
- Characters: the button to add someone is a round + beside the last character.
- A calmer first page: a click anywhere on a project opens it, and the rest is in its menu.
  "New project" is a button that turns into a field for the title.
- Light and dark: a switch in the top bar, after Spelling, for the whole app. A choice for the page
  only, or matching Windows, is in the View menu.
- Word files that could not be written are tried again when Braid starts, even if you do not open
  the project. If it still fails, the project says which file and why, and has "Try again".

## 0.17.2

- The installer tells you when another Braid installer is still running in the background. Before,
  it closed without a word and the old version stayed.
- The installer writes each step to `error.log`, so a failed installation can be explained.
- Braid also comes as a zip that needs no installer: unpack it and open `Braid.exe`.
- Every version comes with a list of what is new.

## 0.17.1

- English spelling works without the internet. Before, Braid downloaded the dictionary from Google
  at the first start. Other languages are still downloaded, but only when you tick them, and the
  Spelling menu says so.

## 0.17.0

- Importing no longer drops words at page breaks, in footnotes or in text boxes.
- Titles, summaries and comments that could not be saved are kept and tried again.
- Restoring a backup never deletes the novel it replaces, not even a damaged one.
- Start page: every project shows where its files are, and you can choose one save folder for them.
- Update button: Braid no longer freezes while Windows checks the new version, tries three times,
  and stays open and says so when it does not work.
- Damaged or hostile files can no longer freeze Braid or contact an outside address.
- Small design fixes: the menu on outline cards is always visible, and edges are clearer in dark mode.

## 0.16.1

- Ctrl+S saves, and shows that it did.

## 0.16.0

- Scissors in the toolbar: click between paragraphs to split a long text into chapters.
- Spelling has its own menu.

## 0.15.0

- Select several chapters, and drag or move them together.
- Filter the chapters that are not in the book by character.
- Comment with a right-click, or with the button beside selected text.
- Ctrl+Enter starts a new chapter at the cursor.
