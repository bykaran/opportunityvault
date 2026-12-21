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

export async function loadAll(): Promise<DB> {
  if (!hasSupabase) return readLocal();
  if (!supabase) return emptyDB();
  const results = await Promise.all(TABLES.map(t => {
    const q = supabase!.from(t).select('*');
    return t === 'opportunities' ? q.order('created_at', { ascending: false }) : q;
  }));
  const db = emptyDB() as unknown as Record<string, unknown[]>;
  results.forEach((r, i) => {
    if (r.error) throw r.error;
    db[TABLES[i]] = (r.data ?? []).map(x => fromDb(x as Record<string, unknown>));
  });
  return db as unknown as DB;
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
