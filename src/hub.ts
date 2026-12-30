// The hub: knows which chapters are open in an editor right now.
//
// It does two jobs.
// 1. Saving. A moment after you pause typing (at most two seconds after you
//    start), the chapter goes to disk. If that fails, it keeps trying and says so.
// 2. Mirroring. If the same chapter is open twice, an edit in one is replayed
//    in the other at once, before anything is saved.
import type { Editor, JSONContent } from '@tiptap/core'
import { Step } from '@tiptap/pm/transform'
import { bridge, store } from './api'

const PAUSE = 400
const LONGEST_WAIT = 2000
const MIRRORED = 'mirrored'
export const isMirrored = (tr: { getMeta(key: string): any }) => !!tr.getMeta(MIRRORED)

const open = new Map<string, Set<Editor>>()
const dirty = new Map<string, number>() // chapter id -> when the oldest unsaved change was made
const held = new Map<string, JSONContent>() // unsaved text whose editor has been closed
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const inFlight = new Set<Promise<boolean>>()

export type SaveState = 'saved' | 'saving' | 'failed'
let state: SaveState = 'saved'
const stateListeners = new Set<() => void>()
function setState(next: SaveState) {
  if (next === state) return
  if ((next === 'failed') !== (state === 'failed')) bridge.saveFailed(next === 'failed')
  state = next
  stateListeners.forEach((fn) => fn())
}
export const saveState = {
  get: () => state,
  subscribe: (fn: () => void) => { stateListeners.add(fn); return () => { stateListeners.delete(fn) } },
}

let onWords: (id: string, words: number) => void = () => {}
export const setWordsListener = (fn: typeof onWords) => { onWords = fn }

export const openEditors = () => [...open.values()].flatMap((set) => [...set])

/** An open editor for this chapter, optionally only one inside a given pane. */
export const editorFor = (id: string, within?: HTMLElement | null) =>
  [...(open.get(id) ?? [])].find((editor) => !within || within.contains(editor.view.dom))

/** The newest text of a chapter, wherever it is: in an editor, waiting to be saved, or on disk. */
export async function load(id: string): Promise<JSONContent> {
  const here = () => editorFor(id)?.getJSON() ?? held.get(id)
  return here() ?? store.content(id).then((fromDisk) => here() ?? fromDisk)
}

export function register(id: string, editor: Editor) {
  if (!open.has(id)) open.set(id, new Set())
  open.get(id)!.add(editor)

  editor.on('transaction', ({ transaction, appendedTransactions }) => {
    if (isMirrored(transaction)) return
    const steps = [transaction, ...appendedTransactions].flatMap((tr) => tr.steps)
    if (!steps.length) return
    for (const other of open.get(id) ?? []) {
      if (other === editor) continue
      const tr = other.state.tr
      try {
        // Each editor has its own copy of the schema, so steps are handed over as plain data.
        for (const step of steps) tr.step(Step.fromJSON(other.schema, step.toJSON()))
      } catch (error) {
        // The two have drifted apart, which should not happen. The one being typed in wins.
        console.error('Mirroring fell back to a full copy', error)
        other.chain().setMeta(MIRRORED, true).setContent(editor.getJSON()).run()
        continue
      }
      other.view.dispatch(tr.setMeta(MIRRORED, true).setMeta('addToHistory', false))
    }
    markDirty(id)
  })

  return () => {
    if (dirty.has(id)) held.set(id, editor.getJSON())
    open.get(id)?.delete(editor)
    if (!open.get(id)?.size) open.delete(id)
    void save(id)
  }
}

/** Shows a text that the store has already saved. It cannot be undone with Ctrl+Z, which would bring back half of a change. */
export function show(id: string, doc: JSONContent) {
  clearTimeout(timers.get(id))
  dirty.delete(id)
  held.delete(id)
  if (!dirty.size && state === 'saving') setState('saved')
  for (const editor of open.get(id) ?? []) editor.chain().setMeta(MIRRORED, true).setMeta('addToHistory', false).setContent(doc).run()
}
/** No typing in these chapters while they are being rearranged. Returns the function that ends it. */
export function lock(ids: string[]) {
  const editors = ids.flatMap((id) => [...(open.get(id) ?? [])])
  editors.forEach((editor) => editor.setEditable(false, false))
  return () => editors.forEach((editor) => { if (!editor.isDestroyed) editor.setEditable(true, false) })
}

function markDirty(id: string) {
  const since = dirty.get(id) ?? Date.now()
  dirty.set(id, since)
  if (state === 'saved') setState('saving')
  clearTimeout(timers.get(id))
  timers.set(id, setTimeout(() => save(id), Math.max(0, Math.min(PAUSE, since + LONGEST_WAIT - Date.now()))))
}

function save(id: string): Promise<boolean> {
  clearTimeout(timers.get(id))
  if (!dirty.has(id)) return Promise.resolve(true)
  const doc = editorFor(id)?.getJSON() ?? held.get(id)
  if (!doc) { dirty.delete(id); return Promise.resolve(true) }
  dirty.delete(id)
  const attempt = store.saveContent(id, doc).then(
    ({ words }) => {
      if (!dirty.has(id)) held.delete(id)
      onWords(id, words)
      if (!dirty.size) setState('saved')
      return true
    },
    (error) => {
      console.error('Save failed', error)
      if (!dirty.has(id)) dirty.set(id, Date.now())
      if (!editorFor(id) && !held.has(id)) held.set(id, doc)
      setState('failed')
      clearTimeout(timers.get(id))
      timers.set(id, setTimeout(() => save(id), 2000))
      return false
    },
  )
  inFlight.add(attempt)
  void attempt.finally(() => inFlight.delete(attempt))
  return attempt
}

/** Save everything now. True means it is all on disk. */
export async function saveAll(): Promise<boolean> {
  await Promise.all([...inFlight, ...[...dirty.keys()].map(save)])
  return dirty.size === 0
}
/** The same for Ctrl+S, while you may be typing on: words typed during the save are not a failure, they just go along. */
export async function saveNow(): Promise<boolean> {
  for (let tries = 0; tries < 5; tries++) {
    if (await saveAll()) return true
    if (state === 'failed') return false
  }
  return state !== 'failed'
}
