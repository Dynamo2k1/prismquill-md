import { flattenFiles } from './tree'
import type { LibraryRoot, TreeNode } from '../types'

const two = (value: number) => String(value).padStart(2, '0')

/** Writes a date with YYYY, MMMM, DD, dddd, HH, mm and similar parts; text in [brackets] stays as it is. */
export function formatDate(date: Date, format: string, locale?: string) {
  const name = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, options).format(date)
  return format.replace(/\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|DD|D|dddd|ddd|HH|H|mm|ss/g, (part, literal?: string) => {
    if (literal !== undefined) return literal
    switch (part) {
      case 'YYYY': return String(date.getFullYear())
      case 'YY': return two(date.getFullYear() % 100)
      case 'MMMM': return name({ month: 'long' })
      case 'MMM': return name({ month: 'short' })
      case 'MM': return two(date.getMonth() + 1)
      case 'M': return String(date.getMonth() + 1)
      case 'DD': return two(date.getDate())
      case 'D': return String(date.getDate())
      case 'dddd': return name({ weekday: 'long' })
      case 'ddd': return name({ weekday: 'short' })
      case 'HH': return two(date.getHours())
      case 'H': return String(date.getHours())
      case 'mm': return two(date.getMinutes())
      default: return two(date.getSeconds())
    }
  })
}

const ISO_DAY = 'YYYY-MM-DD'
export const dayName = (date: Date) => formatDate(date, ISO_DAY)

/** Fills in {{title}}, {{date}}, {{time}}, {{yesterday}} and {{tomorrow}}, and finds {{cursor}}. Anything else stays. */
export function fillTemplate(text: string, { title, now, locale }: { title: string; now: Date; locale?: string }) {
  const day = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, now.getHours(), now.getMinutes(), now.getSeconds())
  const filled = text.replace(/\{\{[ \t]*(title|date|time|yesterday|tomorrow)[ \t]*(?::([^{}\n]{1,100}))?\}\}/gi, (whole, key: string, format?: string) => {
    switch (key.toLowerCase()) {
      case 'title': return format ? whole : title
      case 'time': return formatDate(now, format?.trim() ?? 'HH:mm', locale)
      case 'yesterday': return formatDate(day(-1), format?.trim() ?? ISO_DAY, locale)
      case 'tomorrow': return formatDate(day(1), format?.trim() ?? ISO_DAY, locale)
      default: return formatDate(now, format?.trim() ?? ISO_DAY, locale)
    }
  })
  const marker = /\{\{[ \t]*cursor[ \t]*\}\}/i.exec(filled)
  const content = filled.replace(/\{\{[ \t]*cursor[ \t]*\}\}/gi, '')
  const before = content.slice(0, marker ? marker.index : content.length)
  return { content, line: before.split('\n').length, column: before.length - before.lastIndexOf('\n') - 1 }
}

export type Template = { path: string; label: string }

/** Markdown files in the library folder's own "Templates" folder. */
export function findTemplates(root: LibraryRoot | null | undefined): Template[] {
  const folder = root?.tree.find((node) => node.kind === 'directory' && /^_?templates?$/i.test(node.name))
  return flattenFiles(folder?.children ?? []).map((file) => ({
    path: file.path,
    label: file.relativePath.split(/[\\/]/).slice(1).join(' / ').replace(/\.(?:md|markdown)$/i, ''),
  }))
}

export const dailyTemplate = (templates: Template[]) => templates.find(({ label }) => /^daily(?:[ _-]?notes?)?$/i.test(label))

/** Uses the folder that is already there, such as Journal, otherwise a new one called Daily. */
export function dailyFolder(tree: TreeNode[]) {
  return tree.find((node) => node.kind === 'directory' && /^(?:daily(?:[ _-]?notes?)?|dailies|journal)$/i.test(node.name))?.name ?? 'Daily'
}
