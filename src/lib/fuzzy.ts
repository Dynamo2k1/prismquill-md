export type FuzzyMatch = {
  score: number
  indices: number[]
}

const SEPARATORS = new Set(['/', '\\', '-', '_', '.', ' '])

function matchFrom(query: string, target: string, start: number): FuzzyMatch | null {
  const lowerTarget = target.toLocaleLowerCase()
  const indices: number[] = []
  let score = 0
  let cursor = start
  for (const character of query) {
    const lower = character.toLocaleLowerCase()
    const index = lowerTarget.indexOf(lower, cursor)
    if (index === -1) return null
    const previous = indices.at(-1)
    score += 1
    if (previous !== undefined && index === previous + 1) score += 5
    if (index === 0 || SEPARATORS.has(target[index - 1])) score += 4
    else if (target[index] !== lower && target[index - 1] === target[index - 1].toLocaleLowerCase()) score += 2
    if (target[index] === character) score += 0.5
    if (previous !== undefined) score -= Math.min(index - previous - 1, 6) * 0.25
    indices.push(index)
    cursor = index + 1
  }
  return { score, indices }
}

/** Scores how well `query` fuzzy-matches `target`; matches inside the file name rank highest. */
export function fuzzyMatch(query: string, target: string): FuzzyMatch | null {
  const needle = query.replace(/\s+/g, '')
  if (!needle) return { score: 0, indices: [] }
  const basenameStart = Math.max(target.lastIndexOf('/'), target.lastIndexOf('\\')) + 1
  const inBasename = matchFrom(needle, target, basenameStart)
  const anywhere = matchFrom(needle, target, 0)
  const best = inBasename && (!anywhere || inBasename.score + 8 >= anywhere.score)
    ? { score: inBasename.score + 8, indices: inBasename.indices }
    : anywhere
  if (!best) return null
  return { score: best.score - target.length * 0.01, indices: best.indices }
}

export function rankFuzzy<T>(items: T[], query: string, text: (item: T) => string, limit = 50) {
  return items
    .map((item) => ({ item, match: fuzzyMatch(query, text(item)) }))
    .filter((entry): entry is { item: T; match: FuzzyMatch } => entry.match !== null)
    .sort((a, b) => b.match.score - a.match.score)
    .slice(0, limit)
}
