// Fills a throwaway folder with a novel, so tests and screenshots have something to show.
import { createRequire } from 'node:module'
import path from 'node:path'
const { Store } = createRequire(import.meta.url)('../electron/store.js')
const lines = ['Snow had fallen all night and the road was gone.', 'Nobody in the hall would say the name out loud.', 'She counted the doors twice, then a third time.', '“You were supposed to be dead,” he said.', 'The river gave nothing back.', 'By the time the bell rang, the kitchen was empty.', 'He kept the letter in his boot, where it was already coming apart.']
export function novel(data, { perCharacter = 3, paragraphs = 12, placed = 6 } = {}) {
  const store = new Store(path.join(data, 'novel.db'), { create: true })
  const order = store.overview().orders[0].id
  store.deleteChapter(store.overview().chapters[0].id)
  const people = ['Anna', 'Bran', 'Cleo'].map((name) => [name, store.createCharacter(name)])
  const titles = ['The road north', 'Two doors', 'A letter', 'The kitchen', 'What the river kept', 'Ash', 'The bell', 'Salt', 'Morning']
  const ids = []
  for (let i = 0; i < perCharacter * 3; i++) {
    const [, characterId] = people[i % 3]
    let k = i
    const content = { type: 'doc', content: Array.from({ length: paragraphs }, (_x, p) => ({ type: 'paragraph', attrs: { id: `c${i}p${p}` }, content: [{ type: 'text', text: Array.from({ length: 4 }, () => lines[(k++ * 5 + p) % lines.length]).join(' ') }] })) }
    ids.push(store.createChapter({ characterId, title: titles[i % 9] + (i > 8 ? ' ' + i : ''), content, orderId: i < placed ? order : null }))
  }
  store.close()
  return { ids, order }
}
