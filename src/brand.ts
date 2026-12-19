import type { Settings } from './data/types'

// Recolors the app with the company's brand colors. Text on a brand color switches between white and
// near-black for contrast, and brand-colored text on white is darkened until it's readable.

const hex = (c: string) => /^#[0-9a-f]{6}$/i.test(c)
export const isHex = hex

function rgb(c: string): [number, number, number] {
  const n = parseInt(c.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const toHex = ([r, g, b]: number[]) => '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')

/** Relative luminance (WCAG). */
function lum(c: string) {
  const [r, g, b] = rgb(c).map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}
/** Readable text color on a background: white, or near-black when the background is light. */
export const textOn = (bg: string) => (contrast(bg, '#ffffff') >= 3.5 ? '#ffffff' : '#111111')
/** The color darkened until it reads on white (at least 4.5:1). */
export function inkOf(c: string, on = '#ffffff') {
  let cur = rgb(c)
  for (let i = 0; i < 20 && contrast(toHex(cur), on) < 4.5; i++) cur = cur.map((v) => v * 0.88) as [number, number, number]
  return toHex(cur)
}

export function brandVars(s: Pick<Settings, 'brandPrimary' | 'brandAccent'>): Record<string, string> {
  const primary = hex(s.brandPrimary) ? s.brandPrimary.toLowerCase() : '#10284a'
  const accent = hex(s.brandAccent) ? s.brandAccent.toLowerCase() : '#e8622c'
  return {
    '--brand': primary,
    '--on-brand': textOn(primary),
    '--brand-ink': inkOf(primary),
    // Behind the iPhone status bar (its text is white): the brand, darkened if it's light.
    '--brand-bar': contrast(primary, '#ffffff') >= 3 ? primary : inkOf(primary),
    '--brand-2': accent,
    '--on-brand-2': textOn(accent),
    '--brand-2-ink': inkOf(accent),
  }
}

/** Applies the brand to the whole page (and the browser's theme color). */
export function applyBrand(s: Pick<Settings, 'brandPrimary' | 'brandAccent'>) {
  const vars = brandVars(s)
  for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v)
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', vars['--brand-bar'])
}

/** A color chart to pick from: common roofing-company brand colors. */
export const SWATCHES = [
  '#10284a', '#1d4ed8', '#0369a1', '#0f766e', '#15803d', '#3f6212', '#854d0e', '#b45309',
  '#c2410c', '#e8622c', '#b91c1c', '#9f1239', '#7e22ce', '#4338ca', '#334155', '#111827',
  '#f59e0b', '#facc15', '#65a30d', '#06b6d4', '#a3a3a3', '#78350f', '#7f1d1d', '#000000',
]
