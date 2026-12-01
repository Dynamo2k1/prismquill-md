import { describe, expect, it } from 'vitest'
import { errorMessage } from './errors'

describe('errorMessage', () => {
  it('strips the Electron IPC prefix', () => {
    const error = new Error("Error invoking remote method 'workspace:choose-file': Error: Close a folder first.")
    expect(errorMessage(error, 'fallback')).toBe('Close a folder first.')
  })

  it('keeps plain messages and falls back when empty', () => {
    expect(errorMessage(new Error('Disk full'), 'fallback')).toBe('Disk full')
    expect(errorMessage(null, 'fallback')).toBe('fallback')
    expect(errorMessage(new Error("Error invoking remote method 'x': Error: "), 'fallback')).toBe('fallback')
  })
})
