// The first page: your projects.
import { useEffect, useRef, useState } from 'react'
import plait from './art/plait.svg?raw' // drawn for Braid
import { bridge, type Project } from './api'
import { NameForm } from './CharacterPicker'
import { EmptyPage } from './EmptyPage'
import { MenuBar, TopStrip } from './MenuBar'
import { Popover } from './Popover'
import { Icon, number } from './ui'

const when = (at: number) => {
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000)
  return !at
    ? ''
    : days <= 0
      ? 'Opened today'
      : days === 1
        ? 'Opened yesterday'
        : `Opened ${new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`
}

/** Where a project's files are, written out. A long path is shortened in the middle. */
function Path({ path }: { path: string }) {
  const cut = path.split(/[\\/]/).slice(-2).join('/').length + 1 // the last two folders say most
  return (
    <p className="path" title={path}>
      <span className="lead">{path.slice(0, -cut)}</span>
      <span className="tail">{path.slice(-cut)}</span>
    </p>
  )
}

/** What you can do with a project besides opening it. */
function ProjectMenu({
  project: p,
  rename,
  change,
  remove,
}: Record<'rename' | 'change' | 'remove', () => void> & { project: Project }) {
  return (
    <Popover className="row-menu" buttonClass="icon-button" label={`More for ${p.name}`} button={<Icon name="menu" />}>
      {(close) => {
        const item = (icon: string, text: string, run: () => void, hint?: string) => (
          <div className="option">
            <button
              type="button"
              className="main"
              title={hint}
              onClick={() => {
                close()
                run()
              }}
            >
              <Icon name={icon} />
              <span>{text}</span>
            </button>
          </div>
        )
        const show = (which: 'home' | 'backups' | 'words') => () => void bridge.openProjectFolder(p.id, which)
        return (
          <>
            {p.folders.home ? (
              item('open', 'Open folder', show('home'), p.folders.home)
            ) : (
              <>
                {item('open', 'Open Word files', show('words'), p.folders.words)}
                {item('open', 'Open backups', show('backups'), p.folders.backups)}
              </>
            )}
            {item('import', 'Change folder…', change, 'Choose one folder for the backups and Word files of this project')}
            <hr />
            {item('pencil', 'Rename', rename)}
            {item('bin', 'Delete', remove)}
          </>
        )
      }}
    </Popover>
  )
}

/** A button that turns into a field for the title. */
function NewProject({
  busy,
  naming,
  setNaming,
  create,
}: {
  busy: boolean
  naming: boolean
  setNaming: (naming: boolean) => void
  create: (name: string) => void
}) {
  const [name, setName] = useState('')
  if (!naming)
    return (
      <button type="button" className="new-project" disabled={busy} onClick={() => setNaming(true)}>
        <Icon name="plus" />
        New project
      </button>
    )
  return (
    <form
      className="new-project"
      onSubmit={(e) => {
        e.preventDefault()
        if (!busy) create(name.trim() || 'Untitled') // it can be renamed later
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        setName('')
        setNaming(false)
      }}
    >
      <input
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="Title of your book"
        aria-label="Title of the new project"
        spellCheck={false}
        maxLength={120}
      />
      <button type="submit" className="primary">
        Create
      </button>
    </form>
  )
}

export function Start({
  initial,
  naming: namingAtFirst,
  version,
  open,
}: {
  initial: Project[]
  naming: boolean
  version: string
  open: (id: string) => Promise<void>
}) {
  const [naming, setNaming] = useState(namingAtFirst)
  const [projects, setProjects] = useState(initial)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const [copying, setCopying] = useState<string | null>(null)
  const [trying, setTrying] = useState<string | null>(null)
  const menuWasOpen = useRef(false)
  const asked = useRef<string | null>(null)
  useEffect(
    () =>
      bridge.onCommand((command) => {
        if (command === 'save-folder') setCopying(asked.current)
        if (command === 'new-project') setNaming(true)
        if (command === 'projects') void bridge.projects().then(setProjects)
      }),
    [],
  ) // a folder was chosen, now the files are copied
  const first = useRef<HTMLButtonElement>(null)
  const page = useRef<HTMLElement>(null)
  // The keyboard starts at the last project, or without one at the button. The field for a title takes it itself.
  useEffect(() => {
    if (!naming) (first.current ?? page.current?.querySelector<HTMLElement>('.new-project'))?.focus()
  }, [naming])
  const act = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setProblem('')
    try {
      await work()
    } catch (error: any) {
      setProblem(String(error?.message ?? error).replace(/^.*?Error: /, ''))
    }
    setProjects(await bridge.projects())
    setBusy(false)
    setCopying(null)
  }
  const change = (id: string) =>
    act(async () => {
      asked.current = id
      const problem = await bridge.chooseSaveFolder(id)
      if (problem) throw new Error(problem)
    })
  const newProject = (
    <NewProject
      busy={busy}
      naming={naming}
      setNaming={setNaming}
      create={(name) => void act(async () => open(await bridge.createProject(name)))}
    />
  )
  return (
    <div className="start">
      <TopStrip version={version} />
      <MenuBar />
      <main
        ref={page}
        onMouseDownCapture={(e) => {
          menuWasOpen.current = !!e.currentTarget.querySelector('.picker[data-open="true"]')
        }}
      >
        <h1 className="brand">Braid</h1>
        {projects.length > 0 && (
          <ul>
            {projects.map((p, i) => (
              // The whole card opens the project. For the keyboard and screen readers, the button in it does.
              <li
                key={p.id}
                onClick={(e) => {
                  if (busy || renaming === p.id || (e.target as Element).closest('.picker, .trouble, .change')) return
                  if (e.detail && menuWasOpen.current) return // that click only closed a menu
                  void act(() => open(p.id))
                }}
              >
                {renaming === p.id ? (
                  <NameForm
                    name={p.name}
                    done={() => setRenaming(null)}
                    save={(next) => act(() => bridge.renameProject(p.id, next))}
                  />
                ) : (
                  <>
                    <button type="button" ref={i ? undefined : first} className="project" disabled={busy}>
                      <b>{p.name}</b>
                      <small>
                        {[
                          p.chapters !== null && `${number(p.chapters)} ${p.chapters === 1 ? 'chapter' : 'chapters'}`,
                          p.words !== null && `${number(p.words)} words`,
                          when(p.openedAt),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </small>
                    </button>
                    <ProjectMenu
                      project={p}
                      rename={() => setRenaming(p.id)}
                      change={() => void change(p.id)}
                      remove={() => void act(() => bridge.deleteProject(p.id))}
                    />
                  </>
                )}
                {copying === p.id ? (
                  <p className="path">Copying your files…</p>
                ) : (
                  <div className="saved-in">
                    <Path path={p.folders.home ?? p.folders.words} />
                    <button
                      type="button"
                      className="change"
                      disabled={busy}
                      title="Choose another folder for the backups and Word files of this project"
                      aria-label={`Change the save folder of ${p.name}`}
                      onClick={() => void change(p.id)}
                    >
                      Change
                    </button>
                  </div>
                )}
                {p.problem && (
                  <div className={`trouble ${p.serious ? 'problem' : ''}`} role="status">
                    <p>{p.problem}</p>
                    <button
                      type="button"
                      disabled={trying !== null}
                      onClick={async () => {
                        setTrying(p.id)
                        await bridge.tryFiles(p.id).catch(() => {}) // the card says how it went
                        setProjects(await bridge.projects())
                        setTrying(null)
                      }}
                    >
                      {trying === p.id ? 'Trying…' : 'Try again'}
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {projects.length ? (
          newProject
        ) : (
          <EmptyPage page="start" title="Start your first book" text="Give it a title. You can change it later.">
            {newProject}
          </EmptyPage>
        )}
        <p className="save-note">
          Note: Braid saves your files locally. We recommend choosing a save folder that syncs to the cloud, for example to
          OneDrive, so you won't lose your project in case something happens to your computer.
        </p>
        {problem && (
          <p className="problem" role="alert">
            {problem}
          </p>
        )}
      </main>
      <div className="plait" aria-hidden="true" dangerouslySetInnerHTML={{ __html: plait }} />
    </div>
  )
}
