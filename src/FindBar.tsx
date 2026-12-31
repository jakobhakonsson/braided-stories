// Ctrl+F, and Ctrl+H for the whole of it: find and replace. It searches every chapter you choose, also
// those that are not on screen. What matches is worked out in searching.ts.
import { useEffect, useRef, useState } from 'react'
import type { Editor, JSONContent } from '@tiptap/react'
import { closeHistory } from '@tiptap/pm/history'
import { Transform } from '@tiptap/pm/transform'
import { refreshFind, schema, setSearch } from './editing'
import { editorFor, load, openEditors } from './hub'
import {
  compile,
  matchesIn,
  paragraphs,
  PLAIN,
  prepare,
  replaceMatches,
  type Match,
  type Options,
  type Search,
} from './searching'
import { IconButton } from './ui'

/** `n` counts how often it was asked for, so that a second Ctrl+F goes to the field again. */
export type Finding = { n: number; unfold: boolean; text: string }
/** Where to look: a name, and the chapters. */
export type Scope = { name: string; ids: string[] }
type Found = Match & { chapterId: string }

const OPTIONS: [keyof typeof PLAIN, string][] = [
  ['matchCase', 'Match case'],
  ['whole', 'Whole words only'],
  ['ignoreAccents', 'Ignore accents (ä = a)'],
  ['regex', 'Use regular expressions'],
]
const HELP: [string, string][] = [
  ['.', 'any character'],
  ['\\w+', 'some letters or digits'],
  ['(Anna|Bran)', 'one or the other'],
  ['^ and $', 'start and end of a paragraph'],
  ['\\n and \\t', 'line break and tab'],
  ['$1', 'in “Replace with”: what the first ( ) found'],
]
const many = (n: number, what: string) => `${n.toLocaleString('en')} ${what}${n === 1 ? '' : what === 'match' ? 'es' : 's'}`

export function FindBar({
  finding,
  scopes,
  usual,
  pane,
  reveal,
  onEditor,
  onUndo,
  onReplaceAll,
  onClose,
}: {
  finding: Finding
  scopes: Scope[]
  /** Which of them belongs to what is on screen. */
  usual: number
  pane: () => HTMLElement | null | undefined
  /** Brings a chapter on screen. */
  reveal: (id: string) => void
  /** This is the text that Undo is about now. */
  onEditor: (editor: Editor) => void
  onUndo: () => void
  /** Changes these chapters in one go. `change` answers with the new text and how many were replaced. */
  onReplaceAll: (
    ids: string[],
    change: (content: JSONContent) => Promise<{ content: JSONContent; count: number }>,
  ) => Promise<void>
  onClose: () => void
}) {
  const [query, setQuery] = useState(finding.text)
  const [unfolded, setUnfolded] = useState(finding.unfold)
  const [chosen, setChosen] = useState(PLAIN)
  const [scope, setScope] = useState<Scope>(scopes[usual])
  const [by, setBy] = useState('')
  const [help, setHelp] = useState(false)
  const [matches, setMatches] = useState<Found[]>([])
  const [at, setAt] = useState(-1)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const run = useRef(0)
  // Folded up it is the plain search in what is on screen, so nothing you cannot see changes the result
  const options: Options = { ...(unfolded ? chosen : PLAIN), text: query }
  const { ids } = !unfolded
    ? scopes[usual]
    : scope.name === scopes[0].name // stays the one it was, wherever the search takes you
      ? scope
      : (scopes.find((s) => s.name === scope.name) ?? scope)
  const key = JSON.stringify([options, ids])

  useEffect(() => {
    if (finding.text) setQuery(finding.text)
    if (finding.unfold) setUnfolded(true)
    input.current?.focus()
    setTimeout(() => input.current?.select())
  }, [finding.n])

  const repaint = () => openEditors().forEach((e) => e.view.dispatch(e.state.tr.setMeta(refreshFind, true)))
  const draw = (search: Search | null) => {
    setSearch(search, search ? soon : undefined)
    repaint()
  }
  // Typing in the text changes what there is to find
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const latest = useRef(look)
  latest.current = look
  const soon = () => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => void latest.current(), 250)
  }

  /** Looks through all of it. Null when something newer has taken over, or when it cannot be done. */
  async function look(): Promise<Found[] | null> {
    const mine = ++run.current
    let found: Found[] = []
    let search: Search | null = null
    let why = ''
    try {
      search = compile(options)
    } catch {
      why = 'This is not a complete regular expression'
    }
    if (search)
      try {
        const docs = await Promise.all(ids.map(async (id) => [id, schema.nodeFromJSON(await load(id))] as const))
        await prepare(
          search,
          docs.flatMap(([, doc]) => paragraphs(doc).map((p) => p.text)),
        )
        found = docs.flatMap(([chapterId, doc]) => matchesIn(search!, doc).map((m) => ({ ...m, chapterId })))
      } catch (error: any) {
        why = error.message
        search = null
      }
    if (mine !== run.current) return null
    draw(search)
    setProblem(why)
    setMatches(found)
    setAt((n) => (n < found.length ? n : -1))
    return why ? null : found
  }
  useEffect(() => {
    setAt(-1)
    const wait = setTimeout(() => void look(), 120)
    return () => clearTimeout(wait)
  }, [key])
  useEffect(
    () => () => {
      run.current++
      clearTimeout(timer.current)
      draw(null)
    },
    [],
  )

  /** Brings a match on screen and selects it. */
  async function select(found: Found[], index: number) {
    const match = found[index]
    if (!match) return setAt(-1)
    setAt(index)
    const { chapterId } = match
    const before = document.activeElement as HTMLElement
    if (!editorFor(chapterId, pane())) reveal(chapterId)
    for (let tries = 0; !editorFor(chapterId, pane()) && tries < 60; tries++) await new Promise((r) => setTimeout(r, 25))
    const editor = editorFor(chapterId, pane())
    if (!editor || match.to > editor.state.doc.content.size) return
    editor.commands.setTextSelection(match)
    const node = editor.view.domAtPos(match.from).node
    ;(node instanceof Element ? node : node.parentElement)?.scrollIntoView({ block: 'center' })
    // A chapter that opens takes the cursor. Give it back, so Enter goes on to the next one.
    if (form.current?.contains(before)) before.focus()
  }
  async function go(step: number) {
    const found = await look() // the text may have changed since the last time
    if (!found?.length) return
    await select(found, at < 0 ? (step > 0 ? 0 : found.length - 1) : (at + step + found.length) % found.length)
  }
  /** The first time it only shows which one it is about, so you never replace something unseen. */
  async function replaceOne() {
    const found = await look()
    if (!found?.length) return
    const match = found[Math.max(at, 0)]
    const editor = editorFor(match.chapterId, pane())
    const { from, to } = editor?.state.selection ?? {}
    if (at < 0 || !editor || from !== match.from || to !== match.to) return select(found, Math.max(at, 0))
    const tr = closeHistory(editor.state.tr)
    replaceMatches(tr, options, [match], by)
    const end = tr.mapping.map(match.to)
    editor.view.dispatch(tr)
    onEditor(editor)
    // On to the next one after the new words, which may contain what you search for themselves
    const rest = await look()
    if (!rest?.length) return setAt(-1)
    const place = ids.indexOf(match.chapterId)
    const next = rest.findIndex((m) => (m.chapterId === match.chapterId ? m.from >= end : ids.indexOf(m.chapterId) > place))
    await select(rest, Math.max(next, 0))
  }
  async function replaceAll() {
    const found = await look()
    if (!found?.length || busy) return
    setBusy(true)
    const search = compile(options)!
    await onReplaceAll([...new Set(found.map((m) => m.chapterId))], async (content) => {
      const doc = schema.nodeFromJSON(content)
      await prepare(
        search,
        paragraphs(doc).map((p) => p.text),
      )
      const here = matchesIn(search, doc)
      const tr = new Transform(doc)
      replaceMatches(tr, options, here, by)
      return { content: tr.doc.toJSON(), count: here.length }
    }).finally(() => setBusy(false))
    setAt(-1)
    void latest.current()
  }

  const chapters = new Set(matches.map((m) => m.chapterId)).size
  return (
    <form
      ref={form}
      className={unfolded ? 'find unfolded' : 'find'}
      role="search"
      onSubmit={(e) => {
        e.preventDefault()
        void go(1)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
        // After pressing Replace, Ctrl+Z is about the text and not about these fields
        if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'z' && !(e.target as Element).matches('input:not([type])')) {
          e.preventDefault()
          onUndo()
        }
      }}
    >
      <div className="line">
        <IconButton
          icon={unfolded ? 'up' : 'down'}
          label={unfolded ? 'Only find' : 'Find and replace (Ctrl+H)'}
          onClick={() => setUnfolded(!unfolded)}
        />
        <input
          ref={input}
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !e.shiftKey) return
            e.preventDefault()
            void go(-1)
          }}
          placeholder="Find"
          aria-label="Find"
          spellCheck={false}
        />
        <span className="count">
          {query && !problem && (matches.length ? `${at < 0 ? '' : `${at + 1} of `}${matches.length}` : 'None')}
        </span>
        <button
          type="button"
          className="step"
          onClick={() => void go(-1)}
          disabled={!matches.length}
          title="Previous (Shift+Enter)"
        >
          Previous
        </button>
        <button type="button" className="step" onClick={() => void go(1)} disabled={!matches.length} title="Next (Enter)">
          Next
        </button>
        <IconButton icon="close" label="Close (Esc)" onClick={onClose} />
      </div>
      {unfolded && (
        <>
          <div className="line">
            <input
              value={by}
              onChange={(e) => setBy(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return
                e.preventDefault()
                void replaceOne()
              }}
              placeholder="Replace with"
              aria-label="Replace with"
              spellCheck={false}
            />
            <button type="button" className="step" onClick={() => void replaceOne()} disabled={!matches.length || busy}>
              Replace
            </button>
            <button type="button" className="step" onClick={() => void replaceAll()} disabled={!matches.length || busy}>
              Replace all
            </button>
          </div>
          <div className="line scope">
            <select
              aria-label="Where to look"
              value={scope.name}
              onChange={(e) => setScope(scopes.find((s) => s.name === e.target.value)!)}
            >
              {scopes.map((s) => (
                <option key={s.name}>{s.name}</option>
              ))}
            </select>
            <span className="hint" role="status">
              {problem ||
                (query &&
                  `${at < 0 ? many(matches.length, 'match') : `${at + 1} of ${matches.length}`}${matches.length ? ` in ${many(chapters, 'chapter')}` : ''}`)}
            </span>
          </div>
          <div className="options">
            {OPTIONS.map(([name, label]) => (
              <label key={name}>
                <input
                  type="checkbox"
                  checked={chosen[name]}
                  onChange={(e) => setChosen({ ...chosen, [name]: e.target.checked })}
                />
                {label}
              </label>
            ))}
            {chosen.regex && (
              <button type="button" className="link" aria-expanded={help} onClick={() => setHelp(!help)}>
                {help ? 'Hide help' : 'Help'}
              </button>
            )}
          </div>
          {chosen.regex && help && (
            <dl>
              {HELP.map(([sign, meaning]) => (
                <div key={sign}>
                  <dt>{sign}</dt>
                  <dd>{meaning}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
    </form>
  )
}
