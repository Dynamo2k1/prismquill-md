import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import { extractHeadings } from './outline'
import type { LibraryFile } from './tree'

const parts = (path: string) => path.split(/[\\/]/)
export const noteName = (name: string) => name.replace(/\.(?:md|markdown)$/i, '')

/** The path of `to` as written in a link inside `from`. */
export function relativeHref(from: string, to: string) {
  const source = parts(from).slice(0, -1)
  const target = parts(to)
  let shared = 0
  while (shared < source.length && shared < target.length - 1 && source[shared] === target[shared]) shared += 1
  const href = [...source.slice(shared).map(() => '..'), ...target.slice(shared)].join('/')
  return href.replace(/[\s()<>#?%]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)
}

/** Suggests notes after `[[`, headings after `[[#`, files after `](`, and known tags after `#`. */
export function completeNotes(currentPath: () => string, files: () => LibraryFile[], tags: () => Promise<string[]>) {
  return async (context: CompletionContext): Promise<CompletionResult | null> => {
    const line = context.state.doc.lineAt(context.pos)
    const before = line.text.slice(0, context.pos - line.from)

    const wiki = /\[\[([^[\]|]*)$/.exec(before)
    if (wiki) {
      const finish = (text: string) => (view: import('@codemirror/view').EditorView, _completion: Completion, from: number, to: number) => {
        const closed = view.state.sliceDoc(to, to + 2) === ']]'
        view.dispatch({ changes: { from, to, insert: closed ? text : `${text}]]` }, selection: { anchor: from + text.length + 2 }, userEvent: 'input.complete' })
      }
      if (wiki[1].startsWith('#')) {
        const headings = extractHeadings(context.state.doc.toString(), 6)
        return { from: context.pos - wiki[1].length + 1, options: headings.map(({ text, level }) => ({ label: text, detail: `H${level}`, apply: finish(text) })) }
      }
      const all = files()
      const counts = new Map<string, number>()
      for (const file of all) counts.set(noteName(file.name).toLowerCase(), (counts.get(noteName(file.name).toLowerCase()) ?? 0) + 1)
      return {
        from: context.pos - wiki[1].length,
        options: all.map((file) => {
          const name = noteName(file.name)
          const folder = file.relativePath.slice(0, -file.name.length - 1)
          const text = (counts.get(name.toLowerCase()) ?? 0) > 1 && folder ? noteName(file.relativePath).replaceAll('\\', '/') : name
          return { label: name, detail: folder, apply: finish(text) }
        }),
        validFor: /^[^[\]|#]*$/,
      }
    }

    const link = /\]\(([^()\s]*)$/.exec(before)
    if (link && !/^(?:[a-z][a-z\d+.-]*:|#)/i.test(link[1])) {
      return {
        from: context.pos - link[1].length,
        options: files().map((file) => ({ label: relativeHref(currentPath(), file.path), detail: file.rootName })),
        validFor: /^[^()\s]*$/,
      }
    }

    const tag = /(?:^|[\s(])#([\p{L}\p{N}_][\p{L}\p{M}\p{N}_/-]*)$/u.exec(before)
    if (tag) {
      const known = await tags()
      return { from: context.pos - tag[1].length, options: known.filter((name) => name !== tag[1]).map((name) => ({ label: name, type: 'keyword' })), validFor: /^[\p{L}\p{M}\p{N}_/-]*$/u }
    }
    return null
  }
}
