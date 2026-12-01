const REMOTE_PREFIX = /^Error invoking remote method '[^']*':\s*(?:[A-Za-z]*Error:\s*)?/

/** Turns an IPC or runtime error into a short, human-readable message. */
export function errorMessage(error: unknown, fallback: string): string {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  const cleaned = text.replace(REMOTE_PREFIX, '').trim()
  return cleaned || fallback
}
