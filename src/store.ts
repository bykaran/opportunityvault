import { demoDB, emptyDB, hasSupabase, nowIso, supabase, TABLES, type DB, type TableName } from './lib';

const LOCAL_KEY = 'ov-db-v2';
let userId = '';
export const setStoreUser = (id: string) => { userId = id; };

/** Turn database errors into messages a person can act on. */
export function friendlyError(e: unknown): string {
  const err = e as { message?: string; code?: string; status?: number } | null;
  const msg = err?.message ?? (typeof e === 'string' ? e : 'Something went wrong.');
  if (err?.code === '42501' || err?.status === 403 || /permission denied/i.test(msg))
    return 'Database permission denied. In Supabase, open SQL Editor and run supabase/003_grants_and_triggers.sql once, then reload this page.';
  if (err?.code === 'PGRST205' || err?.code === '42P01' || /could not find the table|does not exist/i.test(msg))
    return 'The database tables are missing. In Supabase, open SQL Editor and run supabase/schema.sql, then supabase/003_grants_and_triggers.sql.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return 'Could not reach the server. Check your internet connection and try again.';
  return msg;
}

const REQUIRED = new Set(['id', 'title', 'institution', 'category', 'status', 'deadline_type', 'source_type', 'name', 'content', 'remind_at', 'action', 'opportunity_id', 'collection_id', 'tag_id', 'user_id']);
const NULLABLE_DATES = new Set(['deadline', 'start_date', 'applied_at', 'interview_at', 'archived_at']);

/** Database rows use null for empty values; the app works with empty strings. */
function fromDb<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[k] = v === null ? (k === 'details' || k === 'extraction_metadata' ? {} : k === 'is_completed' ? false : '') : v;
  for (const k of ['deadline', 'start_date', 'applied_at']) if (typeof out[k] === 'string') out[k] = (out[k] as string).slice(0, 10);
  return out as T;
}
function toDb(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === undefined) continue;
    if (v === '' && (NULLABLE_DATES.has(k) || !REQUIRED.has(k))) out[k] = null;
    else out[k] = v;
  }
  return out;
}

/* ---------- local preview storage ---------- */
function readLocal(): DB {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) return { ...emptyDB(), ...JSON.parse(raw) };
  } catch { /* fall through to demo data */ }
  const d = demoDB();
  writeLocal(d);
  return d;
}
function writeLocal(db: DB) { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(db)); } catch { /* storage full or blocked */ } }

/** Columns shown in lists. Long text (description, requirements) is fetched only on the detail page. */
const LIGHT = 'id,user_id,title,institution,department,category,country,city,location,research_area,funding_info,salary,contact_name,contact_email,application_url,source_url,deadline,deadline_type,start_date,status,source_type,captured_at,created_at,updated_at,archived_at';
const BATCH = 1000; // Supabase returns at most 1000 rows per request

async function fetchAll(table: TableName, columns: string, order?: string): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; from < 20000; from += BATCH) {
    let q = supabase!.from(table).select(columns).range(from, from + BATCH - 1);
    if (order) q = q.order(order, { ascending: false });
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...((data ?? []) as unknown as Record<string, unknown>[]));
    if (!data || data.length < BATCH) break;
  }
  return rows;
}

export async function loadAll(): Promise<DB> {
  if (!hasSupabase) return readLocal();
  if (!supabase) return emptyDB();
  const db = emptyDB() as unknown as Record<string, unknown[]>;
  const lazy = new Set<TableName>(['notes', 'activity_logs']); // loaded per opportunity on the detail page
  await Promise.all(TABLES.filter(t => !lazy.has(t)).map(async t => {
    const rows = await fetchAll(t, t === 'opportunities' ? LIGHT : '*', t === 'opportunities' ? 'created_at' : undefined);
    db[t] = rows.map(x => fromDb(x));
  }));
  return db as unknown as DB;
}

/** Everything the detail page needs for one opportunity (full text, notes, history). */
export async function loadDetail(id: string) {
  if (!hasSupabase || !supabase) return null;
  const [o, notes, logs] = await Promise.all([
    supabase.from('opportunities').select('*').eq('id', id).maybeSingle(),
    supabase.from('notes').select('*').eq('opportunity_id', id).order('created_at', { ascending: false }).limit(200),
    supabase.from('activity_logs').select('*').eq('opportunity_id', id).order('created_at', { ascending: false }).limit(200),
  ]);
  for (const r of [o, notes, logs]) if (r.error) throw r.error;
  return {
    opportunity: o.data ? fromDb<import('./lib').Opportunity>(o.data as Record<string, unknown>) : null,
    notes: (notes.data ?? []).map(x => fromDb<import('./lib').Note>(x as Record<string, unknown>)),
    logs: (logs.data ?? []).map(x => fromDb<import('./lib').Activity>(x as Record<string, unknown>)),
  };
}

export type PageQuery = { q: string; category: string; country: string; status: string; collectionId: string; sort: string; showArchived: boolean; page: number; size: number };
const cleanTerm = (s: string) => s.replace(/[,()%*_\\"'`:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

/** Server-side filtering, sorting and pagination of the library. */
export async function queryPage(f: PageQuery): Promise<{ rows: import('./lib').Opportunity[]; total: number }> {
  if (!supabase) return { rows: [], total: 0 };
  let ids: string[] | null = null;
  const intersect = (list: string[]) => { ids = ids ? ids.filter(x => list.includes(x)) : list; };
  if (f.collectionId) {
    const { data, error } = await supabase.from('opportunity_collections').select('opportunity_id').eq('collection_id', f.collectionId).limit(5000);
    if (error) throw error; intersect((data ?? []).map(r => r.opportunity_id as string));
  }
  const term = cleanTerm(f.q);
  let tagOppIds: string[] = [];
  if (term) {
    const { data: tags, error } = await supabase.from('tags').select('id').ilike('name', `%${term}%`).limit(50);
    if (error) throw error;
    if (tags?.length) {
      const { data: links, error: e2 } = await supabase.from('opportunity_tags').select('opportunity_id').in('tag_id', tags.map(t => t.id as string)).limit(5000);
      if (e2) throw e2; tagOppIds = (links ?? []).map(l => l.opportunity_id as string);
    }
  }
  let q = supabase.from('opportunities').select(LIGHT, { count: 'exact' });
  if (ids) { if (!(ids as string[]).length) return { rows: [], total: 0 }; q = q.in('id', ids); }
  if (!f.showArchived) q = q.is('archived_at', null);
  if (f.category) q = q.eq('category', f.category);
  if (f.country) q = q.eq('country', f.country);
  if (f.status) q = q.eq('status', f.status);
  if (term) {
    const p = `%${term}%`;
    const parts = ['title', 'institution', 'department', 'location', 'research_area'].map(c => `${c}.ilike."${p}"`);
    if (tagOppIds.length) parts.push(`id.in.(${tagOppIds.join(',')})`);
    q = q.or(parts.join(','));
  }
  q = f.sort === 'deadline' ? q.order('deadline', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false })
    : f.sort === 'title' ? q.order('title', { ascending: true }) : q.order('created_at', { ascending: false });
  const from = f.page * f.size;
  const { data, error, count } = await q.range(from, from + f.size - 1);
  if (error) throw error;
  return { rows: (data ?? []).map(x => fromDb<import('./lib').Opportunity>(x as unknown as Record<string, unknown>)), total: count ?? 0 };
}

export async function saveRow<T extends { id: string }>(table: TableName, row: T): Promise<T> {
  if (!hasSupabase) {
    const db = readLocal() as unknown as Record<string, { id: string }[]>;
    const list = db[table];
    const i = list.findIndex(x => x.id === row.id);
    const stored = { ...row, updated_at: nowIso() };
    if (i >= 0) list[i] = stored; else list.unshift(stored);
    writeLocal(db as unknown as DB);
    return stored;
  }
  if (!userId) throw new Error('Your session has expired. Please sign in again.');
  const payload = toDb({ ...row, user_id: userId });
  const { data, error } = await supabase!.from(table).upsert(payload).select().single();
  if (error) throw error;
  return fromDb<T>(data as Record<string, unknown>);
}

export async function deleteRow(table: TableName, id: string): Promise<void> {
  if (!hasSupabase) {
    const db = readLocal();
    (db[table] as { id: string }[]) = (db[table] as { id: string }[]).filter(x => x.id !== id) as never;
    // local mode has no foreign keys, so cascade by hand
    if (table === 'opportunities') for (const t of ['opportunity_collections', 'opportunity_tags', 'applications', 'notes', 'reminders', 'activity_logs'] as const)
      (db[t] as { opportunity_id: string }[]) = (db[t] as { opportunity_id: string }[]).filter(x => x.opportunity_id !== id) as never;
    if (table === 'collections') db.opportunity_collections = db.opportunity_collections.filter(x => x.collection_id !== id);
    if (table === 'tags') db.opportunity_tags = db.opportunity_tags.filter(x => x.tag_id !== id);
    writeLocal(db);
    return;
  }
  const { error } = await supabase!.from(table).delete().eq('id', id);
  if (error) throw error;
}

export function clearLocal() { try { localStorage.removeItem(LOCAL_KEY); } catch { /* ignore */ } }
