import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { Editor } from '@tiptap/react'
import { bridge, store, type Overview } from './api'
import { AppContext } from './context'
import { saveAll, saveState, setWordsListener } from './hub'
import { ChapterEditor } from './ChapterEditor'
import { BinDialog, VersionsDialog } from './Dialogs'
import { FindBar } from './FindBar'
import { Icon, IconButton, number, titleOf, words } from './ui'

export function App({ initial, settings }: { initial: Overview; settings: Record<string, any> }) {
  const [overview, setOverview] = useState(initial)
  const [current, setCurrent] = useState<string | null>(() =>
    initial.chapters.find((c) => c.id === settings.view)?.id ?? initial.orders[0].chapterIds[0] ?? initial.chapters[0]?.id ?? null)
  const [sidebar, setSidebar] = useState<boolean>(settings.sidebar)
  const [fullScreen, setFullScreen] = useState(false)
  const [dialog, setDialog] = useState<'versions' | 'bin' | null>(null)
  const [finding, setFinding] = useState(false)
  const [toastState, setToast] = useState<{ text: string; undo?: () => void } | null>(null)
  const active = useRef<Editor | null>(null)
  const saving = useSyncExternalStore(saveState.subscribe, saveState.get)

  const toast = useCallback((text: string, undo?: () => void) => setToast({ text, undo }), [])
  useEffect(() => { if (!toastState) return; const t = setTimeout(() => setToast(null), toastState.undo ? 8000 : 3000); return () => clearTimeout(t) }, [toastState])

  const act = useCallback(async (work: () => Promise<unknown>) => {
    try { await work() } catch (error: any) { toast('That did not work: ' + error.message.replace(/^.*Error: /, '')) }
    setOverview(await store.overview())
  }, [toast])

  useEffect(() => {
    setWordsListener((id, count) => setOverview((o) => ({ ...o, chapters: o.chapters.map((c) => (c.id === id ? { ...c, words: count } : c)) })))
    bridge.onSaveNow(saveAll)
    const leaving = () => void saveAll()
    window.addEventListener('blur', leaving)
    return () => window.removeEventListener('blur', leaving)
  }, [])

  useEffect(() => { void bridge.setSetting('view', current) }, [current])

  const order = overview.orders[0]
  const byId = useMemo(() => new Map(overview.chapters.map((c) => [c.id, c])), [overview])
  const chapter = current ? byId.get(current) : undefined

  const newChapter = () => act(async () => setCurrent(await store.createChapter({ orderId: order.id, afterId: current })))
  const remove = (id: string) => act(async () => {
    const at = order.chapterIds.indexOf(id)
    await saveAll()
    await store.deleteChapter(id)
    if (id === current) setCurrent(order.chapterIds[at + 1] ?? order.chapterIds[at - 1] ?? null)
    toast(`Deleted “${titleOf(byId.get(id))}”`, () => { setToast(null); void act(async () => { await store.restoreChapter(id); setCurrent(id) }) })
  })
  const toggleSidebar = () => setSidebar((on) => { void bridge.setSetting('sidebar', !on); return !on })

  const commands: Record<string, (value?: any) => void> = {
    'new-chapter': () => void newChapter(),
    'toggle-sidebar': toggleSidebar,
    'full-screen': setFullScreen,
    find: () => setFinding(true),
    versions: () => { if (chapter) setDialog('versions') },
    bin: () => setDialog('bin'),
    undo: () => active.current?.commands.undo(),
    redo: () => active.current?.commands.redo(),
    toast: (text) => toast(text),
  }
  const latest = useRef(commands)
  latest.current = commands
  useEffect(() => bridge.onCommand((name, value) => latest.current[name]?.(value)), [])

  return (
    <AppContext value={{ overview, act, toast }}>
      <div className={`app ${sidebar && !fullScreen ? 'with-sidebar' : ''} ${fullScreen ? 'full' : ''}`}
        onKeyDown={(e) => { if (e.key === 'Escape' && fullScreen && !finding) bridge.toggleFullScreen() }}>
        <div className="bar">
          <IconButton icon="sidebar" label="Sidebar (Ctrl+\)" onClick={toggleSidebar} />
          <IconButton icon="menu" label="Menu" onClick={() => bridge.openMenu()} />
        </div>
        <nav className="sidebar" aria-label="Chapters" inert={!sidebar || fullScreen}>
          <ol>
            {order.chapterIds.map((id, i) => {
              const c = byId.get(id)!
              const who = overview.characters.find((x) => x.id === c.characterId)
              return (
                <li key={id} className="row">
                  <button type="button" className="main" aria-current={id === current} onClick={() => setCurrent(id)}>
                    <span className="n">{i + 1}</span>
                    <span className="label"><b>{titleOf(c)}</b><small>{who && <i className="dot" style={{ background: who.colour }} />}{who?.name ?? 'No character'}</small></span>
                  </button>
                  <IconButton icon="bin" label={`Delete ${titleOf(c)}`} onClick={() => void remove(id)} />
                </li>
              )
            })}
          </ol>
          <button type="button" className="new" onClick={() => void newChapter()}><Icon name="plus" />New chapter</button>
        </nav>
        <main>
          {finding && chapter && <FindBar chapterIds={[chapter.id]} reveal={() => {}} onClose={() => { setFinding(false); active.current?.commands.focus() }} />}
          <div className="scroll">
            {chapter ? <ChapterEditor key={chapter.id} chapter={chapter} autoFocus onActive={(_id, editor) => { active.current = editor }} />
              : <div className="nothing"><p>No chapters.</p><button type="button" className="primary" onClick={() => void newChapter()}>New chapter</button></div>}
          </div>
          <footer className="status">
            {saving === 'failed'
              ? <strong role="alert">Not saved. Braid keeps trying; don’t close it yet.</strong>
              : <>{chapter && <span>{words(chapter.words)}</span>}<span>{number(overview.chapters.reduce((n, c) => n + c.words, 0))} in total</span><span className="saved">{saving === 'saved' ? 'Saved' : 'Saving…'}</span></>}
            <IconButton icon="full" label={fullScreen ? 'Leave full screen (Esc)' : 'Full screen (F11)'} onClick={() => bridge.toggleFullScreen()} />
          </footer>
        </main>
        {dialog === 'versions' && chapter && <VersionsDialog chapter={chapter} onClose={() => setDialog(null)} />}
        {dialog === 'bin' && <BinDialog onClose={() => setDialog(null)} onRestored={setCurrent} />}
        {toastState && <div className="toast" role="status">{toastState.text}{toastState.undo && <button type="button" onClick={toastState.undo}>Undo</button>}</div>}
      </div>
    </AppContext>
  )
}
