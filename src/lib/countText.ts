/** The characters that `\s` matches. */
function isSpace(code: number) {
  if (code < 128) return code === 32 || (code >= 9 && code <= 13)
  return code === 0xa0 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f || code === 0x3000 || code === 0xfeff
}

/** Counts lines and words in one pass, without copying the text. */
export function countText(text: string) {
  let lines = 1
  let words = 0
  let inWord = false
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    if (code === 10) lines += 1
    const space = isSpace(code)
    if (!space && !inWord) words += 1
    inWord = !space
  }
  return { lines, words }
}
