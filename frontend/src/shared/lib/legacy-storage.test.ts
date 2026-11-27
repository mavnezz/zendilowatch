import { beforeEach, describe, expect, it } from 'vitest'

import { moveLegacyKeys } from './legacy-storage'

describe('moveLegacyKeys', () => {
  beforeEach(() => localStorage.clear())

  it('moves what was remembered under the old name', () => {
    localStorage.setItem('logdock.theme', 'dark')
    localStorage.setItem('logdock.filters/logs', '{"level":"error"}')
    localStorage.setItem('other', 'kept')
    moveLegacyKeys(localStorage)
    expect(localStorage.getItem('zendilowatch.theme')).toBe('dark')
    expect(localStorage.getItem('zendilowatch.filters/logs')).toBe('{"level":"error"}')
    expect(localStorage.getItem('logdock.theme')).toBeNull()
    expect(localStorage.getItem('other')).toBe('kept')
  })

  it('keeps what is already set under the new name', () => {
    localStorage.setItem('logdock.theme', 'dark')
    localStorage.setItem('zendilowatch.theme', 'light')
    moveLegacyKeys(localStorage)
    expect(localStorage.getItem('zendilowatch.theme')).toBe('light')
    expect(localStorage.getItem('logdock.theme')).toBeNull()
  })
})
