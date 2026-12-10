import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  site: 'https://minjarul1.github.io',
  base: '/nexus',
  // These lists are now part of the searchable home page.
  redirects: {
    '/findings': '/nexus/',
    '/library': '/nexus/',
  },
  security: {
    // GitHub Pages cannot send headers, so Astro writes this policy into each
    // page. Scripts and styles may only come from this site; saved bookmarks
    // may show a preview picture from any https address.
    csp: {
      directives: [
        "default-src 'none'",
        "img-src 'self' https:",
        "font-src 'self'",
        "connect-src 'self'",
        "manifest-src 'self'",
        "base-uri 'none'",
        "form-action 'none'",
      ],
    },
  },
  // Highlighted code would need inline styles, which the policy above blocks.
  // Smart punctuation would turn the -- in saved commands into a dash.
  markdown: { syntaxHighlight: false, smartypants: false },
  vite: { plugins: [tailwindcss()] },
});
