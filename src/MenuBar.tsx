// File, Edit, View and Spelling in the top bar. The menus themselves live in the main
// process (electron/main.js), which also handles their shortcuts; this only draws them.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { bridge, type MenuEntry, type TopMenu } from './api'
import { Icon } from './ui'
import { UpdateButton } from './UpdateButton'

const usable = (e: MenuEntry) => e.type !== 'separator' && e.enabled

/** The strip that moves the window. It has to come first in the page: see .drag in styles.css. */
export const TopStrip = ({ project, version }: { project?: string; version: string }) => (
  <div className="drag">
    <div className="window-title">
      {project && (
        <>
          <span className="project-name">{project}</span>
          <span> – </span>
        </>
      )}
      <span className="version">
        <span className="brand">Braid</span> {version}
      </span>
    </div>
    <UpdateButton />
  </div>
)

const darkQuery = matchMedia('(prefers-color-scheme: dark)')
/** Whether the app is dark now: as chosen in Braid, or else as Windows is. */
export const useDark = () =>
  useSyncExternalStore(
    (changed) => {
      darkQuery.addEventListener('change', changed)
      return () => darkQuery.removeEventListener('change', changed)
    },
    () => darkQuery.matches,
  )

/** Light or dark for the whole app. "Match Windows" is in the View menu. */
function DarkSwitch() {
  const dark = useDark()
  const label = dark ? 'Switch to light' : 'Switch to dark'
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      className="dark-switch"
      aria-label="Dark mode"
      aria-checked={dark}
      title={label}
      onClick={() => bridge.setDark(!dark)}
    >
      <span>
        <Icon name={dark ? 'moon' : 'sun'} />
      </span>
    </button>
  )
}

export function MenuBar() {
  const [menus, setMenus] = useState<TopMenu[]>([])
  const [open, setOpen] = useState<number | null>(null)
  const [at, setAt] = useState(-1) // the entry chosen with the arrow keys or pointed at
  const entered = useRef<number | null>(null) // opened just by moving onto it: a click right after must not close it again
  const bar = useRef<HTMLDivElement>(null)
  const state = useRef({ menus, open, at })
  state.current = { menus, open, at }

  const show = async (index: number | null, first = false) => {
    if (index === null) return setOpen(null)
    const now = await bridge.menus() // what is checked or available may have changed
    setMenus(now)
    setOpen(index)
    setAt(first ? now[index].entries.findIndex(usable) : -1)
  }
  const run = (index: number) => {
    const { open, menus } = state.current
    if (open === null) return
    const chosen = menus[open].entries[index]
    bridge.runMenu(open, chosen.index)
    // A list to tick things in (the languages) stays open, so you can choose several.
    if (menus[open].label !== 'Spelling') return setOpen(null)
    setMenus(
      menus.map((menu, m) =>
        m === open ? { ...menu, entries: menu.entries.map((e, n) => (n === index ? { ...e, checked: !e.checked } : e)) } : menu,
      ),
    )
  }

  useEffect(() => {
    void bridge.menus().then(setMenus)
  }, [])
  // While a menu is open, a click in the strip that moves the window must reach the page, to close it.
  useEffect(() => {
    document.body.classList.toggle('menu-open', open !== null)
    return () => document.body.classList.remove('menu-open')
  }, [open])
  useEffect(() => {
    bar.current?.querySelector('.entry.at')?.scrollIntoView({ block: 'nearest' })
  }, [at])
  useEffect(() => {
    let alone = false // Alt pressed and released with nothing in between
    const down = (e: KeyboardEvent) => {
      const { menus, open, at } = state.current
      alone = e.key === 'Alt' && !e.ctrlKey && !e.shiftKey && !e.repeat
      const stop = () => {
        e.preventDefault()
        e.stopPropagation()
      }
      if (e.key === 'F10' && !e.shiftKey) {
        stop()
        return void show(open === null ? 0 : null, true)
      }
      if (open === null || alone) return
      const { entries } = menus[open]
      const step = (d: number) => {
        let i = at
        for (let n = 0; n < entries.length; n++) {
          i = (i + d + entries.length) % entries.length
          if (usable(entries[i])) return setAt(i)
        }
      }
      if (e.key === 'Escape') {
        stop()
        setOpen(null)
      } else if (e.key === 'ArrowDown') {
        stop()
        step(1)
      } else if (e.key === 'ArrowUp') {
        stop()
        if (at < 0) setAt(entries.length)
        step(-1)
      } else if (e.key === 'ArrowRight') {
        stop()
        void show((open + 1) % menus.length, true)
      } else if (e.key === 'ArrowLeft') {
        stop()
        void show((open - 1 + menus.length) % menus.length, true)
      } else if ((e.key === 'Enter' || e.key === ' ') && at >= 0) {
        stop()
        run(at)
      } else setOpen(null)
    }
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Alt' && alone) {
        e.preventDefault()
        void show(state.current.open === null ? 0 : null, true)
      }
      alone = false
    }
    const press = (e: PointerEvent) => {
      alone = false
      if (!bar.current?.contains(e.target as Node)) setOpen(null)
    }
    const close = () => {
      alone = false
      setOpen(null)
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('pointerdown', press, true)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('pointerdown', press, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [])

  return (
    // Taking no focus keeps your selection, so Cut and Copy know what to work on.
    <div className="menubar" role="menubar" ref={bar} onMouseDown={(e) => e.preventDefault()}>
      {menus.map((menu, i) => (
        <div key={menu.label}>
          <button
            type="button"
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={open === i}
            onClick={(e) => {
              const keep = entered.current === i
              entered.current = null
              void show(open === i && !keep ? null : i, e.detail === 0)
            }}
            onPointerEnter={() => {
              if (open !== null && open !== i) {
                entered.current = i
                void show(i)
              }
            }}
            onPointerLeave={() => {
              entered.current = null
            }}
          >
            {menu.label}
          </button>
          {open === i && (
            <div className="menu" role="menu" aria-label={menu.label}>
              {menu.entries.map((entry, n) =>
                entry.type === 'separator' ? (
                  <hr key={n} />
                ) : (
                  <button
                    key={n}
                    type="button"
                    tabIndex={-1}
                    className={`entry ${n === at ? 'at' : ''}`}
                    disabled={!entry.enabled}
                    role={entry.type === 'normal' ? 'menuitem' : entry.type === 'radio' ? 'menuitemradio' : 'menuitemcheckbox'}
                    aria-checked={entry.type === 'normal' ? undefined : entry.checked}
                    onPointerMove={() => setAt(n)}
                    onClick={() => run(n)}
                  >
                    <span className="tick">{entry.checked && <Icon name="check" />}</span>
                    <span>{entry.label}</span>
                    {entry.keys && <kbd>{entry.keys}</kbd>}
                  </button>
                ),
              )}
            </div>
          )}
        </div>
      ))}
      {menus.length > 0 && <DarkSwitch />}
    </div>
  )
}
