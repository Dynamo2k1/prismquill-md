import { expect, it } from 'vitest'
import { countText } from './countText'

it('counts like splitting at white space', () => {
  // Every character once, so that each kind of space is covered.
  const all = Array.from({ length: 0xd800 }, (_, code) => `a${String.fromCharCode(code)}`).join('')
  for (const text of ['', ' ', '\n', 'one', ' one  two\n\nthree\t', 'a\u00a0b\u3000c', all]) {
    const trimmed = text.trim()
    expect(countText(text)).toEqual({ lines: text.split('\n').length, words: trimmed ? trimmed.split(/\s+/).length : 0 })
  }
})
