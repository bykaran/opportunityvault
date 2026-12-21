
// ---------------------------------------------------------------------------
// Edge Function handler (the code above is shared/extract-core.mjs, inlined so the
// function is a single file you can paste into the Supabase dashboard).
// Protections: signed-in users only, http(s) only, standard ports, no private/internal
// addresses (checked on every redirect hop), 8 s timeout, 1.5 MB size cap, HTML only.
// Limitation: DNS is resolved once for checking and again by fetch(), so a hostile DNS
// server could in theory rebind between the two. Do not put internal services on this project's network.
// ---------------------------------------------------------------------------
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const MAX_BYTES = 1_500_000;
const MAX_HOPS = 4;

async function assertPublicHost(hostname: string) {
  const bare = hostname.replace(/^\[|\]$/g, '');
  if (/^[\d.]+$/.test(bare) || bare.includes(':')) {
    if (isPrivateAddress(bare)) throw new Error('Private network addresses are not allowed.');
    return;
  }
  const addrs: string[] = [];
  for (const type of ['A', 'AAAA'] as const) {
    try { addrs.push(...(await Deno.resolveDns(bare, type))); } catch { /* no record of this type */ }
  }
  if (!addrs.length) throw new Error('That address could not be resolved.');
  if (addrs.some(isPrivateAddress)) throw new Error('Private network addresses are not allowed.');
}

async function readLimited(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_BYTES) { await reader.cancel(); break; } // keep the first 1.5 MB
    chunks.push(value);
  }
  const buf = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.length; }
  const type = res.headers.get('content-type') ?? '';
  const charset = type.match(/charset=([\w-]+)/i)?.[1] ?? 'utf-8';
  try { return new TextDecoder(charset).decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}

async function fetchPage(startUrl: string) {
  let current = startUrl;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const problem = urlProblem(current);
    if (problem) throw new Error(problem);
    await assertPublicHost(new URL(current).hostname);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    let res: Response;
    try {
      res = await fetch(current, {
        redirect: 'manual',
        signal: ctrl.signal,
        headers: { 'User-Agent': 'OpportunityVaultBot/1.0 (personal library import)', Accept: 'text/html,application/xhtml+xml' },
      });
    } catch { throw new Error('The page did not respond in time or could not be reached.'); }
    finally { clearTimeout(timer); }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location')!, current).toString();
      continue;
    }
    if (!res.ok) throw new Error(`The website answered with status ${res.status}. It may require a login or block automated access.`);
    const type = res.headers.get('content-type') ?? '';
    if (!/text\/html|application\/xhtml/i.test(type)) throw new Error('That link is not a web page (HTML).');
    return { html: await readLimited(res), finalUrl: current };
  }
  throw new Error('Too many redirects.');
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Use POST.' }, 405);

  const authHeader = req.headers.get('Authorization') ?? '';
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user } } = await supabase.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''));
  if (!user) return json({ ok: false, error: 'Please sign in to import links.' }, 401);

  let url = '';
  try { url = String((await req.json()).url ?? '').trim(); } catch { return json({ ok: false, error: 'Invalid request.' }, 400); }
  if (!url || url.length > 2000) return json({ ok: false, error: 'Please provide a URL.' });
  const problem = urlProblem(url);
  if (problem) return json({ ok: false, error: problem });

  try {
    const { html, finalUrl } = await fetchPage(url);
    const result = extractFromHtml(html, finalUrl);
    return json({ ok: true, ...result, final_url: finalUrl, original_url: canonicalUrl(url) });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : 'Could not read that page.' });
  }
});
