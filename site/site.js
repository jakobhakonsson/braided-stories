// The small book on the website, which you can edit.
// Nothing here is saved or sent.
{
  // As in Braid itself: the chapters are kept once, and a page is only a question about that list.
  let chapters = [
    { id: 1, who: 'Ingrid', title: 'The late ferry', text: 'The ferry was late, which meant the ferry was not coming. Everyone on the pier knew it, and nobody wanted to be the first to pick up their bags.' },
    { id: 2, who: 'Tomas', title: 'Seven boats', text: 'Tomas wrote seven in the harbor book, looked out of the window, and crossed it out.' },
    { id: 3, who: 'Wren', title: 'What the tide left', text: 'The tide had left a shoe, a rope and a name board. Wren took the name board home.' },
    { id: 4, who: 'Ingrid', title: 'A dry coat', text: 'It was the coat she kept coming back to. A man does not stand an hour in the rain and stay dry.' },
  ]
  const WHO = ['Ingrid', 'Tomas', 'Wren']
  let shown = 'Ingrid'
  const pages = { book: document.querySelector('#book .chapters'), one: document.querySelector('#one .chapters') }
  const make = (tag, props = {}, ...inside) => {
    const e = Object.assign(document.createElement(tag), props)
    e.append(...inside)
    return e
  }
  function arrow(chapter, by) {
    const at = chapters.indexOf(chapter)
    const b = make('button', { type: 'button', disabled: !chapters[at + by], ariaLabel: `Move “${chapter.title}” ${by < 0 ? 'up' : 'down'}`, innerHTML: `<svg viewBox="0 0 24 24"><path d="${by < 0 ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'}"/></svg>` })
    b.dataset.move = `${chapter.id} ${by}`
    b.onclick = () => {
      chapters.splice(at, 1)
      chapters.splice(at + by, 0, chapter)
      show()
      const same = (step) => document.querySelector(`[data-move="${chapter.id} ${step}"]`)
      ;(same(by).disabled ? same(-by) : same(by)).focus()
    }
    return b
  }
  function section(chapter, inBook) {
    const own = chapters.filter((c) => c.who === chapter.who).indexOf(chapter) + 1
    const where = make('div', { className: 'where' }, make('span', { textContent: `Chapter ${chapters.indexOf(chapter) + 1} in the book · ${chapter.who}’s chapter ${own}` }))
    if (inBook) where.append(make('span', {}, arrow(chapter, -1), arrow(chapter, 1)))
    const text = make('div', { className: 'write', contentEditable: 'true', spellcheck: false, role: 'textbox', ariaMultiLine: 'true', ariaLabel: `Text of “${chapter.title}”`, textContent: chapter.text })
    text.dataset.id = chapter.id
    text.oninput = () => {
      chapter.text = text.innerText
      for (const other of document.querySelectorAll(`.write[data-id="${chapter.id}"]`)) {
        if (other === text) continue
        other.innerText = chapter.text
        other.classList.remove('echo')
        void other.offsetWidth // so that the flash starts again
        other.classList.add('echo')
      }
    }
    text.onpaste = (e) => { // only the words, not the looks they had elsewhere
      e.preventDefault()
      document.execCommand('insertText', false, e.clipboardData.getData('text/plain'))
    }
    const title = make('h4', { textContent: `${chapter.who}: ${chapter.title}` })
    return make('div', { className: 'chapter' }, where, title, text)
  }
  const pick = document.querySelector('.pick')
  function show() {
    pages.book.replaceChildren(...chapters.map((c) => section(c, true)))
    pages.one.replaceChildren(...chapters.filter((c) => c.who === shown).map((c) => section(c, false)))
    for (const b of pick.children) b.setAttribute('aria-pressed', b.dataset.who === shown)
  }
  for (const name of WHO) {
    const b = make('button', { type: 'button', textContent: name, onclick: () => { shown = name; show() } })
    b.dataset.who = name
    pick.append(b)
  }
  show()
}
