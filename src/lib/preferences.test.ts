import { describe, expect, it } from 'vitest'
import css from '../styles.css?raw'
import { DEFAULTS, parsePreferences } from './preferences'

describe('preferences', () => {
  it('keeps known values and ignores the rest', () => {
    expect(parsePreferences(null, null)).toEqual(DEFAULTS)
    expect(parsePreferences('{broken', 'false').theme).toBe('light')
    const parsed = parsePreferences(JSON.stringify({ theme: 'dark', readingFont: 'comic', editorFontSize: 17, spellcheck: '<x>' }), 'false')
    expect(parsed).toEqual({ ...DEFAULTS, theme: 'dark', editorFontSize: 17 })
  })
})

describe('colour contrast', () => {
  const tokens = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map((match) => [match[1], match[2]]))
  const dark = tokens(css.slice(css.indexOf(':root {'), css.indexOf(':root[data-theme="light"]')))
  const lightStart = css.indexOf(':root[data-theme="light"]')
  const light = { ...dark, ...tokens(css.slice(lightStart, css.indexOf('}', lightStart))) }
  const luminance = (hex: string) => {
    const [red, green, blue] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
    return .2126 * red + .7152 * green + .0722 * blue
  }
  const contrast = (a: string, b: string) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
    return (high + .05) / (low + .05)
  }
  const surfaces = ['surface-0', 'surface-1', 'surface-2', 'surface-3', 'surface-hover', 'editor-bg']
  const pairs = [
    ...['text-1', 'text-2', 'text-3', 'accent-strong'].flatMap((text) => surfaces.map((surface) => [text, surface])),
    ...['mint', 'warning', 'danger'].flatMap((text) => ['surface-0', 'surface-1', 'surface-2'].map((surface) => [text, surface])),
    ...['md-heading', 'md-link', 'md-code', 'md-mark', 'md-emphasis'].map((text) => [text, 'editor-bg']),
    ...['keyword', 'string', 'number', 'comment', 'function', 'type', 'attr', 'variable'].map((name) => [`hl-${name}`, 'code-bg']),
    ['accent-contrast', 'accent-fill'],
  ]
  for (const [name, theme] of Object.entries({ dark, light } as Record<string, Record<string, string>>)) {
    it(`is readable in the ${name} theme`, () => {
      const failing = pairs.map(([text, surface]) => `${text} on ${surface}: ${contrast(theme[text], theme[surface]).toFixed(2)}`).filter((line) => Number(line.split(': ')[1]) < 4.5)
      expect(failing).toEqual([])
    })
  }
})
