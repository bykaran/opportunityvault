// Dependency-free vacancy extractor. Works on a raw HTML string, so the same code runs
// in the Supabase Edge Function (fetched HTML), the Chrome extension (page HTML) and Node tests.
// Order of trust: JSON-LD JobPosting > Open Graph > standard HTML metadata > page text heuristics.
// Everything returned is a suggestion the user reviews and edits before saving.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '-', mdash: '-', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', hellip: '...' };
export function decodeEntities(s) {
  return String(s ?? '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function htmlToText(html) {
  return decodeEntities(String(html ?? '')
    .replace(/<(script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\f\v\u00a0]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseAttrs(tag) {
  const attrs = {};
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m;
  while ((m = re.exec(tag))) attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  return attrs;
}

export function readMeta(html) {
  const meta = {};
  for (const tag of String(html).match(/<meta\s[^>]*>/gi) ?? []) {
    const a = parseAttrs(tag);
    const key = (a.property || a.name || a.itemprop || '').toLowerCase();
    if (key && a.content && !(key in meta)) meta[key] = a.content.trim();
  }
  return meta;
}

function jsonLdBlocks(html) {
  const out = [];
  const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    try { out.push(JSON.parse(m[1].trim().replace(/^<!\[CDATA\[|\]\]>$/g, ''))); } catch { /* ignore broken JSON-LD */ }
  }
  return out;
}

function flatten(node, acc = []) {
  if (Array.isArray(node)) node.forEach(n => flatten(n, acc));
  else if (node && typeof node === 'object') {
    acc.push(node);
    if (node['@graph']) flatten(node['@graph'], acc);
  }
  return acc;
}

function findJobPosting(html) {
  for (const block of jsonLdBlocks(html)) {
    for (const n of flatten(block)) {
      const t = [].concat(n['@type'] ?? []);
      if (t.includes('JobPosting')) return n;
    }
  }
  return null;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const iso = (y, m, d) => {
  if (!(y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** Parse one date written in a common European or ISO format. Returns yyyy-mm-dd or ''. */
export function parseDate(s) {
  const t = String(s ?? '').trim();
  let m;
  if ((m = t.match(/(\d{4})-(\d{2})-(\d{2})/))) return iso(+m[1], +m[2], +m[3]);
  if ((m = t.match(new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?${MONTH_RE}\\.?,?\\s+(\\d{4})`, 'i')))) return iso(+m[3], MONTHS[m[2].slice(0, 4).toLowerCase().replace(/^sept$/, 'sep').slice(0, 3)], +m[1]);
  if ((m = t.match(new RegExp(`${MONTH_RE}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`, 'i')))) return iso(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
  if ((m = t.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/))) return iso(+m[3], +m[2], +m[1]); // day first, as used in Europe
  return '';
}

const DATE_ANY = `(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}(?:st|nd|rd|th)?\\s*(?:of\\s+)?${MONTH_RE}\\.?,?\\s+\\d{4}|${MONTH_RE}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\d{1,2}[./]\\d{1,2}[./]\\d{4})`;
const DEADLINE_RE = new RegExp(`(?:application\\s+deadline|deadline(?:\\s+for\\s+applications?)?|closing\\s+date|apply\\s+(?:by|before|no\\s+later\\s+than)|applications?\\s+(?:must\\s+be\\s+received|close[sd]?|are\\s+accepted)\\s+(?:by|on|until)|last\\s+day\\s+to\\s+apply|ansøgningsfrist|bewerbungsfrist)[^\\n]{0,60}?(${DATE_ANY})`, 'i');


/** Read "Label: value" pairs whether they sit on one line or on two (label line, then value line), as on EURAXESS. */
export function labelValue(text, labels) {
  const lines = String(text).split(/\n/).map(l => l.trim());
  const re = new RegExp(`^(?:${labels.join('|')})\\s*[:：]?\\s*(.*)$`, 'i');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (!m) continue;
    let v = m[1].trim();
    if (!v) for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) if (lines[j]) { v = lines[j]; break; }
    if (v) return v.slice(0, 300);
  }
  return '';
}
const DEADLINE_LABELS = ['application\\s+deadline', 'deadline(?:\\s+for\\s+applications?)?', 'closing\\s+date', 'application\\s+closing\\s+date', 'applications?\\s+close', 'last\\s+day\\s+to\\s+apply', 'ansøgningsfrist', 'bewerbungsfrist', 'bewerbungsschluss', 'date\\s+limite'];
function deadlineFromHtml(html, text) {
  const v = labelValue(text, DEADLINE_LABELS);
  if (v) { const d = parseDate(v); if (d) return d; }
  const m = html.match(/(?:application\s+deadline|closing\s+date|deadline)[\s\S]{0,500}?datetime=["'](\d{4}-\d{2}-\d{2})/i);
  return m ? parseDate(m[1]) : '';
}

export function guessCategory(text) {
  const t = text.toLowerCase();
  if (/post-?\s?doc|postdoctoral/.test(t)) return 'Postdoc';
  if (/\bph\.?\s?d\b|doctoral|doctorate|\bdoctor of philosophy/.test(t)) return 'PhD';
  if (/fellowship|marie\s+(sk|curie)|msca|humboldt|stipend\b/.test(t)) return 'Fellowship';
  if (/internship|\bintern\b|trainee|working student|werkstudent/.test(t)) return 'Internship';
  if (/research (assistant|associate|engineer|scientist|fellow)|\bresearcher\b|scientific (staff|employee)|wissenschaftlich/.test(t)) return 'Research job';
  return '';
}

const TLD_COUNTRY = { dk: 'Denmark', de: 'Germany', nl: 'Netherlands', se: 'Sweden', no: 'Norway', fi: 'Finland', ch: 'Switzerland', at: 'Austria', be: 'Belgium', fr: 'France', pl: 'Poland', es: 'Spain', it: 'Italy', ie: 'Ireland', uk: 'United Kingdom', pt: 'Portugal', cz: 'Czechia', gr: 'Greece' };
const clean = (s, max = 300) => decodeEntities(String(s ?? '')).replace(/\s+/g, ' ').trim().slice(0, max);
const first = (...vals) => vals.find(v => typeof v === 'string' && v.trim()) ?? '';

function salaryText(b) {
  if (!b) return '';
  if (typeof b === 'string') return clean(b, 120);
  const v = b.value ?? {};
  const cur = b.currency ?? v.currency ?? '';
  const unit = v.unitText ? ` per ${String(v.unitText).toLowerCase()}` : '';
  if (v.minValue != null && v.maxValue != null) return `${v.minValue}-${v.maxValue} ${cur}${unit}`.trim();
  const one = v.value ?? (typeof b.value === 'number' ? b.value : null);
  return one != null ? `${one} ${cur}${unit}`.trim() : '';
}

/** Remove the common " | Site name" or " - Site name" title suffix. */
function tidyTitle(t, siteName) {
  let s = clean(t, 250);
  if (siteName) s = s.replace(new RegExp(`\\s*[|\\-–—:]\\s*${siteName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '');
  const parts = s.split(/\s+[|–—]\s+/);
  return parts.length > 1 && parts[0].length > 12 ? parts[0] : s;
}

export function canonicalUrl(raw) {
  try {
    const u = new URL(String(raw).trim());
    if (!/^https?:$/.test(u.protocol)) return String(raw).trim();
    u.hash = '';
    u.hostname = u.hostname.toLowerCase();
    if ((u.protocol === 'https:' && u.port === '443') || (u.protocol === 'http:' && u.port === '80')) u.port = '';
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_|ref$|source$|trk)/i.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
    return u.toString();
  } catch { return String(raw ?? '').trim(); }
}

export function extractFromHtml(html, url = '') {
  html = String(html ?? '').slice(0, 2_500_000);
  const meta = readMeta(html);
  const job = findJobPosting(html);
  const f = {}, conf = {}, how = {};
  const set = (key, value, confidence, method) => {
    if (value && !f[key]) { f[key] = value; conf[key] = confidence; how[key] = method; }
  };
  let host = '';
  try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* no url */ }

  const titleTag = clean(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
  const h1 = clean(htmlToText(html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? ''));
  const site = clean(meta['og:site_name'] ?? '');

  // 1. JSON-LD JobPosting
  if (job) {
    set('title', clean(job.title), 0.97, 'json-ld');
    const org = job.hiringOrganization;
    set('institution', clean(typeof org === 'string' ? org : org?.name), 0.95, 'json-ld');
    const loc = [].concat(job.jobLocation ?? [])[0];
    const addr = loc?.address ?? {};
    const country = typeof addr.addressCountry === 'string' ? addr.addressCountry : addr.addressCountry?.name;
    set('city', clean(addr.addressLocality), 0.9, 'json-ld');
    set('country', clean(country), 0.85, 'json-ld');
    set('description', htmlToText(String(job.description ?? '')).slice(0, 8000), 0.95, 'json-ld');
    set('deadline', parseDate(job.validThrough), 0.9, 'json-ld');
    set('start_date', parseDate(job.jobStartDate), 0.8, 'json-ld');
    set('salary', salaryText(job.baseSalary), 0.85, 'json-ld');
    set('department', clean(org?.department?.name ?? job.department ?? ''), 0.6, 'json-ld');
    const emp = [].concat(job.employmentType ?? []).join(' ');
    set('category', guessCategory(`${job.title ?? ''} ${emp}`), 0.8, 'json-ld');
    if (job.directApply === true || job.url) set('application_url', clean(job.url, 500), 0.6, 'json-ld');
  }

  // 2/3. Open Graph + standard metadata + document structure
  set('title', tidyTitle(first(meta['og:title'], meta['twitter:title']), site), 0.8, 'open-graph');
  set('title', h1, 0.7, 'h1');
  set('title', tidyTitle(titleTag, site), 0.6, 'title-tag');

  const body = html.match(/<(main|article)\b[\s\S]*?<\/\1>/i)?.[0] ?? html.match(/<body[\s\S]*<\/body>/i)?.[0] ?? html;
  const text = htmlToText(body);
  set('description', clean(first(meta['og:description'], meta['description'], meta['twitter:description']), 1500) && text.length < 400 ? clean(first(meta['og:description'], meta['description']), 1500) : '', 0.6, 'metadata');
  set('description', text.slice(0, 6000), 0.55, 'page-text');
  set('description', clean(first(meta['og:description'], meta['description']), 1500), 0.5, 'metadata');

  // 4. Text heuristics
  const labelled = deadlineFromHtml(html, text);
  if (labelled) set('deadline', labelled, 0.85, 'labelled-field');
  const dl = text.match(DEADLINE_RE);
  if (dl) set('deadline', parseDate(dl[1]), /\d{4}-\d{2}-\d{2}/.test(dl[1]) ? 0.75 : 0.65, 'page-text');
  // Labelled fields used by EURAXESS and similar portals
  set('institution', clean(labelValue(text, ['organisation\\s*/\\s*company', 'organization\\s*/\\s*company', 'organisation', 'employer', 'hiring\\s+organi[sz]ation', 'university', 'institution'])), 0.85, 'labelled-field');
  set('department', clean(labelValue(text, ['department', 'faculty', 'institute', 'division'])), 0.7, 'labelled-field');
  set('country', clean(labelValue(text, ['country'])), 0.85, 'labelled-field');
  set('city', clean(labelValue(text, ['city', 'work\\s+location', 'location'])), 0.5, 'labelled-field');
  set('research_area', clean(labelValue(text, ['research\\s+field', 'field\\s+of\\s+research', 'research\\s+area'])), 0.8, 'labelled-field');
  set('start_date', parseDate(labelValue(text, ['(?:expected\\s+)?start\\s+date', 'starting\\s+date', 'job\\s+start'])), 0.7, 'labelled-field');
  set('salary', clean(labelValue(text, ['salary', 'gross\\s+salary', 'remuneration'])), 0.6, 'labelled-field');
  set('funding_info', clean(labelValue(text, ['funding', 'funding\\s+notes', 'scholarship'])), 0.6, 'labelled-field');
  set('institution', site, 0.7, 'open-graph');
  set('institution', clean(meta['author'] ?? meta['application-name'] ?? ''), 0.4, 'meta');
  if (host) set('institution', host, 0.25, 'domain');
  const positions = labelValue(text, ['positions?', 'researcher\\s+profile']);
  set('category', guessCategory(`${positions} ${f.title ?? ''}`), 0.75, 'labelled-field');
  const email = html.match(/mailto:([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i)?.[1] ?? text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
  set('contact_email', email ?? '', 0.5, 'page-text');
  set('category', guessCategory(`${f.title ?? ''} ${text.slice(0, 600)}`), 0.55, 'keywords');
  const fund = text.match(/[^.\n]{0,80}(fully funded|funded position|salary|stipend|scholarship|monthly gross)[^.\n]{0,100}/i)?.[0];
  set('funding_info', clean(fund ?? '', 200), 0.4, 'page-text');
  const req = text.match(/(?:requirements?|qualifications?|your profile|we expect|you have)[:\s]*\n([\s\S]{20,900}?)(?:\n\s*\n|$)/i)?.[1];
  set('requirements', clean(req ?? '', 900), 0.4, 'page-text');
  const tld = host.split('.').pop();
  if (!f.country && TLD_COUNTRY[tld]) set('country', TLD_COUNTRY[tld], 0.35, 'domain');

  if (!f.category) { f.category = job ? 'Industry job' : 'Other'; conf.category = 0.3; how.category = 'default'; }
  if (f.deadline) { f.deadline_type = 'fixed'; conf.deadline_type = conf.deadline; }
  else if (/rolling basis|until (the )?position is filled|open until filled|applications? (are )?reviewed as they/i.test(text)) { f.deadline_type = 'rolling'; conf.deadline_type = 0.6; }
  else { f.deadline_type = 'unknown'; conf.deadline_type = 0.3; } // never assume "no deadline"
  f.source_url = canonicalUrl(url);
  if (!f.application_url && url) f.application_url = '';

  const missing = ['title', 'institution', 'deadline', 'description'].filter(k => !f[k]);
  return { fields: f, confidence: conf, method: how, missing, structured: Boolean(job) };
}

/** True for addresses that must never be fetched by the server (SSRF protection). */
export function isPrivateAddress(ip) {
  const s = String(ip).toLowerCase();
  if (s.includes(':')) {
    if (s === '::1' || s === '::' || s.startsWith('fe80') || s.startsWith('fc') || s.startsWith('fd')) return true;
    const v4 = s.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return v4 ? isPrivateAddress(v4[1]) : false;
  }
  const p = s.split('.').map(Number);
  if (p.length !== 4 || p.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}

/** Cheap syntactic checks before any network access. Returns an error string or ''. */
export function urlProblem(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { return 'That does not look like a valid URL.'; }
  if (!/^https?:$/.test(u.protocol)) return 'Only http and https links can be imported.';
  if (u.username || u.password) return 'Links with embedded credentials are not allowed.';
  if (u.port && !['80', '443'].includes(u.port)) return 'Only standard web ports are allowed.';
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.') && !h.includes(':')) return 'Local and internal addresses are not allowed.';
  if (/^[\d.]+$/.test(h) || h.includes(':')) { if (isPrivateAddress(h.replace(/^\[|\]$/g, ''))) return 'Private network addresses are not allowed.'; }
  return '';
}
