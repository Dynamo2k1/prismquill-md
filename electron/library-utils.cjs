const path = require('node:path')

/**
 * Picks the single-file root that can be dropped to make room for a new one: the least recently used
 * file root that has no open tab. Folders are never evicted because the user added them on purpose.
 */
function pickEvictableRoot(roots, openPaths) {
  const open = new Set(openPaths)
  let candidate = null
  for (const root of roots) {
    if (root.kind !== 'file' || open.has(root.rootPath)) continue
    if (!candidate || (root.lastUsed ?? 0) < (candidate.lastUsed ?? 0)) candidate = root
  }
  return candidate
}

/** Strips characters that are unsafe or awkward in a file name; returns '' when nothing usable remains. */
function sanitizeFileName(name) {
  return String(name ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s-]+|[.\s]+$/g, '')
    .slice(0, 120)
}

/** Validates a new name typed by the user for a file or folder inside an existing directory. */
function validateEntryName(name) {
  if (typeof name !== 'string') throw new Error('Enter a name.')
  const trimmed = name.trim()
  if (!trimmed) throw new Error('Enter a name.')
  if (trimmed === '.' || trimmed === '..' || /[\\/]/.test(trimmed)) throw new Error('Names cannot contain slashes.')
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(trimmed)) throw new Error('Names cannot contain control characters.')
  if (trimmed.length > 200) throw new Error('That name is too long.')
  return trimmed
}

/** Adds the .md extension unless the name already ends in a Markdown extension. */
function withMarkdownExtension(name) {
  return /\.(md|markdown)$/i.test(name) ? name : `${name}.md`
}

/** Builds the relative path used in Markdown for an asset saved next to a document. */
function assetFileName(documentPath, extension, now = new Date()) {
  const base = sanitizeFileName(path.basename(documentPath, path.extname(documentPath))).replace(/\s+/g, '-') || 'image'
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-')
  return `${base}-${stamp}${extension}`
}

module.exports = { pickEvictableRoot, sanitizeFileName, validateEntryName, withMarkdownExtension, assetFileName }
