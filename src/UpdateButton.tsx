// "Update to 0.17.0", in the strip at the top, right after the version number. Only there when there is a newer version.
import { useEffect, useState } from 'react'
import { bridge } from './api'

type Update = { version: string; percent?: number; held?: boolean }
let latest: Update | null = null // kept here, so it is still known when a project opens
const listeners = new Set<(u: Update) => void>()
bridge.onCommand((name, value) => {
  if (name === 'update') {
    latest = value
    listeners.forEach((fn) => fn(value))
  }
})

export function UpdateButton() {
  const [update, setUpdate] = useState(latest)
  useEffect(() => {
    setUpdate(latest)
    listeners.add(setUpdate)
    return () => {
      listeners.delete(setUpdate)
    }
  }, [])
  if (!update) return null
  return update.percent === undefined ? (
    <button
      type="button"
      className="update"
      title="Braid saves your text, installs the update and opens again"
      onClick={() => bridge.update()}
    >
      Update to {update.version}
    </button>
  ) : (
    <span className="updating" role="status">
      {update.held
        ? 'Windows is still checking the update'
        : update.percent < 100
          ? `Downloading update, ${update.percent}%`
          : 'Installing. Braid opens again by itself.'}
    </span>
  )
}
