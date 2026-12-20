import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// On GitHub Pages a project site lives at https://USER.github.io/REPO/,
// so assets need that prefix. Locally (npm run dev) the base stays '/'.
const repo = process.env.GITHUB_REPOSITORY?.split('/')[1];
const base = process.env.GITHUB_ACTIONS && repo && !repo.endsWith('.github.io') ? `/${repo}/` : '/';

export default defineConfig({ base, plugins: [react()] });
