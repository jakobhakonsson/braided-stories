// The two moving parts of the website: the braid at the top, and the small book you can edit.
// Nothing here is saved or sent.
{
  // -- the braid --
  // Three strands follow the same wave, each a third of a period behind the last. That is all a plait is:
  // every strand goes over one neighbour, then under the other. So the stretches that lie on top take turns,
  // Ingrid, Tomas, Wren, Ingrid ..., and each such stretch is a chapter.
  const WHO = ['Ingrid', 'Tomas', 'Wren']
  const TITLES = ['The late ferry', 'Seven boats', 'What the tide left', 'A dry coat', 'The harbor book', 'Low water', 'Lamps', 'Salt in the lock', 'Nine people', 'The kiosk', 'A name in pencil', 'The far side', 'The other pier', 'The brother', 'High water', 'Four in the harbor', 'Paper boats', 'Landfall']
  const box = document.querySelector('.braid')
  const { PI } = Math
  let who = ''
  let drawnFor = 0

  function draw() {
    const width = box.clientWidth
    if (width === drawnFor) return
    drawnFor = width
    const small = width < 700
    const period = small ? 820 : Math.max(1080, width * 0.8)
    const wide = small ? 50 : Math.min(84, period / 14.5) // of a ribbon
    const high = wide * 1.45 // from the middle of the wave to its top
    const tall = 2 * high + wide + 12
    const long = width + 420 // it moves to the left while you scroll
    const X = (angle) => (angle * period) / (2 * PI)
    // A stretch of a strand, between two places along the wave. `begin` is where its wave starts.
    const line = (begin, from, to) => {
      const steps = Math.ceil((to - from) / 0.08)
      return Array.from({ length: steps + 1 }, (_, i) => {
        const a = from + ((to - from) * i) / steps
        return `${i ? 'L' : 'M'}${(begin + X(a)).toFixed(1)} ${(tall / 2 - high * Math.sin(a)).toFixed(1)}`
      }).join('')
    }
    const path = (d, name, stroke) => `<path class="${name}" d="${d}" stroke-width="${stroke}"/>`
    let under = '', over = '', words = '', defs = ''
    WHO.forEach((name, i) => {
      under += path(line(X((i * PI) / 3 - (i % 2) * PI) - period, 0, 2 * PI * (long / period + 2)), name, wide)
    })
    // Chapter n lies on top around the crossing at a sixth of a turn, on the upper side when n is even.
    for (let n = -2; X((n * PI) / 3) < long + period; n++) {
      const name = WHO[((n % 3) + 3) % 3]
      const turn = n % 2 ? PI : 0
      const begin = X((n * PI) / 3 - turn)
      const at = turn + PI / 6
      over += path(line(begin, at - 0.5, at + 0.5), 'ground', wide + (small ? 10 : 16)) + path(line(begin, at - 0.62, at + 0.62), name, wide)
      const title = TITLES[n]
      if (!title) continue
      defs += `<path id="c${n}" d="${line(begin, turn - PI / 6, turn + (5 * PI) / 6)}"/>`
      words += `<text class="${name}" font-size="${wide * 0.38}" dy="${wide * 0.13}" text-anchor="middle"><textPath href="#c${n}" startOffset="50%">${n + 1}  ${title}</textPath></text>`
    }
    box.style.setProperty('--tall', tall + 'px')
    box.innerHTML = `<svg width="${long}" height="${tall}" aria-hidden="true"><defs>${defs}</defs>${under}${over}${words}</svg>`
    follow(who)
  }
  function follow(name) {
    who = name
    for (const e of box.querySelectorAll('path[class]:not(.ground), text')) e.classList.toggle('away', !!who && !e.classList.contains(who))
    for (const b of document.querySelectorAll('.follow button')) b.setAttribute('aria-pressed', b.dataset.who === who)
  }
  document.querySelector('.follow').addEventListener('click', (e) => {
    const button = e.target.closest('button')
    if (button) follow(button.dataset.who)
  })
  draw()
  new ResizeObserver(draw).observe(box)
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
    addEventListener('scroll', () => {
      const svg = box.firstElementChild
      if (scrollY < 1200) svg.style.transform = `translateX(${-Math.min(400, scrollY * 0.4)}px)`
    }, { passive: true })

  // -- the small book --
  // As in Braid itself: the chapters are kept once, and a page is only a question about that list.
  let chapters = [
    { id: 1, who: 'Ingrid', title: 'The late ferry', text: 'The ferry was late, which meant the ferry was not coming. Everyone on the pier knew it, and nobody wanted to be the first to pick up their bags.' },
    { id: 2, who: 'Tomas', title: 'Seven boats', text: 'Tomas wrote seven in the harbor book, looked out of the window, and crossed it out.' },
    { id: 3, who: 'Wren', title: 'What the tide left', text: 'The tide had left a shoe, a rope and a name board. Wren took the name board home.' },
    { id: 4, who: 'Ingrid', title: 'A dry coat', text: 'It was the coat she kept coming back to. A man does not stand an hour in the rain and stay dry.' },
  ]
  const DARK = { Ingrid: '#2a5cad', Tomas: '#7a5c00', Wren: '#4d648c' }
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
    title.style.setProperty('--dark', DARK[chapter.who])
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
