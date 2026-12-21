import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// On GitHub Pages a project site lives at https://USER.github.io/REPO/,
// so assets need that prefix. Locally (npm run dev) the base stays '/'.
const repo = process.env.GITHUB_REPOSITORY?.split('/')[1];
const base = process.env.GITHUB_ACTIONS && repo && !repo.endsWith('.github.io') ? `/${repo}/` : '/';

// Content-Security-Policy is added to production builds only (the dev server needs inline scripts for hot reload).
const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://*.supabase.co; object-src 'none'; base-uri 'self'; form-action 'self'";
const securityHeaders = {
  name: 'ov-csp', apply: 'build' as const,
  transformIndexHtml: (html: string) => html.replace('<title>', `<meta http-equiv="Content-Security-Policy" content="${csp}" />\n    <meta name="referrer" content="strict-origin-when-cross-origin" />\n    <title>`),
};

export default defineConfig({ base, plugins: [react(), securityHeaders] });
