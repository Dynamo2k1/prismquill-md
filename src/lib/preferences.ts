export type Preferences = {
  theme: 'system' | 'light' | 'dark'
  readingFont: 'sans' | 'serif' | 'mono'
  readingWidth: 'narrow' | 'normal' | 'wide' | 'full'
  lineSpacing: 'compact' | 'normal' | 'relaxed'
  editorFontSize: number
  /** Language code of the spell checker, or empty when it is off. */
  spellcheck: string
  /** Keep earlier versions of documents on this computer. */
  history: boolean
}

export const DEFAULTS: Preferences = {
  theme: 'system', readingFont: 'sans', readingWidth: 'normal', lineSpacing: 'normal', editorFontSize: 13.5, spellcheck: '', history: true,
}

export const EDITOR_FONT_SIZES = [12, 13.5, 15, 17, 20, 24]

const CHOICES = {
  theme: ['system', 'light', 'dark'],
  readingFont: ['sans', 'serif', 'mono'],
  readingWidth: ['narrow', 'normal', 'wide', 'full'],
  lineSpacing: ['compact', 'normal', 'relaxed'],
} as const

const FONTS = { sans: 'var(--font-ui)', serif: 'Charter, "Bitstream Charter", "Source Serif 4", Georgia, Cambria, "Noto Serif", serif', mono: 'var(--font-mono)' }
const WIDTHS = { narrow: '680px', normal: '860px', wide: '1120px', full: 'none' }
const SPACING = { compact: '1.5', normal: '1.75', relaxed: '2' }

/** Reads saved settings, ignoring anything that is not a known value. */
export function parsePreferences(saved: string | null, legacyDark: string | null): Preferences {
  const result: Preferences = { ...DEFAULTS }
  if (legacyDark !== null) result.theme = legacyDark === 'false' ? 'light' : 'dark'
  let values: Record<string, unknown> = {}
  try {
    const parsed: unknown = JSON.parse(saved ?? '{}')
    if (parsed && typeof parsed === 'object') values = parsed as Record<string, unknown>
  } catch { /* Damaged settings fall back to the defaults. */ }
  for (const [key, allowed] of Object.entries(CHOICES)) {
    if ((allowed as readonly unknown[]).includes(values[key])) Object.assign(result, { [key]: values[key] })
  }
  if (EDITOR_FONT_SIZES.includes(values.editorFontSize as number)) result.editorFontSize = values.editorFontSize as number
  if (typeof values.spellcheck === 'string' && /^[A-Za-z-]{0,12}$/.test(values.spellcheck)) result.spellcheck = values.spellcheck
  if (typeof values.history === 'boolean') result.history = values.history
  return result
}

export function applyPreferences(preferences: Preferences) {
  const { style } = document.documentElement
  style.setProperty('--reading-font', FONTS[preferences.readingFont])
  style.setProperty('--reading-width', WIDTHS[preferences.readingWidth])
  style.setProperty('--reading-line-height', SPACING[preferences.lineSpacing])
  style.setProperty('--editor-font-size', `${preferences.editorFontSize}px`)
  // The editor measures its lines again when the window changes size.
  window.dispatchEvent(new Event('resize'))
}
