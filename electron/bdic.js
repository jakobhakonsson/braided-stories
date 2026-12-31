// Reads the dictionaries that Electron uses (.bdic) and writes them out as the two texts that Hunspell, the
// spell checker, understands: the rules ("aff") and the words ("dic").
//
// A .bdic is a dictionary made small. Its words are kept as a tree of letters, so "walk", "walks" and "walker"
// share their first four. Chromium describes the format in third_party/hunspell/google/bdict.h.

/** @param {Buffer} file */
function readDictionary(file) {
  if (file.length < 32 || file.toString('latin1', 0, 4) !== 'BDic' || file.readUInt16LE(4) !== 2)
    throw new Error('Not a dictionary')
  const rules = file.readUInt32LE(8),
    root = file.readUInt32LE(12)
  const [groupsAt, affixesAt, replacementsAt, othersAt] = [0, 4, 8, 12].map((n) => file.readUInt32LE(rules + n))

  /** Texts with a zero after each; an empty one ends the list. */
  const texts = (at) => {
    const found = []
    while (at && at < file.length && file[at]) {
      const end = file.indexOf(0, at)
      found.push(file.toString('utf8', at, end))
      at = end + 1
    }
    return found
  }
  const groups = texts(groupsAt),
    affixes = texts(affixesAt),
    others = texts(othersAt),
    pairs = texts(replacementsAt)
  const replacements = []
  for (let i = 0; i + 1 < pairs.length; i += 2)
    replacements.push(`REP ${pairs[i].replaceAll(' ', '_')} ${pairs[i + 1].replaceAll(' ', '_')}`)

  // Each branch of the tree adds a letter (a byte, really) until a leaf, which ends the word
  const words = [],
    letters = Buffer.alloc(1024)
  const leaf = (at, length) => {
    const kind = file[at],
      group = file.readUInt16BE(at) & 0x1fff
    at += 2
    if (kind & 0x40) {
      while (file[at]) letters[length++] = file[at++]
      at++
    }
    const word = letters.toString('utf8', 0, length).replaceAll('/', '\\/')
    const ids = group === 0x1fff ? [] : [group]
    if (kind & 0x20) for (; file.readUInt16LE(at) !== 0xffff; at += 2) ids.push(file.readUInt16LE(at))
    for (const id of ids) words.push(id ? `${word}/${id}` : word)
  }
  const branch = (letter, at, length) => {
    if (letter) letters[length++] = letter // 0: the word ends here, although longer ones begin with it
    walk(at, length)
  }
  const walk = (at, length) => {
    const kind = file[at]
    if (!(kind & 0x80)) return leaf(at, length)
    if ((kind & 0xf0) === 0xc0) {
      // A table: one place for each letter from `first` on
      const wide = kind & 2,
        size = wide ? 4 : 2
      const child = (place) => (wide ? file.readUInt32LE(place) : file.readUInt16LE(place) && file.readUInt16LE(place) + at)
      let place = at + 3
      if (kind & 1) {
        branch(0, child(place), length)
        place += size
      }
      for (let i = 0; i < file[at + 2]; i++)
        if (child(place + i * size)) branch(file[at + 1] + i, child(place + i * size), length)
    } else {
      // A list: a few letters, each with its place
      const count = kind & 0x0f,
        size = kind & 0x10 ? 3 : 2,
        after = at + 1 + count * size
      for (let i = 0; i < count; i++) {
        const item = at + 1 + i * size
        branch(file[item], after + (size === 3 ? file.readUInt16LE(item + 1) : file[item + 1]), length)
      }
    }
  }
  walk(root, 0)
  return { groups, affixes, others, replacements, words }
}
module.exports = { readDictionary }
