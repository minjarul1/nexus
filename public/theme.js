// Loaded in <head> so the right theme is set before the first paint.
try {
  const saved = localStorage.getItem('nexus-theme');
  const dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
} catch { /* storage is blocked: keep the light theme */ }
