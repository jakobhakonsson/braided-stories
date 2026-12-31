// The window with a project open. App holds everything the parts of the screen share: the lists of
// chapters and characters, what each half of the screen shows, and what is selected. It passes that
// on through `useApp()` (context.ts), so the parts never have to know about each other.
//
// The pattern, everywhere: change something in the store, then ask for the lists again (`act`).
// The screen is always drawn from those lists, so it cannot disagree with what is stored.
// The text itself is the exception: it lives in the editors, and hub.ts saves it.
//
// From top to bottom: the state, doing things, comments, splitting and joining, what the other
// parts may use (`api`), what the menus can ask for (`commands`), and at the end the page itself.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Editor, JSONContent } from '@tiptap/react'
import { bridge, store, type Character, type Overview, type Rearranged } from './api'
import { drawComments, markForComment } from './comments'
import { schema } from './editing'
import { blockAt, flatten } from './proofText'
import { AppContext, type App as AppApi, type ChartHandle, type ChartSort } from './context'
import {
  editorFor,
  load,
  lock,
  openEditors,
  saveAll,
  saveField,
  saveNow,
  setEditListener,
  setWordsListener,
  submitComments,
  show as showText,
} from './hub'
import { BinDialog, DeleteCharacterDialog, VersionsDialog } from './Dialogs'
import { ExportDialog } from './ExportDialog'
import { FindBar, type Finding } from './FindBar'
import { ImportDialog } from './ImportDialog'
import type { ImportFile } from './importing'
import { MenuBar, TopStrip, useDark } from './MenuBar'
import { Pane, type Hold, type PaneHandle } from './Pane'
import { useLists } from './lists'
import { Sidebar } from './Sidebar'
import { CHART_ZOOMS, clampChartZoom, clampZoom, pageStyle, stepZoom } from './format'
import { SplitDialog } from './SplitDialog'
import { allChapterLines, cut, join } from './splitting'
import { StatusBar } from './StatusBar'
import { SuggestionBar } from './SuggestionBar'
import { readProof, TakeProof, type Proof } from './TakeProof'
import { correct, spellingChanged, wordAt } from './spelling'
import { useSuggestions } from './useSuggestions'
import { Toolbar } from './Toolbar'
import { Icon, IconButton } from './ui'
import { Saved, type SavedNote } from './Saved'
import { Beginning } from './Beginning'
import { Scissors, type Cut } from './Scissors'
import { SelectionBar } from './SelectionBar'
import { useSelection } from './selection'
import { chaptersIn, exists, unplaced, places as namePlaces, type View } from './views'

// What one half of the screen shows. `current` is the chapter you are at in it.
type PaneState = { key: number; view: View; current: string | null }
let paneKeys = 0
const pane = (view: View): PaneState => ({ key: ++paneKeys, view, current: view.kind === 'chapter' ? view.id : null })

export function App({ initial, settings }: { initial: Overview; settings: Record<string, any> }) {
  // What is stored
  const [overview, setOverview] = useState(initial)
  const [orderId, setOrderId] = useState<string>(settings.order)
  // What is on screen: one pane, or two side by side
  const [panes, setPanes] = useState<PaneState[]>(() => {
    const saved = ((settings.panes ?? []) as View[]).filter((v) => exists(v, initial)).map(pane)
    if (saved.length) return saved
    const first = initial.orders[0].chapterIds[0] ?? initial.chapters[0]?.id
    return [pane(initial.chapters.length === 1 && first ? { kind: 'chapter', id: first } : { kind: 'book' })]
  })
  const [focusedKey, setFocusedKey] = useState(panes[0].key)
  const [sidebar, setSidebar] = useState<boolean>(settings.sidebar)
  const lists = useLists(settings.lists)
  const [fullScreen, setFullScreen] = useState(false)
  const [dialog, setDialog] = useState<'versions' | 'bin' | 'export' | null>(null)
  const [importing, setImporting] = useState<{ files: ImportFile[]; placed: boolean } | null>(null)
  const [exportView, setExportView] = useState<View>({ kind: 'book' })
  const [forProof, setForProof] = useState(false) // the export dialog, opened to send a text to a proofreader
  const [proof, setProof] = useState<Proof | null>(null)
  const exportSettings = useRef(settings.export)
  const [finding, setFinding] = useState<Finding | null>(null)
  const [toastState, setToast] = useState<{ text: string; undo?: () => void } | null>(null)
  const active = useRef<Editor | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null) // the same one, for the toolbar
  const chart = useRef<ChartHandle | null>(null)
  const [chartZoom, setChartZoomState] = useState<number>(clampChartZoom(settings.chartZoom ?? 1))
  const showChartAt = (z: number) => {
    const next = clampChartZoom(z)
    setChartZoomState(next)
    void bridge.setSetting('chartZoom', next)
  }
  const [zoom, setZoomState] = useState<number>(clampZoom(settings.zoom ?? 1))
  const [pageTheme, setPageTheme] = useState<'light' | 'dark' | null>(settings.page ?? null) // null: same as the rest of the app
  const appIsDark = useDark()
  const pageIsDark = pageTheme ? pageTheme === 'dark' : appIsDark
  const setPageDark = (dark: boolean) => {
    const next = dark ? 'dark' : 'light'
    setPageTheme(next)
    void bridge.setSetting('page', next)
  }
  const handles = useRef(new Map<number, PaneHandle>())
  const [chartBy, setChartBy] = useState<'character' | 'book'>(settings.chartBy === 'book' ? 'book' : 'character')
  const [chartSteps, setChartSteps] = useState(settings.chartSteps !== false)
  // Until 0.22.1 this was yes or no, in `chartSorted`.
  const [chartSort, setChartSort] = useState<ChartSort>(settings.chartSort ?? (settings.chartSorted ? 'first' : 'custom'))
  const [chartOrder, setChartOrder] = useState<string[]>(settings.chartOrder ?? [])

  const order = overview.orders.find((o) => o.id === orderId) ?? overview.orders[0]
  const byId = useMemo(() => new Map(overview.chapters.map((c) => [c.id, c])), [overview])
  const selection = useSelection((id) => byId.has(id))
  const [cutting, setCutting] = useState(false)
  // For someone new: the question at the start of a project, and explanations that open once
  const [beginning, setBeginning] = useState(settings.starting === true)
  const [explained, setExplained] = useState<string[]>(settings.explained ?? [])
  const [hasImported, setHasImported] = useState(false)
  const begin = () => {
    setBeginning(false)
    void bridge.setSetting('starting', false)
  }
  const [savedNote, setSavedNote] = useState<SavedNote | null>(null)
  const failures = useRef(0) // counted, so that Ctrl+S does not say "saved" when something else just went wrong
  const [filter, setFilter] = useState<(string | null)[]>([])
  const places = useMemo(() => namePlaces(overview, order), [overview, order])
  const nameOf = (id: string) => places.get(id)?.label ?? 'Untitled'
  const focused = panes.find((p) => p.key === focusedKey) ?? panes[0]
  const chapter = focused.current ? byId.get(focused.current) : undefined

  // -- doing things --------------------------------------------------------
  const toast = useCallback((text: string, undo?: () => void) => setToast({ text, undo }), [])
  useEffect(() => {
    if (!toastState) return
    const t = setTimeout(() => setToast(null), toastState.undo ? 8000 : Math.max(3000, toastState.text.length * 70))
    return () => clearTimeout(t)
  }, [toastState])

  /** Do something to the store, say so if it fails, and get the lists again. */
  const act = useCallback(
    async (work: () => Promise<unknown>) => {
      try {
        await work()
      } catch (error: any) {
        failures.current++
        toast('That did not work: ' + String(error?.message ?? error).replace(/^.*Error: /, ''))
      }
      await refresh()
    },
    [toast],
  )
  // What you type in a title or description shows at once, and stays while the disk refuses it.
  const waiting = useRef(new Map<string, (o: Overview) => Overview>())
  const refresh = useCallback(async () => {
    const stored = await store.overview()
    setOverview([...waiting.current.values()].reduce((o, change) => change(o), stored))
  }, [])
  const keep: AppApi['keep'] = useCallback((key, work, change) => {
    waiting.current.set(key, change)
    setOverview(change)
    saveField(key, work, () => {
      if (waiting.current.get(key) === change) waiting.current.delete(key)
      void refresh()
    })
  }, [])
  // Splitting and joining change two texts at once, which no editor can undo by itself. So right
  // after it Ctrl+Z does what the button in the message does, until you type something.
  const undoKeys = useRef<(() => void)[]>([]) // the last one first out, so several cuts can be taken back
  const undoable = (text: string, undo: () => Promise<unknown>, key = false) => {
    const run = () => {
      undoKeys.current.pop()
      setToast(null)
      void act(undo)
    }
    undoKeys.current = key ? [...undoKeys.current, run] : []
    toast(text, run)
  }
  useEffect(() => {
    const typed = () => {
      undoKeys.current = []
    }
    const press = (e: KeyboardEvent) => {
      if (
        !undoKeys.current.length ||
        e.repeat ||
        !e.ctrlKey ||
        e.shiftKey ||
        e.altKey ||
        e.key.toLowerCase() !== 'z' ||
        (e.target as Element).matches('input, textarea')
      )
        return
      e.preventDefault()
      e.stopPropagation()
      undoKeys.current.at(-1)!()
    }
    setEditListener(typed)
    window.addEventListener('beforeinput', typed, true)
    window.addEventListener('keydown', press, true)
    return () => {
      window.removeEventListener('beforeinput', typed, true)
      window.removeEventListener('keydown', press, true)
    }
  }, [])

  const change = (key: number, fields: Partial<PaneState>) =>
    setPanes((all) => all.map((p) => (p.key === key ? { ...p, ...fields } : p)))
  const show = (key: number, view: View) => {
    change(key, { view, current: view.kind === 'chapter' ? view.id : null })
    setFinding(null)
  }
  /** Scroll once the document has been drawn with the new chapter in it. */
  const scrollSoon = (key: number, id: string, focus = false, hold?: Hold) =>
    setTimeout(() => handles.current.get(key)?.scrollTo(id, focus, hold), 30)

  const open = (view: View, aside: boolean) => {
    if (!aside) return show(focused.key, view)
    const other = panes.find((p) => p.key !== focused.key)
    if (other) return show(other.key, view)
    setPanes([...panes, pane(view)])
  }
  const goTo = (id: string, aside: boolean) => {
    if (aside) return open({ kind: 'chapter', id }, true)
    // The list shows the book's order, so it opens the book there, ready to read on in either direction.
    if (!order.chapterIds.includes(id)) return show(focused.key, { kind: 'chapter', id })
    if (focused.view.kind === 'book') handles.current.get(focused.key)?.scrollTo(id)
    change(focused.key, { view: { kind: 'book' }, current: id })
  }
  const closePane = (key: number) => {
    const rest = panes.filter((p) => p.key !== key)
    setPanes(rest)
    setFocusedKey(rest[0].key)
  }
  const split = () =>
    panes.length > 1
      ? closePane(panes.find((p) => p.key !== focused.key)!.key)
      : open(
          focused.view.kind === 'book' ? { kind: 'chapter', id: chapter?.id ?? order.chapterIds[0] ?? '' } : { kind: 'book' },
          true,
        )
  const chooseOrder = (id: string) => {
    setOrderId(id)
    void bridge.setSetting('order', id)
  }

  // -- comments ------------------------------------------------------------
  const [activeComment, setActiveComment] = useState<string | null>(null)
  const [draft, setDraft] = useState<AppApi['commenting']['draft']>(null)
  const [showResolved, setShowResolved] = useState(false)
  const [showComments, setShown] = useState<boolean>(settings.comments !== false)
  const setShowComments = (show: boolean) => {
    if (show === showComments) return
    setShown(show)
    void bridge.setSetting('comments', show)
  }
  useEffect(() => {
    const ids = new Set(overview.comments.filter((c) => showComments && (showResolved || !c.resolvedAt)).map((c) => c.id))
    if (draft) ids.add(draft.id)
    drawComments(openEditors(), ids, draft?.id ?? activeComment)
  }, [overview.comments, activeComment, draft, showResolved, showComments])
  // While they are hidden, the toolbar still says how many there are where you are.
  const hiddenComments = showComments
    ? 0
    : overview.comments.filter((c) => c.chapterId === focused.current && !c.resolvedAt).length
  const comment = () => {
    if (!active.current) return toast('Click in the text you want to comment on first')
    const id = markForComment(active.current)
    if (!id) return toast('Select some text to comment on')
    setDraft({ id, editor: active.current })
    setActiveComment(id)
    setShowComments(true) // or you could not see what you write
  }

  // -- splitting and joining -------------------------------------------------
  const [splitting, setSplitting] = useState<{ id: string; doc: JSONContent } | null>(null)
  /** Which chapter, and which of its blocks, is at this place in the window. */
  const textAt = ({ x, y }: { x: number; y: number }) => {
    const box = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-chapter]')
    const id = box?.dataset.chapter
    const editor = id && editorFor(id, box)
    if (!editor) return null
    const pos = editor.view.posAtCoords({ left: x, top: y })?.pos
    return pos !== undefined ? { id, editor, pos, block: editor.state.doc.resolve(pos).index(0) } : null
  }
  /** Saves, changes the store, then shows the result. Typing waits for that moment. */
  const rearrange = async <T,>(ids: string[], work: () => Promise<T>) => {
    const unlock = lock(ids)
    try {
      if (!(await saveAll())) throw new Error('Your latest changes could not be saved first.')
      const before = await work()
      for (const id of ids) showText(id, await store.content(id))
      return before
    } finally {
      unlock()
    }
  }
  const replaceTexts = <T,>(ids: string[], work: () => Promise<T>) => rearrange(ids, work)

  // -- a proofreader's suggestions --------------------------------------------
  const suggesting = useSuggestions({
    overview,
    order: [...order.chapterIds, ...unplaced(overview, order).map((c) => c.id)],
    shownAtStart: settings.suggestions !== false,
    keepShown: (shown) => void bridge.setSetting('suggestions', shown),
    act,
    toast,
    undoable: (...args) => undoable(...args),
    replace: replaceTexts,
    goTo: ({ suggestion, from }) =>
      void (async () => {
        const { root } = handles.current.get(focused.key) ?? {}
        const id = suggestion.chapterId
        const visible = root?.querySelector(`[data-suggestion="${suggestion.id}"]`)?.getBoundingClientRect()
        const frame = root?.getBoundingClientRect()
        if (visible && frame && visible.top > frame.top + 20 && visible.bottom < frame.bottom - 130) return
        // Keep it a little above the middle, clear of the bar at the bottom
        const doc = schema.nodeFromJSON(await load(id))
        const block = doc.resolve(blockAt(flatten(doc), from).pos).index(0)
        if (!chaptersIn(focused.view, overview, order).some((c) => c.id === id)) goTo(id, false)
        scrollSoon(focused.key, id, false, { block, offset: 0, y: (frame ? (frame.top + frame.bottom) / 2 : 300) - 100 })
      })(),
  })
  // Right after taking in a file, the first suggestion is shown
  const [starting, setStarting] = useState(false)
  useEffect(() => {
    if (!starting || !suggesting.open.length) return
    setStarting(false)
    suggesting.step(1)
  }, [starting, suggesting.open.length])
  /** Changes the text of several chapters at once. How they were is kept as an older version of each. */
  const replaceAll: Parameters<typeof FindBar>[0]['onReplaceAll'] = (ids, change) =>
    act(async () => {
      let total = 0
      const before = await rearrange(ids, async () => {
        const changed = []
        for (const id of ids) {
          const { content, count } = await change(await store.content(id))
          total += count
          changed.push({ id, content })
        }
        return store.replaceTexts(changed)
      })
      undoable(
        `Replaced ${total.toLocaleString('en')}${ids.length > 1 ? ` in ${ids.length} chapters` : ''}`,
        () => rearrange(ids, () => store.replaceTexts(before)),
        true,
      )
    })
  const undoRearranged = (ids: string[], before: Rearranged) => () => rearrange(ids, () => store.undoRearrange(before))
  const nameOwner = (id: string) => places.get(id)?.owner ?? undefined
  /** Cuts a chapter before the blocks in `at`. `many`: from the dialog, so it stays where you are. `held`: with the scissors, so the page does not move under the pointer. */
  const splitAt = (id: string, at: number[], many: boolean, cursor?: number, held?: Cut) =>
    act(async () => {
      const pieces = cut(await load(id), at, byId.get(id)!.title, nameOwner(id))
      const before = await rearrange([id], () => store.splitChapter(id, pieces))
      if (!before) return
      setSplitting(null)
      const characterId = byId.get(id)!.characterId
      if (focused.view.kind === 'chapter')
        show(focused.key, characterId ? { kind: 'character', id: characterId } : { kind: 'chapter', id: before.made[0] })
      if (held) scrollSoon(focused.key, before.made[0], false, { ...held, block: 0 })
      else if (!many) scrollSoon(focused.key, before.made[0], true)
      undoable(
        many ? `Split into ${pieces.length} chapters` : 'Split into two chapters',
        async () => {
          await undoRearranged([id], before)()
          if (held) scrollSoon(focused.key, id, false, held)
          if (cursor !== undefined)
            setTimeout(() => {
              const editor = editorFor(id, handles.current.get(focused.key)?.root)
              editor?.commands.focus(cursor)
            }, 50)
        },
        !many,
      )
    })
  /** The chapter of the same character before this one. */
  const previousOf = (id: string) => {
    const theirs = [...order.chapterIds.map((c) => byId.get(c)!), ...unplaced(overview, order)].filter(
      (c) => c.characterId === byId.get(id)!.characterId,
    )
    return theirs[theirs.findIndex((c) => c.id === id) - 1]
  }
  const joinPrevious = (id: string) => {
    const previous = previousOf(id)
    if (!previous) return
    return act(async () => {
      const both = join(await load(previous.id), await load(id), nameOwner(id) ? '' : byId.get(id)!.title)
      const before = await rearrange([previous.id, id], () => store.joinChapters(previous.id, id, both))
      if (!before) return
      if (focused.view.kind === 'chapter') show(focused.key, { kind: 'chapter', id: previous.id })
      undoable(`Joined with “${nameOf(previous.id)}”`, undoRearranged([previous.id, id], before), true)
    })
  }

  // -- deleting a character ----------------------------------------------------
  const [leavingId, setLeavingCharacter] = useState<string | null>(null) // the one the question is about
  const leavingCharacter = overview.characters.find((c) => c.id === leavingId)
  const deleteCharacter = ({ id, name }: Character) =>
    void act(async () => {
      setLeavingCharacter(null)
      await saveAll()
      const chapters = await store.deleteCharacter(id)
      undoable(
        chapters.length
          ? `Deleted ${name} and ${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'}`
          : `Deleted ${name}`,
        () => store.undoDeleteCharacter(id, chapters),
      )
    })

  /** Puts chapters somewhere in the book, or among those that are not in it. Behind every drag, button and shortcut. */
  const move = (ids: string[], before: string | null, placed: boolean) => {
    const loose = unplaced(overview, order).map((c) => c.id),
      list = placed ? order.chapterIds : loose
    const moving = [...order.chapterIds, ...loose].filter((id) => ids.includes(id))
    while (before && ids.includes(before)) before = list[list.indexOf(before) + 1] ?? null // dropped on one of themselves
    const within = moving.every((id) => list.includes(id))
    void act(async () => {
      const was = await store.arrange(order.id, moving, placed, before)
      if (!was) return
      const [what, is] = moving.length > 1 ? [`${moving.length} chapters`, 'are'] : [`“${nameOf(moving[0])}”`, 'is']
      undoable(within ? `Moved ${what}` : `${what} ${is} ${placed ? 'in' : 'out of'} the book`, () =>
        store.undoArrange(order.id, was),
      )
    })
  }

  /** The paragraph with the cursor starts the new chapter. At the end of one, the next does, so what you just wrote stays. */
  const splitHere = (editor: Editor) => {
    const id = editor.view.dom.closest<HTMLElement>('[data-chapter]')!.dataset.chapter!
    const {
      doc,
      selection: { $from },
    } = editor.state
    const at = $from.index(0),
      atEnd = !!$from.node(1)?.textContent && !doc.textBetween($from.pos, $from.after(1))
    if (atEnd && at === doc.childCount - 1)
      return api.createChapter({ characterId: byId.get(id)!.characterId, placed: order.chapterIds.includes(id), afterId: id })
    if (!at && !atEnd) return toast('This is already the start of the chapter')
    void splitAt(id, [atEnd ? at + 1 : at], false, $from.pos)
  }

  // -- what the parts of the screen may use, see context.ts --------------------
  const api: AppApi = {
    splitHere,
    suggestSplit: (id) =>
      void load(id).then((doc) =>
        allChapterLines(doc).places.some((p) => p > 0)
          ? setSplitting({ id, doc })
          : toast('No lines like “Chapter 1” or “7” in this chapter'),
      ),
    commenting: {
      active: activeComment,
      setActive: setActiveComment,
      draft,
      setDraft,
      shown: showComments,
      showResolved,
      add: comment,
    },
    suggesting,
    explained,
    setExplained: (id) => {
      const next = [...explained, id]
      setExplained(next)
      void bridge.setSetting('explained', next)
    },
    overview,
    order,
    byId,
    places,
    act,
    keep,
    refresh,
    toast,
    undoable,
    chooseOrder,
    chartBy,
    chartSort,
    setChartSort: (sort) => {
      setChartSort(sort)
      void bridge.setSetting('chartSort', sort)
    },
    chartOrder,
    setChartOrder: (ids) => {
      setChartOrder(ids)
      void bridge.setSetting('chartOrder', ids)
    },
    chartSteps,
    setChartSteps: (shown) => {
      setChartSteps(shown)
      void bridge.setSetting('chartSteps', shown)
    },
    chart,
    chartZoom,
    setChartZoom: showChartAt,
    setChartBy: (by) => {
      setChartBy(by)
      void bridge.setSetting('chartBy', by)
    },
    place: (ids, before) => move(ids, before, true),
    unplace: (ids, before = null) => move(ids, before, false),
    selection,
    filter,
    setFilter,
    joinsOnto: (id) => {
      const previous = previousOf(id)
      return previous ? nameOf(previous.id) : null
    },
    join: (id) => void joinPrevious(id),
    openAside: (id) => open({ kind: 'chapter', id }, true),
    createChapter: ({ characterId, placed, afterId }) =>
      void act(async () => {
        const id = await store.createChapter({ characterId, orderId: placed ? order.id : null, afterId })
        setOverview(await store.overview())
        if (['chapter', 'characters'].includes(focused.view.kind)) show(focused.key, { kind: 'chapter', id })
        else {
          // It would not show among a character's chapters, unless it is theirs
          if (focused.view.kind === 'character' && focused.view.id !== characterId)
            change(focused.key, { view: { kind: 'book' }, current: id })
          scrollSoon(focused.key, id, true)
        }
      }),
    deleteChapter: (id) =>
      void act(async () => {
        await saveAll()
        await store.deleteChapter(id)
        const at = order.chapterIds.indexOf(id)
        const next = order.chapterIds[at + 1] ?? order.chapterIds[at - 1]
        setPanes((all) =>
          all.map((p) =>
            p.view.kind === 'chapter' && p.view.id === id
              ? { ...pane(next && at >= 0 ? { kind: 'chapter', id: next } : { kind: 'book' }), key: p.key }
              : p,
          ),
        )
        undoable(`Deleted “${nameOf(id)}”`, () => store.restoreChapter(id))
      }),
    deleteCharacter: setLeavingCharacter,
  }

  const newChapter = () => {
    const { view } = focused
    if (view.kind === 'character') return api.createChapter({ characterId: view.id, placed: false })
    const inBook = !chapter || order.chapterIds.includes(chapter.id)
    api.createChapter({ placed: inBook, afterId: chapter?.id })
  }
  const setZoom = (z: number) => {
    const next = clampZoom(z)
    setZoomState(next)
    void bridge.setSetting('zoom', next)
  }
  /** The page is 210 mm wide, which is 794 screen dots at 100%. */
  const setChartZoom = (z: number) => {
    chart.current?.hold()
    showChartAt(z)
  }
  const fitChart = () => {
    if (!chart.current) return
    const z = chart.current.fit()
    chart.current.hold(null)
    showChartAt(z)
  }
  const inChart = focused.view.kind === 'characters'
  /** One step, or without a direction back to 100%. For the page, or for the chart when that is on screen. */
  const zoomBy = (step: 1 | -1 | 0) =>
    inChart ? setChartZoom(step ? stepZoom(chartZoom, step, CHART_ZOOMS) : 1) : setZoom(step ? stepZoom(zoom, step) : 1)
  const fitWidth = () => setZoom(((handles.current.get(focused.key)?.root?.clientWidth ?? 842) - 48) / 794)
  // The list of chapters and the formatting are for writing. The outline and the chart show the same chapters themselves.
  const writing = panes.some((p) => !['board', 'characters'].includes(p.view.kind))
  const toggleSidebar = () => {
    if (!writing) return
    void bridge.setSetting('sidebar', !sidebar)
    setSidebar(!sidebar)
  }

  // -- listening -----------------------------------------------------------
  useEffect(() => {
    setWordsListener((id, count) =>
      setOverview((o) => ({ ...o, chapters: o.chapters.map((c) => (c.id === id ? { ...c, words: count } : c)) })),
    )
    bridge.onSaveNow(() => {
      submitComments()
      return saveNow()
    })
    const leaving = () => void saveAll()
    window.addEventListener('blur', leaving)
    return () => window.removeEventListener('blur', leaving)
  }, [])
  // A chapter or character on screen can disappear, for example into the bin. Fall back to the book.
  useEffect(() => {
    setPanes((all) =>
      all.every((p) => exists(p.view, overview))
        ? all
        : all.map((p) => (exists(p.view, overview) ? p : { ...p, view: { kind: 'book' }, current: null })),
    )
  }, [overview])
  const viewsKey = JSON.stringify(panes.map((p) => p.view))
  useEffect(() => {
    void bridge.setSetting('panes', JSON.parse(viewsKey))
  }, [viewsKey])

  const save = async () => {
    const before = failures.current
    submitComments()
    const ok = await saveNow()
    await bridge.settings() // answered after everything sent before it, such as titles and descriptions
    if (failures.current === before) setSavedNote({ ok, at: Date.now() })
  }
  /** What the menus and their shortcuts ask for, by the names in electron/menu.js. */
  const commands: Record<string, (value?: any) => void> = {
    save: () => void save(),
    'new-chapter': newChapter,
    'toggle-sidebar': toggleSidebar,
    'full-screen': setFullScreen,
    'zoom-in': () => zoomBy(1),
    'zoom-out': () => zoomBy(-1),
    'zoom-reset': () => zoomBy(0),
    'page-theme': () => setPageDark(!pageIsDark),
    'page-follows': () => setPageTheme(null),
    split,
    comment,
    'toggle-comments': async () => {
      if (!showComments) return setShowComments(true)
      submitComments()
      if (!(await saveNow())) return // that is said already, and what you were writing stays in view
      setDraft(null)
      setActiveComment(null)
      setShowComments(false)
    },
    'resolved-comments': () => {
      if (!showComments) {
        setShowComments(true)
        return setShowResolved(true)
      }
      setShowResolved(!showResolved)
      toast(showResolved ? 'Resolved comments are hidden' : 'Showing resolved comments')
    },
    find: () => find(false),
    replace: () => find(true),
    // A right-click: the menu wants to know if that word is misspelled, and may ask to correct it
    'word-at': (at) => {
      const found = textAt(at)
      const word = found && wordAt(found.editor, found.pos)
      clickedWord.current = word ? { editor: found.editor, word } : null
      bridge.wordAt(word?.word ?? null)
    },
    correct: (by: string) => clickedWord.current && correct(clickedWord.current.editor, clickedWord.current.word, by),
    'spelling-changed': () => void spellingChanged(),
    'comment-here': (at) => {
      // on what is selected, or else on the word that was clicked
      const found = textAt(at)
      if (!found) return
      if (found.editor.state.selection.empty) found.editor.commands.setTextSelection(found.pos)
      found.editor.commands.focus(null, { scrollIntoView: false })
      active.current = found.editor
      comment()
    },
    scissors: () => {
      if (hasText) setCutting(!cutting)
    },
    'split-cursor': () => (active.current ? splitHere(active.current) : toast('Click in the text where the new chapter starts')),
    'split-here': (at) => {
      const found = textAt(at)
      if (!found) return
      if (!found.block) return toast('This is already the start of the chapter')
      void splitAt(found.id, [found.block], false, found.pos)
    },
    'find-chapters': () => (chapter ? api.suggestSplit(chapter.id) : toast('Open the chapter you want to split first')),
    characters: () => show(focused.key, { kind: 'characters' }),
    board: () => show(focused.key, { kind: 'board' }),
    versions: () => {
      if (chapter) setDialog('versions')
    },
    bin: () => setDialog('bin'),
    export: () => {
      setForProof(false)
      setExportView(focused.view.kind === 'characters' ? { kind: 'book' } : focused.view)
      setDialog('export')
    },
    'export-proof': () => {
      setForProof(true)
      setExportView(focused.view.kind === 'characters' ? { kind: 'book' } : focused.view)
      setDialog('export')
    },
    'open-proof': () =>
      void act(async () => {
        const file = await bridge.openProof()
        if (file) setProof(await readProof(file, await store.overview()))
      }),
    'toggle-suggestions': () => suggesting.setShown(!suggesting.shown),
    import: (what: { files: ImportFile[]; placed: boolean }) => {
      if (beginning) begin()
      setImporting(what)
    },
    undo: () => (undoKeys.current.length ? undoKeys.current.at(-1)!() : active.current?.commands.undo()),
    redo: () => active.current?.commands.redo(),
    toast: (text) => toast(text),
  }
  /** Opens Find with what is selected, if that is a word or a few. */
  function find(unfold: boolean) {
    if (['board', 'characters'].includes(focused.view.kind)) return
    const from = active.current?.isDestroyed || (finding && !active.current?.isFocused) ? null : active.current
    const chosen = from?.state.selection
    const text =
      chosen && chosen.$from.sameParent(chosen.$to) && chosen.to - chosen.from < 100
        ? from.state.doc.textBetween(chosen.from, chosen.to)
        : ''
    setFinding({ n: (finding?.n ?? 0) + 1, unfold, text })
  }
  const clickedWord = useRef<{ editor: Editor; word: NonNullable<ReturnType<typeof wordAt>> } | null>(null)
  // Listening starts once, but the commands must see the state of now, not of then.
  const latest = useRef(commands)
  latest.current = commands
  useEffect(() => void spellingChanged(), [])
  useEffect(() => bridge.onCommand((name, value) => latest.current[name]?.(value)), [])

  const inView = chaptersIn(focused.view, overview, order)
  // Where Find can look. "This chapter" is the one you are in when you choose it.
  const here = chapter ?? inView[0]
  const scopes = [
    { kind: 'chapter', name: 'This chapter', ids: here ? [here.id] : [] },
    ...(focused.view.kind === 'character' ? [{ kind: 'character', name: 'This character', ids: inView.map((c) => c.id) }] : []),
    { kind: 'book', name: 'The whole book', ids: order.chapterIds },
    { kind: 'all', name: 'All chapters', ids: [...order.chapterIds, ...unplaced(overview, order).map((c) => c.id)] },
  ]
  const hasText = panes.some(
    (p) => ['book', 'character', 'chapter'].includes(p.view.kind) && chaptersIn(p.view, overview, order).length > 0,
  )

  const tab = (icon: string, name: string, view: View, kinds: string[]) => (
    <button
      type="button"
      aria-current={kinds.includes(focused.view.kind)}
      title="Ctrl+click: to the side"
      onClick={(e) => open(view, e.ctrlKey)}
    >
      <Icon name={icon} />
      {name}
    </button>
  )

  return (
    <AppContext value={api}>
      <div
        className={`app ${writing ? 'writing' : ''} ${cutting && hasText ? 'cutting' : ''} ${writing && sidebar && !fullScreen ? 'with-sidebar' : ''} ${fullScreen ? 'full' : ''} page-${pageIsDark ? 'dark' : 'light'}`}
        style={pageStyle(overview.format, zoom)}
        onWheel={(e) => {
          if (e.ctrlKey && !inChart) setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          if (finding) setFinding(null)
          else if (fullScreen) bridge.toggleFullScreen()
        }}
      >
        <TopStrip project={settings.project.name} version={settings.version} />
        <MenuBar />
        <div className="bar">
          <IconButton icon="back" label="All projects (Ctrl+Shift+P)" onClick={() => bridge.showProjects()} />
          <nav className="tabs" aria-label="Views">
            {tab('book', 'Book', { kind: 'book' }, ['book', 'chapter'])}
            {tab('bullets', 'Chapter Overview', { kind: 'board' }, ['board'])}
            {tab('people', 'POV Characters', { kind: 'characters' }, ['characters', 'character'])}
          </nav>
          <button
            type="button"
            className="export"
            title="Export the book as Word, PDF or e-book (Ctrl+E)"
            onClick={() => {
              setForProof(false)
              setExportView({ kind: 'book' })
              setDialog('export')
            }}
          >
            <Icon name="export" />
            Export
          </button>
        </div>
        {writing && (
          <div className="format-bar">
            <IconButton icon="sidebar" label="Sidebar (F9)" onClick={toggleSidebar} />
            <IconButton icon="split" label="Side by side (F8)" onClick={split} />
            {hasText && (
              <Toolbar
                editor={editor}
                comment={comment}
                hiddenComments={hiddenComments}
                cutting={cutting}
                setCutting={setCutting}
                explainScissors={hasImported && !importing}
              />
            )}
          </div>
        )}
        <Sidebar
          lists={lists}
          view={focused.view}
          current={focused.current}
          hidden={!writing || !sidebar || fullScreen}
          open={open}
          goTo={goTo}
        />
        <main>
          {finding && (
            <FindBar
              key={focused.key}
              finding={finding}
              scopes={scopes}
              usual={scopes.findIndex((s) => s.kind === focused.view.kind)}
              pane={() => handles.current.get(focused.key)?.root}
              reveal={(id) => {
                if (inView.some((c) => c.id === id)) return handles.current.get(focused.key)?.scrollTo(id)
                goTo(id, false)
                setFinding(finding) // going to another chapter would close it
              }}
              onEditor={(next) => {
                active.current = next
                setEditor(next)
              }}
              onUndo={commands.undo}
              onReplaceAll={replaceAll}
              onClose={() => {
                setFinding(null)
                active.current?.commands.focus()
              }}
            />
          )}
          <div className="panes">
            {panes.map((p) => (
              <Pane
                key={p.key}
                ref={(h) => {
                  if (h) handles.current.set(p.key, h)
                  else handles.current.delete(p.key)
                }}
                view={p.view}
                split={panes.length > 1}
                focused={p.key === focused.key}
                onFocus={() => setFocusedKey(p.key)}
                onClose={() => closePane(p.key)}
                onCurrent={(id) => {
                  if (p.current !== id) change(p.key, { current: id })
                }}
                onEditor={(next) => {
                  active.current = next
                  setEditor(next)
                }}
                onEditorGone={(old) => {
                  if (active.current === old) active.current = null
                  setEditor((now) => (now === old ? null : now))
                }}
                current={p.current}
                openCharacter={(id, aside) => open({ kind: 'character', id }, aside)}
                openChapter={(id, aside) => open({ kind: 'chapter', id }, aside)}
              />
            ))}
          </div>
          <StatusBar
            chapter={chapter}
            view={focused.view}
            shown={inView}
            writing={writing}
            fullScreen={fullScreen}
            zoom={inChart ? chartZoom : zoom}
            setZoom={inChart ? setChartZoom : setZoom}
            zoomBy={zoomBy}
            fitChart={inChart ? fitChart : undefined}
            fitWidth={fitWidth}
          />
        </main>
        {cutting && hasText ? (
          <Scissors cut={(at) => splitAt(at.id, [at.block], false, undefined, at)} close={() => setCutting(false)} />
        ) : (
          <SelectionBar />
        )}
        {writing && !cutting && !selection.ids.length && <SuggestionBar chapterId={focused.current} />}
        {proof && (
          <TakeProof
            proof={proof}
            replace={replaceTexts}
            onClose={() => setProof(null)}
            onTaken={(added) => {
              if (!added) return
              suggesting.setShown(true)
              setStarting(true)
            }}
          />
        )}
        {dialog === 'versions' && chapter && <VersionsDialog chapter={chapter} onClose={() => setDialog(null)} />}
        {leavingCharacter && (
          <DeleteCharacterDialog
            character={leavingCharacter}
            onClose={() => setLeavingCharacter(null)}
            onDelete={() => deleteCharacter(leavingCharacter)}
          />
        )}
        {dialog === 'bin' && <BinDialog onClose={() => setDialog(null)} onRestored={() => {}} />}
        {splitting && (
          <SplitDialog
            title={nameOf(splitting.id)}
            doc={splitting.doc}
            onClose={() => setSplitting(null)}
            onSplit={(at) => void splitAt(splitting.id, at, true)}
          />
        )}
        {dialog === 'export' && (
          <ExportDialog
            view={exportView}
            chapter={chapter}
            proofread={forProof}
            saved={exportSettings.current}
            onClose={() => {
              setDialog(null)
              void bridge.settings().then((now) => {
                exportSettings.current = now.export
              })
            }}
          />
        )}
        {beginning && (
          <Beginning
            write={() => {
              begin()
              // Straight to the page, so that you can type
              // On a slow computer the page may still be opening.
              const until = Date.now() + 10000
              const type = () => {
                const at = document.activeElement!
                if (at !== document.body && !at.matches('.title')) return // you are somewhere else already
                const page = document.querySelector<HTMLElement>('main .tiptap')
                if (page) {
                  page.focus()
                  // A chapter without a title puts the cursor there when it opens, see ChapterEditor.tsx
                  requestAnimationFrame(() => requestAnimationFrame(() => page.focus()))
                } else if (Date.now() < until) setTimeout(type, 20)
              }
              setTimeout(type)
            }}
          />
        )}
        {importing && (
          <ImportDialog
            {...importing}
            show={(view) => {
              show(focused.key, view)
              setHasImported(true)
            }}
            onClose={() => setImporting(null)}
          />
        )}
        {savedNote && <Saved note={savedNote} close={() => setSavedNote(null)} />}
        {toastState && (
          <div className="toast" role="status">
            {toastState.text}
            {toastState.undo && (
              <button type="button" onClick={toastState.undo}>
                Undo
              </button>
            )}
          </div>
        )}
      </div>
    </AppContext>
  )
}
