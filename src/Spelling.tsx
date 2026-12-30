// Which languages the spelling is checked in. More than one can be on at a time.
import { useEffect, useState } from 'react'
import { bridge, type Language } from './api'
import { Popover } from './Popover'
import { Icon } from './ui'

export function Spelling() {
  return <Popover className="spelling" buttonClass="spelling-button" label="Spelling languages" button={<span>abc</span>}>{() => <Languages />}</Popover>
}

function Languages() {
  const [languages, setLanguages] = useState<Language[] | null>(null)
  // The ones in use come first, but only when the list opens, so nothing jumps while you choose.
  useEffect(() => { void bridge.languages().then((all) => setLanguages([...all.filter((l) => l.on), ...all.filter((l) => !l.on)])) }, [])
  const toggle = (code: string, on: boolean) => { bridge.setLanguage(code, on); setLanguages((all) => all!.map((l) => (l.code === code ? { ...l, on } : l))) }
  return <>
    <h4>Check spelling in</h4>
    {languages?.map((l) => (
      <div className="option" key={l.code}><button type="button" className="main" role="menuitemcheckbox" aria-checked={l.on} onClick={() => toggle(l.code, !l.on)}><span>{l.label}</span>{l.on && <Icon name="check" />}</button></div>
    ))}
  </>
}
