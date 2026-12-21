// Creates dist-extension/opportunityvault-extension.zip, ready to upload to the Chrome Web Store.
// It bakes your PUBLIC Supabase URL, anon key and app URL into config.js so users only have to sign in.
// Usage:  VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... APP_URL=https://you.github.io/opportunityvault/ npm run pack:extension
// (values are also read from .env). Never use the service_role key.
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const env = { ...process.env };
if (existsSync('.env')) for (const line of readFileSync('.env', 'utf8').split('\n')) { const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/); if (m && !(m[1] in env)) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }
const url = env.VITE_SUPABASE_URL, key = env.VITE_SUPABASE_ANON_KEY, appUrl = env.APP_URL || '';
if (!url || !key) { console.error('Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (in .env or the environment).'); process.exit(1); }
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)) { console.error('VITE_SUPABASE_URL should look like https://xxxx.supabase.co'); process.exit(1); }
try { if (JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString()).role === 'service_role') { console.error('That is a service_role key. Refusing to package it.'); process.exit(1); } } catch { /* not a JWT: fine */ }

const out = 'dist-extension', tmp = `${out}/pkg`;
rmSync(out, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
cpSync('extension', tmp, { recursive: true, filter: p => !/README|STORE_LISTING|\.DS_Store/.test(p) });
writeFileSync(`${tmp}/config.js`, `export const DEFAULTS = ${JSON.stringify({ appUrl, url, key })};\n`);
execFileSync('zip', ['-r', '-q', '../opportunityvault-extension.zip', '.'], { cwd: tmp });
console.log(`Created ${out}/opportunityvault-extension.zip`);
