// Keep in sync with src/lib/theme.ts.
try {
  var t = localStorage.getItem('folio-theme')
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t)
} catch {}
