import { extractFromHtml, canonicalUrl } from './extract-core.mjs';
import { DEFAULTS } from './config.js';
const $ = id => document.getElementById(id);
const CATS = ['PhD', 'Postdoc', 'Research job', 'Fellowship', 'Internship', 'Industry job', 'Other'];
let cfg = {}, session = null, page = null, extracted = null;
const say = (t, c = 'err') => { $('msg').textContent = t; $('msg').className = c; };
const uuid = () => crypto.randomUUID();

async function api(path, { method = 'GET', body, prefer } = {}) {
  const res = await fetch(`${cfg.url}${path}`, { method, headers: { apikey: cfg.key, Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) }, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 401) { await refresh(); return api(path, { method, body, prefer }); }
  if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(res.status === 403 ? 'Permission denied. Run supabase/003_grants_and_triggers.sql in your project.' : e.message || `Request failed (${res.status})`); }
  return res.status === 204 ? null : res.json().catch(() => null);
}
async function authCall(grant, body) {
  const r = await fetch(`${cfg.url}/auth/v1/token?grant_type=${grant}`, { method: 'POST', headers: { apikey: cfg.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error_description || j.msg || 'Sign-in failed'); return j;
}
async function refresh() {
  try { session = await authCall('refresh_token', { refresh_token: session.refresh_token }); await chrome.storage.local.set({ session }); }
  catch { session = null; await chrome.storage.local.remove('session'); throw new Error('Session expired. Please sign in again.'); }
}

async function readPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:/.test(tab.url || '')) throw new Error('Open a normal web page (http/https) and try again.');
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => ({ html: document.documentElement.outerHTML.slice(0, 1500000), url: location.href }) });
  return result;
}

async function init() {
  const stored = await chrome.storage.local.get(['appUrl', 'url', 'key', 'session']);
  Object.assign(cfg, { appUrl: stored.appUrl || DEFAULTS.appUrl, url: stored.url || DEFAULTS.url, key: stored.key || DEFAULTS.key, session: stored.session });
  session = cfg.session || null;
  $('opt').onclick = e => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
  $('open').onclick = e => { e.preventDefault(); if (cfg.appUrl) chrome.tabs.create({ url: cfg.appUrl }); };
  $('out').onclick = async e => { e.preventDefault(); await chrome.storage.local.remove('session'); session = null; location.reload(); };
  if (!cfg.url || !cfg.key) { say('Set your Supabase URL and anon key in Settings first.', 'warn'); return; }
  if (!session) { $('login').hidden = false; $('login').onsubmit = async e => { e.preventDefault(); try { session = await authCall('password', { email: $('em').value, password: $('pw').value }); await chrome.storage.local.set({ session }); location.reload(); } catch (x) { say(x.message); } }; return; }
  try { page = await readPage(); } catch (x) { say(x.message); return; }
  extracted = extractFromHtml(page.html, page.url);
  const f = extracted.fields;
  for (const c of CATS) { const o = document.createElement('option'); o.textContent = c; $('category').appendChild(o); }
  $('title').value = f.title || ''; $('institution').value = f.institution || ''; $('category').value = f.category || 'PhD';
  $('dtype').value = f.deadline_type || 'unknown'; $('deadline').value = f.deadline || ''; $('country').value = f.country || ''; $('city').value = f.city || '';
  const sync = () => { $('dwrap').hidden = $('dtype').value !== 'fixed'; }; $('dtype').onchange = sync; sync();
  $('save').hidden = false;
  try {
    const cols = await api('/rest/v1/collections?select=id,name&order=name');
    for (const c of cols) { const o = document.createElement('option'); o.value = c.id; o.textContent = c.name; $('collection').appendChild(o); }
    const canon = canonicalUrl(page.url);
    const dup = await api(`/rest/v1/opportunities?select=id,title&source_url=eq.${encodeURIComponent(canon)}`);
    if (dup.length) { say(`Already saved: "${dup[0].title}".`, 'warn'); $('btn').textContent = 'Open existing'; $('save').onsubmit = e => { e.preventDefault(); chrome.tabs.create({ url: `${cfg.appUrl}#/o/${dup[0].id}` }); }; return; }
  } catch (x) { say(x.message); return; }
  if (extracted.missing?.length) say(`Could not find: ${extracted.missing.join(', ')}. Fill in or leave blank.`, 'warn');
  $('save').onsubmit = async e => {
    e.preventDefault(); $('btn').disabled = true;
    try {
      const id = uuid(), now = new Date().toISOString(), dtype = $('dtype').value;
      const row = { id, user_id: (JSON.parse(atob(session.access_token.split('.')[1]))).sub, title: $('title').value.trim() || page.url, institution: $('institution').value.trim(), department: f.department || '', category: $('category').value,
        description: f.description || '', country: $('country').value.trim(), city: $('city').value.trim(), location: [$('city').value.trim(), $('country').value.trim()].filter(Boolean).join(', '),
        research_area: f.research_area || '', funding_info: f.funding_info || '', salary: f.salary || '', requirements: f.requirements || '', contact_name: f.contact_name || '', contact_email: f.contact_email || '',
        application_url: /^https?:\/\//i.test(f.application_url || '') ? f.application_url : null, source_url: canonicalUrl(page.url), deadline: dtype === 'fixed' && $('deadline').value ? $('deadline').value : null, deadline_type: dtype, start_date: f.start_date || null,
        status: 'Saved', source_type: 'extension', captured_at: now, extraction_metadata: { method: extracted.method, confidence: extracted.confidence } };
      for (const k of Object.keys(row)) if (row[k] === '' && ['application_url', 'start_date', 'contact_email'].includes(k)) row[k] = null;
      await api('/rest/v1/opportunities', { method: 'POST', body: row, prefer: 'return=minimal' });
      const cid = $('collection').value;
      let allTags = null;
      if (cid) await api('/rest/v1/opportunity_collections', { method: 'POST', body: { id: uuid(), user_id: row.user_id, opportunity_id: id, collection_id: cid }, prefer: 'return=minimal' });
      for (const name of $('tags').value.split(',').map(s => s.trim()).filter(Boolean)) {
        allTags = allTags || await api('/rest/v1/tags?select=id,name&limit=1000');
        let t = allTags.find(x => x.name.toLowerCase() === name.toLowerCase());
        if (!t) { t = { id: uuid(), name }; await api('/rest/v1/tags', { method: 'POST', body: { id: t.id, user_id: row.user_id, name }, prefer: 'return=minimal' }); allTags.push(t); }
        await api('/rest/v1/opportunity_tags', { method: 'POST', body: { id: uuid(), user_id: row.user_id, opportunity_id: id, tag_id: t.id }, prefer: 'return=minimal' });
      }
      await api('/rest/v1/activity_logs', { method: 'POST', body: { id: uuid(), user_id: row.user_id, opportunity_id: id, action: 'created', details: { source: 'extension' } }, prefer: 'return=minimal' }).catch(() => {});
      say('Saved!', 'ok'); $('save').hidden = true;
      if (cfg.appUrl) { $('open').textContent = 'View in vault'; $('open').onclick = ev => { ev.preventDefault(); chrome.tabs.create({ url: `${cfg.appUrl}#/o/${id}` }); }; }
    } catch (x) { say(x.message); $('btn').disabled = false; }
  };
}
init();
