// The small coloured circle with a character's initials.
import { accent } from './colours'
import type { Character } from './api'
import { useApp } from './context'

/**
 * One or two letters per character, all different, so colour is never the only cue.
 * Anna and Bran are A and B. If Arya joins, she becomes Ar: the letter where the names part.
 */
export function initials(characters: Character[]) {
  const labels = new Map<string, string>()
  const used = new Set<string>()
  for (const { id, name } of characters) {
    const letters = [...name.trim().toUpperCase().replace(/\s+/g, '')]
    const first = letters[0] ?? '?'
    const rival = characters.find((c) => labels.get(c.id)?.[0] === first)
    const other = [...(rival?.name.trim().toUpperCase().replace(/\s+/g, '') ?? '')]
    const parts = letters.findIndex((letter, i) => i > 0 && letter !== other[i])
    const options = [
      first,
      ...(parts > 0 ? [first + letters[parts]] : []),
      ...letters.slice(1).map((l) => first + l),
      ...Array.from({ length: 99 }, (_x, i) => first + (i + 2)),
    ]
    const label = options.find((o) => !used.has(o.toUpperCase())) ?? first
    used.add(label.toUpperCase())
    labels.set(id, label[0] + label.slice(1).toLowerCase())
  }
  return labels
}

export function Badge({ id }: { id: string | null | undefined }) {
  const { overview } = useApp()
  const character = overview.characters.find((c) => c.id === id)
  return (
    <i className="badge" style={accent(character?.colour)} data-nobody={character ? undefined : ''} aria-hidden="true">
      {character && initials(overview.characters).get(character.id)}
    </i>
  )
}
