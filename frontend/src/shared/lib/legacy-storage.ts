// The app was called Logdock before; what a browser remembered under the old
// name (theme, language, scope, filters, sidebar) moves over once. Imported
// first in main.ts, before anything reads its settings.

const LEGACY = 'logdock.'
const CURRENT = 'zendilowatch.'

export function moveLegacyKeys(storage: Storage): void {
  const legacy: string[] = []
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index)
    if (key?.startsWith(LEGACY)) legacy.push(key)
  }
  for (const key of legacy) {
    const renamed = CURRENT + key.slice(LEGACY.length)
    const value = storage.getItem(key)
    if (value !== null && storage.getItem(renamed) === null) storage.setItem(renamed, value)
    storage.removeItem(key)
  }
}

try {
  moveLegacyKeys(localStorage)
} catch {
  // No storage (private mode, blocked): nothing to move.
}
