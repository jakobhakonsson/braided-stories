// The chart in the Characters tab: a column per character, a dot per chapter, and lines
// drawn by hand between chapters that belong together. A line is stored as two chapter
// ids, not as two places in the chart, so it follows its chapters wherever they move.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { accent } from './colours'
import { store, type Chapter, type Link } from './api'
import { useApp, type ChartSort } from './context'
import { CHART_ZOOMS } from './format'
import { EmptyPage } from './EmptyPage'
import { OrderMenu } from './OrderMenu'
import { Icon } from './ui'
import { chaptersIn } from './views'

const OPEN = 420 // pixels: a character's card, at any zoom
/** Shrinks slower than the rest, so that names fit for longer. */
const columnAt = (z: number) => 44 + 128 * z
/**
 * How large everything is at a zoom. Not one scale for all of it: far out, names stay readable
 * and dots stay large enough to hit, while the distances go on shrinking.
 */
function sizes(z: number, byBook: boolean) {
  const row = (byBook ? 60 : 68) * z,
    dot = Math.max(7, Math.round(28 * z)),
    column = columnAt(z),
    portrait = Math.max(24, 80 * z)
  return {
    ROW: row,
    DOT: dot,
    COLUMN: column,
    PORTRAIT: portrait,
    ADD: Math.max(column, 110), // the button for one more character has to fit its words
    HEAD: portrait + 68, // with the name below it
    STEP: Math.max(row, dot / 2 + 20), // from the last chapter of a column to the button for the next
    SIDE: byBook ? 56 : 0, // room for the numbers, and the same on the right to stay centred
  }
}
type Point = { x: number; y: number }
/** `row` counts within the character. */
type Spot = Point & { chapter: Chapter; column: number; row: number; name: string }

/** The curve between two dots, and its middle, where the note goes. */
function curve(a: Point, b: Point, z: number) {
  if (a.x > b.x) [a, b] = [b, a]
  const across = b.x - a.x
  if (!across)
    return {
      d: `M${a.x},${a.y} C${a.x + 64 * z},${a.y} ${b.x + 64 * z},${b.y} ${b.x},${b.y}`,
      middle: { x: a.x + 48 * z, y: (a.y + b.y) / 2 },
    }
  const sag = a.y === b.y && across > 1.8 * columnAt(z) ? 36 * z : 0 // pass below the dots in between
  return {
    d: `M${a.x},${a.y} C${a.x + across / 2},${a.y + sag} ${b.x - across / 2},${b.y + sag} ${b.x},${b.y}`,
    middle: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + sag * 0.75 },
  }
}

/** From a chapter to the next one in the book: down out of the first dot, and into the second from above. */
function step(a: Point, b: Point) {
  const bend = (b.y - a.y) * 0.9
  return `M${a.x},${a.y} C${a.x},${a.y + bend} ${b.x},${b.y - bend} ${b.x},${b.y}`
}

/** `path` as a style moves smoothly to a new shape; as an attribute it would jump. */
const path = (d: string) => ({ d, style: { d: `path("${d}")` } as any })

const SORTS: [ChartSort, string][] = [
  ['custom', 'Custom'],
  ['first', 'First appearance'],
]

export function Chart({
  heading,
  openId,
  add,
  openChapter,
}: {
  heading: (id: string) => React.ReactNode
  /** The character whose heading is open, so wider. */ openId: string | null
  /** The button for one more character. It stands beside the last one. */
  add: React.ReactNode
  openChapter: (id: string, aside: boolean) => void
}) {
  const {
    overview,
    order,
    places,
    act,
    toast,
    undoable,
    createChapter,
    chartBy,
    setChartBy,
    chartSteps,
    setChartSteps,
    chartSort,
    setChartSort,
    chartOrder,
    setChartOrder,
    chartZoom,
    setChartZoom,
    chart,
  } = useApp()
  const box = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<{ from: string; to: Point; over: string | null } | null>(null)
  /** The character being dragged: how far, and the place it would get. */
  const [carried, setCarried] = useState<{ id: string; by: number; to: number } | null>(null)
  const [dot, setDot] = useState<string | null>(null) // pointed at
  const [line, setLine] = useState<string | null>(null) // pointed at
  const [editing, setEditing] = useState<string | null>(null)

  const loose = chaptersIn({ kind: 'book' }, overview, order)
    .concat(overview.chapters.filter((c) => !order.chapterIds.includes(c.id)))
    .filter((c) => !c.characterId)
  const byBook = chartBy === 'book'
  const inBook = new Map(order.chapterIds.map((id, i) => [id, i]))
  // What to sort by, the smallest first. Among equals, the order in which they were added stays.
  // By character always shows your own order; it is the same one in both views.
  const custom = !byBook || chartSort === 'custom'
  const rank = (id: string) => {
    if (custom) return chartOrder.includes(id) ? chartOrder.indexOf(id) : Infinity
    return Math.min(Infinity, ...overview.chapters.flatMap((c) => (c.characterId === id ? (inBook.get(c.id) ?? []) : [])))
  }
  const characters = overview.characters
    .map((c) => ({ c, at: rank(c.id) }))
    .sort((a, b) => (a.at === b.at ? 0 : a.at - b.at)) // Infinity minus itself is not a number
    .map(({ c }) => c)
  const columns = [
    ...characters.map((c) => ({
      id: c.id as string | null,
      name: c.name,
      colour: c.colour,
      chapters: chaptersIn({ kind: 'character', id: c.id }, overview, order),
    })),
    ...(loose.length && overview.characters.length
      ? [{ id: null, name: 'No character', colour: 'var(--soft)', chapters: loose }]
      : []),
  ]
  // By character, each column counts its own chapters. By book, a row is a place in the book, so
  // you see who is away for long; what is not in the book has an area of its own below that.
  const size = sizes(chartZoom, byBook)
  const { ROW, DOT, COLUMN, ADD, SIDE } = size
  const looseAt = (row: number) => inBook.size * row + 60 // where that area starts
  const LOOSE = looseAt(ROW)
  const widths = columns.map((c) =>
    c.id && c.id === openId ? Math.max(280, Math.min(OPEN, (box.current?.clientWidth ?? OPEN) - 24)) : COLUMN,
  )
  // The button for one more character stands right after the last one. Chapters without a character come after it.
  const sum = (all: number[]) => all.reduce((a, b) => a + b, 0)
  const people = overview.characters.length
  const addAt = SIDE + sum(widths.slice(0, people))
  const gap = columns.length > people ? ADD : 0
  const x = (column: number) => SIDE + sum(widths.slice(0, column)) + (column >= people ? gap : 0) + widths[column] / 2
  const spots = new Map<string, Spot>()
  columns.forEach((c, column) => {
    let below = 0
    c.chapters.forEach((chapter, row) => {
      const at = inBook.get(chapter.id)
      const y = !byBook ? (row + 0.5) * ROW : at !== undefined ? (at + 0.5) * ROW : LOOSE + (below++ + 0.5) * ROW
      spots.set(chapter.id, { chapter, column, row, name: c.name, x: x(column), y })
    })
  })
  /** Where the next chapter of a column would go. */
  const endOf = (c: (typeof columns)[number], { ROW, STEP }: typeof size) =>
    byBook
      ? looseAt(ROW) + (c.chapters.filter((chapter) => !inBook.has(chapter.id)).length - 0.5) * ROW + STEP
      : (c.chapters.length - 0.5) * ROW + STEP
  const heightAt = (s: typeof size) => Math.max(0, ...columns.map((c) => endOf(c, s))) + Math.max(s.ROW / 2, 18)
  const spines = columns.flatMap((c, column) => {
    const ys = c.chapters.filter((chapter) => !byBook || inBook.has(chapter.id)).map((chapter) => spots.get(chapter.id)!.y)
    return ys.length > 1 ? [{ key: c.id ?? '', colour: c.colour, x: x(column), from: ys[0], to: ys[ys.length - 1] }] : []
  })
  // Two chapters in a row by the same character are on their own line already.
  const steps =
    byBook && chartSteps
      ? order.chapterIds.slice(1).flatMap((id, i) => {
          const a = spots.get(order.chapterIds[i]),
            b = spots.get(id)
          return a && b && a.column !== b.column ? [{ a, b, id: `step-${id}` }] : []
        })
      : []
  const width = 2 * SIDE + sum(widths) + gap
  const height = heightAt(size)

  // -- zoom ----------------------------------------------------------------
  const held = useRef<{ x: number; y: number; across: number; down: number } | 'start' | null>(null)
  const settle = useRef(0)
  chart.current = {
    fit: () => {
      const { offsetWidth, offsetHeight } = box.current! // as if there were no scroll bars: there will not be
      for (let z = 1; z > CHART_ZOOMS[0]; z -= 0.01) {
        const s = sizes(z, byBook)
        const wide = 64 + 2 * s.SIDE + columns.length * s.COLUMN + (gap ? s.ADD : 140) // the margins in styles.css
        if (wide <= offsetWidth && 30 + s.HEAD + heightAt(s) + 40 <= offsetHeight) return z
      }
      return CHART_ZOOMS[0]
    },
    hold: (point) => {
      if (!box.current || !body.current) return
      if (point === null) box.current.scrollTo(0, 0)
      const view = box.current.getBoundingClientRect(),
        r = body.current.getBoundingClientRect()
      const { x, y } = point ?? { x: view.x + view.width / 2, y: view.y + view.height / 2 }
      held.current = point === null ? 'start' : { x, y, across: (x - r.x - SIDE) / COLUMN, down: (y - r.y) / ROW } // in columns and rows
      box.current.dataset.zooming = '' // no smooth moves now: every turn of the wheel would run after the last
      clearTimeout(settle.current)
      settle.current = window.setTimeout(() => delete box.current?.dataset.zooming, 200)
    },
  }
  useEffect(
    () => () => {
      chart.current = null
    },
    [],
  )
  const wheel = useRef<(e: WheelEvent) => void>(null!)
  wheel.current = (e) => {
    if (!e.ctrlKey) return
    e.preventDefault() // or the chart scrolls as well
    chart.current?.hold({ x: e.clientX, y: e.clientY })
    setChartZoom(chartZoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))
  }
  const hasChart = columns.length > 0
  useEffect(() => {
    // Not React's onWheel: that one may not prevent the scrolling.
    const at = box.current,
      turn = (e: WheelEvent) => wheel.current(e)
    at?.addEventListener('wheel', turn, { passive: false })
    return () => at?.removeEventListener('wheel', turn)
  }, [hasChart])
  useLayoutEffect(() => {
    const at = held.current
    held.current = null
    if (!at || !box.current || !body.current) return
    if (at === 'start') {
      box.current.scrollTo(0, 0)
      return // nothing: newer Chromium answers scrollTo with a promise, which React would take for a clean-up
    }
    const r = body.current.getBoundingClientRect()
    box.current.scrollBy(r.x + SIDE + at.across * COLUMN - at.x, r.y + at.down * ROW - at.y)
  }, [chartZoom])
  const links = overview.links.flatMap((link) => {
    const a = spots.get(link.a),
      b = spots.get(link.b)
    return a && b ? [{ link, a, b, ...curve(a, b, chartZoom) }] : []
  })

  const connect = (from: string, to: string) => {
    const a = spots.get(from),
      b = spots.get(to)
    if (!a || !b || from === to) return
    if (a.column === b.column) return toast('Lines go between chapters of different characters')
    void act(async () => setEditing(await store.createLink(from, to)))
  }

  /** A click opens the chapter. A drag draws a line. */
  const press = (e: React.PointerEvent, from: string) => {
    if (e.button !== 0) return
    e.preventDefault()
    const start = { x: e.clientX, y: e.clientY }
    let at = start,
      drawing = false
    const under = () => document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-dot]')?.dataset.dot ?? null
    const draw = () => {
      const r = body.current!.getBoundingClientRect()
      setDraft({ from, to: { x: at.x - r.left, y: at.y - r.top }, over: under() })
    }
    const move = (ev: PointerEvent) => {
      at = { x: ev.clientX, y: ev.clientY }
      if (!drawing && Math.hypot(at.x - start.x, at.y - start.y) > 5) {
        drawing = true
        setDot(null)
        setEditing(null)
      }
      if (drawing) draw()
    }
    // Near an edge, scroll, so a line can reach a dot that is out of sight.
    const timer = setInterval(() => {
      if (!drawing || !box.current) return
      const r = box.current.getBoundingClientRect(),
        edge = 40
      const x = at.x < r.left + edge ? -12 : at.x > r.right - edge ? 12 : 0
      const y =
        at.y < body.current!.previousElementSibling!.getBoundingClientRect().bottom ? -12 : at.y > r.bottom - edge ? 12 : 0
      if (x || y) {
        box.current.scrollBy(x, y)
        draw()
      }
    }, 16)
    const stop = () => {
      clearInterval(timer)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('keydown', key, true)
      setDraft(null)
    }
    const up = (ev: PointerEvent) => {
      at = { x: ev.clientX, y: ev.clientY }
      const to = under()
      stop()
      if (!drawing) openChapter(from, ev.ctrlKey)
      else if (to) connect(from, to)
    }
    const key = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation()
        stop()
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('keydown', key, true)
  }

  // -- a character's place ---------------------------------------------------
  /** `to` counts the places between the characters, as they are now. */
  const moveCharacter = (id: string, to: number) => {
    const ids = characters.map((c) => c.id),
      at = ids.indexOf(id)
    if (to < 0 || to > ids.length || to === at || to === at + 1) return
    const next = ids.filter((other) => other !== id)
    next.splice(to > at ? to - 1 : to, 0, id)
    const before = chartOrder
    setChartOrder(next)
    undoable(`Moved ${characters[at].name}`, async () => setChartOrder(before), true)
  }
  /** A click opens the character. A drag carries the heading along; nothing else moves until you let go. */
  const pressHead = (e: React.PointerEvent<HTMLElement>, id: string) => {
    if (!custom || e.button !== 0 || e.ctrlKey || !(e.target as Element).closest('button.person')) return
    const start = e.clientX,
      left = () => body.current!.getBoundingClientRect().left,
      from = start - left()
    let at = start,
      moving = false
    const show = () => {
      const across = at - left()
      const to = characters.filter((_, i) => x(i) < across).length
      setCarried({ id, by: across - from, to })
      return to
    }
    const move = (ev: PointerEvent) => {
      at = ev.clientX
      if (!moving && Math.abs(at - start) > 5) moving = true
      if (moving) show()
    }
    const timer = setInterval(() => {
      if (!moving || !box.current) return
      const r = box.current.getBoundingClientRect()
      const pull = at < r.left + 40 ? -12 : at > r.right - 40 ? 12 : 0
      if (!pull) return
      box.current.scrollBy(pull, 0)
      show()
    }, 16)
    const stop = () => {
      clearInterval(timer)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', stop)
      window.removeEventListener('keydown', key, true)
      setCarried(null)
    }
    const up = (ev: PointerEvent) => {
      at = ev.clientX
      const to = moving ? show() : null
      stop()
      if (to === null) return
      // The browser makes a click of it when you let go over the same heading. That must not open it.
      const swallow = (click: Event) => click.stopPropagation()
      window.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', swallow, true))
      moveCharacter(id, to)
    }
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !moving) return
      ev.stopPropagation()
      moving = false
      stop()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', stop)
    window.addEventListener('keydown', key, true)
  }
  const refocus = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (refocus.current) box.current?.querySelector<HTMLElement>(`[data-person="${refocus.current}"]`)?.focus()
    refocus.current = null
  }, [chartOrder])
  const keysHead = (e: React.KeyboardEvent, id: string) => {
    if (!custom || !e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    if (!(e.target as Element).closest('button.person')) return
    e.preventDefault()
    const at = characters.findIndex((c) => c.id === id)
    refocus.current = id // moving an element takes the focus from it
    moveCharacter(id, e.key === 'ArrowLeft' ? at - 1 : at + 2)
  }
  const landing = carried && ![0, 1].includes(carried.to - characters.findIndex((c) => c.id === carried.id))
  const landingAt = carried ? SIDE + sum(widths.slice(0, carried.to)) : 0

  const shownLine = links.find((l) => l.link.id === line && l.link.id !== editing)
  const edited = links.find((l) => l.link.id === editing)
  const shownDot = dot && !draft ? spots.get(dot) : undefined
  const near = new Set(links.filter((l) => l.link.id === (line ?? editing)).flatMap((l) => [l.a.chapter.id, l.b.chapter.id]))
  const from = draft && spots.get(draft.from)
  const target = draft?.over ? spots.get(draft.over) : undefined

  return (
    <>
      <div className="chart-bar" hidden={!columns.length}>
        <div className="switch" role="group" aria-label="Rows">
          <button
            type="button"
            aria-pressed={!byBook}
            title="Each character’s own chapters, from the first to the last"
            onClick={() => setChartBy('character')}
          >
            By character
          </button>
          <button
            type="button"
            aria-pressed={byBook}
            title="A row for every place in the book"
            onClick={() => setChartBy('book')}
          >
            By book order
          </button>
        </div>
        {byBook && (
          <button
            type="button"
            className="steps-button"
            aria-pressed={chartSteps}
            title="A line from each chapter to the next one in the book"
            onClick={() => setChartSteps(!chartSteps)}
          >
            <Icon name="steps" />
            Reading order
          </button>
        )}
        {byBook && (
          <label
            className="sort-by"
            title="The order of the characters. In Custom, drag a character left or right, or press Alt+Left or Alt+Right."
          >
            <Icon name="sort" />
            Sort by
            <select value={chartSort} onChange={(e) => setChartSort(e.target.value as ChartSort)}>
              {SORTS.map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {overview.orders.length > 1 && <OrderMenu />}
      </div>
      <div
        className={`chart ${draft ? 'drawing' : ''} ${gap ? 'whole' : ''} ${steps.length ? 'stepping' : ''}`}
        ref={box}
        style={
          {
            '--dot': `${DOT}px`,
            '--around': `${Math.max(0, Math.min(8, (ROW - DOT) / 2))}px`,
            '--portrait': `${size.PORTRAIT}px`,
            '--name': `${Math.max(11, Math.min(14, 14 * chartZoom))}px`,
            '--pad': `${Math.max(1, Math.min(8, 8 * chartZoom))}px`,
          } as any
        }
      >
        {!columns.length ? (
          <EmptyPage
            page="characters"
            title="Who are your POV characters?"
            text="Add a character, and Braid shows their chapters here."
          >
            {add}
          </EmptyPage>
        ) : (
          <div className="canvas" style={{ width }}>
            <div className="heads" style={{ paddingLeft: SIDE }}>
              {columns.map((c, i) => (
                <div
                  key={c.id ?? ''}
                  className={`head ${c.id && c.id === openId ? 'open' : ''} ${custom && c.id ? 'movable' : ''} ${carried?.id === c.id && c.id ? 'carried' : ''}`}
                  style={{
                    width: widths[i],
                    marginLeft: c.id ? 0 : gap,
                    ...accent(c.colour),
                    ...(carried && carried.id === c.id && { transform: `translateX(${carried.by}px)` }),
                  }}
                  onPointerDown={(e) => c.id && pressHead(e, c.id)}
                  onKeyDown={(e) => c.id && keysHead(e, c.id)}
                  onDragStart={(e) => e.preventDefault()} // the browser's own drag, of the picture
                >
                  {c.id ? (
                    heading(c.id)
                  ) : (
                    <span className="person">
                      <b>{c.name}</b>
                    </span>
                  )}
                </div>
              ))}
              {landing && <div className="landing" style={{ left: landingAt }} />}
              <div className="add-next" style={{ left: addAt, width: ADD }}>
                {add}
              </div>
            </div>
            <div className="body" ref={body} style={{ height }}>
              <svg width={width} height={height}>
                {byBook &&
                  order.chapterIds.map((id, i) => (
                    <path
                      key={id}
                      className="rule"
                      {...path(`M${SIDE},${(i + 0.5) * ROW} L${width - SIDE},${(i + 0.5) * ROW}`)}
                    />
                  ))}
                {landing && <path className="landing-line" d={`M${landingAt},0 L${landingAt},${height}`} />}
                {steps.map(({ a, b, id }) => (
                  <g key={id} className={`step ${dot === a.chapter.id || dot === b.chapter.id ? 'lit' : ''}`}>
                    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={a.x} x2={b.x} y1={0} y2={0}>
                      {[a, b].map((s, i) => (
                        <stop
                          key={i}
                          offset={i}
                          style={{ ...accent(columns[s.column].colour), stopColor: 'var(--accent-line, var(--soft))' }}
                        />
                      ))}
                    </linearGradient>
                    <path {...path(step(a, b))} stroke={`url(#${id})`} />
                  </g>
                ))}
                {spines.map((s) => (
                  <g key={s.key} style={accent(s.colour)}>
                    <path className="spine" {...path(`M${s.x},${s.from} L${s.x},${s.to}`)} />
                  </g>
                ))}
                {links.map(({ link, a, b, d }) => (
                  <g
                    key={link.id}
                    data-link={link.id}
                    tabIndex={0}
                    role="button"
                    className={`link ${[line, editing].includes(link.id) || dot === link.a || dot === link.b ? 'lit' : ''}`}
                    aria-label={`${places.get(link.a)!.label} is connected to ${places.get(link.b)!.label}. ${link.note}`}
                    onPointerEnter={() => setLine(link.id)}
                    onPointerLeave={() => setLine(null)}
                    onFocus={() => setLine(link.id)}
                    onBlur={() => setLine(null)}
                    onClick={() => setEditing(link.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setEditing(link.id)
                      }
                    }}
                  >
                    <path className="wide" {...path(d)} />
                    <path {...path(d)} />
                  </g>
                ))}
                {draft && from && <path className="draft" d={curve(from, target ?? draft.to, chartZoom).d} />}
              </svg>
              {byBook &&
                order.chapterIds.map((id, i) => (
                  <span
                    key={id}
                    hidden={i % Math.ceil(15 / ROW) > 0}
                    className="place"
                    style={{ top: i * ROW, lineHeight: `${ROW}px` }}
                  >
                    {i + 1}
                  </span>
                ))}
              {byBook && (
                <h3 className="loose-title" style={{ top: LOOSE - 36, width }}>
                  Not in the book
                </h3>
              )}
              {columns.map((c) =>
                c.chapters.map((chapter, row) => (
                  <button
                    key={chapter.id}
                    type="button"
                    data-dot={chapter.id}
                    className={`dot ${order.chapterIds.includes(chapter.id) ? '' : 'hollow'} ${near.has(chapter.id) || draft?.from === chapter.id || draft?.over === chapter.id ? 'lit' : ''}`}
                    style={
                      {
                        ...accent(c.colour),
                        left: spots.get(chapter.id)!.x - DOT / 2,
                        top: spots.get(chapter.id)!.y - DOT / 2,
                      } as any
                    }
                    aria-label={`${c.name}, chapter ${row + 1}. ${places.get(chapter.id)!.note}`}
                    onPointerDown={(e) => press(e, chapter.id)}
                    onClick={(e) => {
                      if (e.detail === 0) openChapter(chapter.id, e.ctrlKey) /* from the keyboard */
                    }}
                    onPointerEnter={() => setDot(chapter.id)}
                    onPointerLeave={() => setDot(null)}
                    onFocus={() => setDot(chapter.id)}
                    onBlur={() => setDot(null)}
                  >
                    {DOT >= 18 && row + 1}
                  </button>
                )),
              )}
              {columns.map(
                (c, i) =>
                  c.id && (
                    <button
                      key={c.id}
                      type="button"
                      className="icon-button more"
                      title={`New chapter for ${c.name}`}
                      aria-label={`New chapter for ${c.name}`}
                      style={{ left: x(i) - 14, top: endOf(c, size) - 14 }}
                      onClick={() => createChapter({ characterId: c.id, placed: false })}
                    >
                      <Icon name="plus" />
                    </button>
                  ),
              )}
              {shownDot && (
                <div className="tip" style={{ left: shownDot.x + DOT / 2 + 8, top: shownDot.y }}>
                  <b>{places.get(shownDot.chapter.id)!.label}</b>
                  {places.get(shownDot.chapter.id)!.note && <span>{places.get(shownDot.chapter.id)!.note}</span>}
                  <small>
                    {order.chapterIds.includes(shownDot.chapter.id)
                      ? `Chapter ${order.chapterIds.indexOf(shownDot.chapter.id) + 1} in the book`
                      : 'Not in the book'}
                  </small>
                </div>
              )}
              {shownLine && !draft && (
                <div className="tip note" style={{ left: shownLine.middle.x, top: shownLine.middle.y }}>
                  {shownLine.link.note || <em>No note yet. Click to write one.</em>}
                </div>
              )}
              {edited && (
                <NoteEditor
                  key={edited.link.id}
                  link={edited.link}
                  title={`${edited.a.name} ${edited.a.row + 1} and ${edited.b.name} ${edited.b.row + 1}`}
                  left={Math.max(8, Math.min(edited.middle.x - 130, width - 268))}
                  top={edited.middle.y + 14}
                  close={() => setEditing(null)}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </>
  )
}

function NoteEditor({
  link,
  title,
  left,
  top,
  close,
}: {
  link: Link
  title: string
  left: number
  top: number
  close: () => void
}) {
  const { act, keep, toast } = useApp()
  const [note, setNote] = useState(link.note)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current!.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    box.current!.querySelector('textarea')!.focus()
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close()
    }
    window.addEventListener('pointerdown', outside, true)
    return () => window.removeEventListener('pointerdown', outside, true)
  }, [])
  const remove = () => {
    close()
    void act(async () => {
      await store.deleteLink(link.id)
      toast(
        'Line removed',
        () =>
          void act(async () => {
            await store.createLink(link.a, link.b, note)
            toast('The line is back')
          }),
      )
    })
  }
  return (
    <div className="note-editor" ref={box} role="dialog" aria-label={`Note on the line between ${title}`} style={{ left, top }}>
      <small>{title}</small>
      <textarea
        value={note}
        rows={2}
        placeholder="What connects them?"
        aria-label="Note"
        onChange={(e) => {
          setNote(e.target.value)
          const next = e.target.value
          keep(
            `note ${link.id}`,
            () => store.setLinkNote(link.id, next),
            (o) => ({ ...o, links: o.links.map((l) => (l.id === link.id ? { ...l, note: next } : l)) }),
          )
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
            e.preventDefault()
            e.stopPropagation()
            close()
          }
        }}
      />
      <div>
        <button type="button" className="remove" onClick={remove}>
          <Icon name="bin" />
          Delete line
        </button>
        <button type="button" className="primary" onClick={close}>
          Done
        </button>
      </div>
    </div>
  )
}
