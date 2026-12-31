// The colours a character can have, and how each stays readable: any may be chosen, also white or black.
import type { CSSProperties } from 'react'

/** Greys, strong colours, and below those the same ten from light to dark. */
export const GRID = [
  ['#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#cccccc', '#d9d9d9', '#efefef', '#f3f3f3', '#ffffff'],
  ['#980000', '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#4a86e8', '#0000ff', '#9900ff', '#ff00ff'],
  ['#e6b8af', '#f4cccc', '#fce5cd', '#fff2cc', '#d9ead3', '#d0e0e3', '#c9daf8', '#cfe2f3', '#d9d2e9', '#ead1dc'],
  ['#dd7e6b', '#ea9999', '#f9cb9c', '#ffe599', '#b6d7a8', '#a2c4c9', '#a4c2f4', '#9fc5e8', '#b4a7d6', '#d5a6bd'],
  ['#cc4125', '#e06666', '#f6b26b', '#ffd966', '#93c47d', '#76a5af', '#6d9eeb', '#6fa8dc', '#8e7cc3', '#c27ba0'],
  ['#a61c00', '#cc0000', '#e69138', '#f1c232', '#6aa84f', '#45818e', '#3c78d8', '#3d85c6', '#674ea7', '#a64d79'],
  ['#85200c', '#990000', '#b45f06', '#bf9000', '#38761d', '#134f5c', '#1155cc', '#0b5394', '#351c75', '#741b47'],
  ['#5b0f00', '#660000', '#783f04', '#7f6000', '#274e13', '#0c343d', '#1c4587', '#073763', '#20124d', '#4c1130'],
]
const GREYS = ['Black', 'Dark gray', 'Gray 1', 'Gray 2', 'Gray 3', 'Gray 4', 'Gray 5', 'Light gray 1', 'Light gray 2', 'White']
const HUES = ['Berry red', 'Red', 'Orange', 'Yellow', 'Green', 'Cyan', 'Cornflower blue', 'Blue', 'Purple', 'Magenta']
const SHADES = ['', '', 'lightest', 'lighter', 'light', 'dark', 'darker', 'darkest']
/** For the tooltip and for screen readers. */
export function colourName(colour: string) {
  const row = GRID.findIndex((r) => r.includes(colour))
  if (row < 0) return 'Another color'
  const column = GRID[row].indexOf(colour)
  return row === 0 ? GREYS[column] : [HUES[column], SHADES[row]].filter(Boolean).join(', ')
}

type RGB = number[]
const parse = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const css = (c: RGB) => `rgb(${c.map(Math.round).join(' ')})`
const mix = (a: RGB, b: RGB, share: number) => a.map((v, i) => v + (b[i] - v) * share)
/** How bright it looks, from 0 to 1, and the contrast between two colours, from 1 to 21, as the web's rules (WCAG) define them. */
const light = (c: RGB) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: RGB, b: RGB) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05)

const WHITE = parse('#ffffff'),
  BLACK = parse('#000000')
// The backgrounds that are hardest to read on, see styles.css: the desk in light mode, a selected card in dark mode.
const LIGHT = parse('#e4e7ee'),
  DARK = parse('#2b313f')
const DUSK = parse('#1d1d21') // under the tags in dark mode, a little lighter than the desk, so that a black one shows
/** Hardly different from a card, a selected card, or the desk under them. */
const lost = (colour: RGB, backgrounds: string[]) => backgrounds.some((b) => contrast(colour, parse(b)) < 1.4)

/** The colour itself, moved towards black or white until it can be read as text on that background. */
function readable(colour: RGB, background: RGB, towards: RGB, start: number) {
  for (let share = start; share < 1; share += 0.04) {
    const text = mix(colour, towards, share)
    if (contrast(text, background) >= 4.5) return css(text)
  }
  return css(towards)
}

const known = new Map<string, CSSProperties>()
/**
 * The CSS variables for everything in a character's colour: `--accent` is exactly that colour, `--on-accent`
 * is for letters on it (`--on-accent-small` for whole words, which need more contrast) and `--accent-text` for text in it. `--accent-rim` is a thin outline, only there when
 * the colour would vanish in the background, and `--accent-line` is for thin lines, which cannot have one.
 */
export function accent(colour: string | null | undefined): CSSProperties | undefined {
  if (!colour?.startsWith('#')) return colour ? ({ '--accent': colour } as CSSProperties) : undefined
  if (!known.has(colour)) {
    const c = parse(colour)
    const [onLight, onDark] = [readable(c, LIGHT, BLACK, 0.15), readable(c, DARK, WHITE, 0.3)]
    const [lostOnLight, lostOnDark] = [lost(c, ['#ffffff', '#e4e7ee']), lost(c, ['#26262a', '#0f0f11', '#2b313f'])]
    // A tag: a pale tint, or a dark one in dark mode, with the name in the same colour.
    const [pale, deep] = [mix(WHITE, c, 0.2), mix(DUSK, c, 0.26)]
    known.set(colour, {
      '--accent': colour,
      '--on-accent': contrast(c, WHITE) >= 3 ? '#fff' : '#1b1b1f',
      '--on-accent-small': contrast(c, WHITE) >= 4.5 ? '#fff' : '#000',
      '--tag': `light-dark(${css(pale)}, ${css(deep)})`,
      '--tag-text': `light-dark(${readable(c, pale, BLACK, 0.2)}, ${readable(c, deep, WHITE, 0.3)})`,
      '--accent-text': `light-dark(${onLight}, ${onDark})`,
      '--accent-rim': `light-dark(${lostOnLight ? '#0000004d' : 'transparent'}, ${lostOnDark ? '#ffffff66' : 'transparent'})`,
      '--accent-line': `light-dark(${lostOnLight ? onLight : colour}, ${lostOnDark ? onDark : colour})`,
    } as CSSProperties)
  }
  return known.get(colour)
}
