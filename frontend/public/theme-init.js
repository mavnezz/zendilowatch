// Applies the colour scheme before the first paint, so dark mode does not
// flash. Must stay in sync with src/shared/lib/theme.ts.
try {
  // logdock.theme: from before the rename, until main.ts moves it over.
  const stored = localStorage.getItem('zendilowatch.theme') ?? localStorage.getItem('logdock.theme')
  const dark =
    stored === 'dark' ||
    (stored !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
} catch {
  // Storage unavailable: stay light.
}
