// How the book's text looks. This belongs to the whole book, not to a selection,
// so every chapter matches no matter where it was written or imported from.
import type { Format } from './api'

export const FONTS: Record<string, string> = {
  'Times New Roman': "'Times New Roman', 'Liberation Serif', serif",
  Georgia: 'Georgia, serif',
  Cambria: 'Cambria, Georgia, serif',
  Garamond: "Garamond, 'EB Garamond', Georgia, serif",
  Literata: "'Literata Variable', Georgia, serif",
  Calibri: "Calibri, Carlito, 'Segoe UI', sans-serif",
  Arial: "Arial, 'Liberation Sans', sans-serif",
  'Courier New': "'Courier New', 'Liberation Mono', monospace",
}
export const SIZES = [10, 11, 12, 13, 14, 16, 18]
export const SPACINGS: [number, string][] = [
  [1, 'Single'],
  [1.15, '1.15'],
  [1.5, '1.5'],
  [2, 'Double'],
]

export const pageStyle = (format: Format, zoom: number) =>
  ({
    '--book-font': FONTS[format.font] ?? FONTS['Times New Roman'],
    '--book-size': format.size,
    '--book-spacing': format.spacing * 1.15, // what Word calls "single" is 1.15 times the letter size
    '--z': zoom,
  }) as React.CSSProperties

export const ZOOMS = [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2]
/** The chart of the characters goes further out, to show a whole novel at once. */
export const CHART_ZOOMS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.75, 0.9, 1, 1.25, 1.5]
export const clampChartZoom = (z: number) => Math.min(1.5, Math.max(CHART_ZOOMS[0], Math.round(z * 100) / 100))
export const clampZoom = (z: number) => Math.min(3, Math.max(0.5, Math.round(z * 100) / 100))
/** The next step up or down from any zoom, including odd ones left by "fit width". */
export const stepZoom = (z: number, direction: 1 | -1, steps = ZOOMS) =>
  direction > 0 ? (steps.find((x) => x > z + 0.001) ?? z + 0.25) : (steps.findLast((x) => x < z - 0.001) ?? z - 0.1)
