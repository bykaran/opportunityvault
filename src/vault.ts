import { useCallback, useEffect, useRef, useState } from 'react';
import { canonicalUrl, type ExtractResult } from '../shared/extract-core.mjs';
import {
  emptyDB, hasSupabase, nowIso, placeOf, supabase, uid, type Application, type Collection, type DB, type Opportunity, type Reminder, type TableName,
} from './lib';
import { deleteRow, friendlyError, loadAll, loadDetail as fetchDetail, queryPage, saveRow, setStoreUser } from './store';

const upsertById = <T extends { id: string }>(list: T[], row: T): T[] => list.some(x => x.id === row.id) ? list.map(x => x.id === row.id ? row : x) : [row, ...list];

export type ImportResult = { ok: true; result: ExtractResult & { ai_used?: boolean; ai_error?: string; ai_fields?: string[]; ai_remaining?: number }; finalUrl: string } | { ok: false; error: string };

export function useVault() {
  const [db, setDbState] = useState<DB>(emptyDB());
  const dbRef = useRef(db);
  const [loading, setLoading] = useState(hasSupabase);
  const [error, setError] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [userId, setUserId] = useState('');
  const [recovery, setRecovery] = useState(false);
  const signedIn = !hasSupabase || Boolean(userId);

  const commit = useCallback((fn: (d: DB) => DB) => { dbRef.current = fn(dbRef.current); setDbState(dbRef.current); }, []);
  const reset = useCallback(() => { dbRef.current = emptyDB(); setDbState(dbRef.current); }, []);

  /* ---------- session ---------- */
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    const apply = (id: string, email: string) => { setStoreUser(id); setUserId(id); setUserEmail(email); };
    supabase.auth.getSession().then(({ data, error: e }) => {
      if (!alive) return;
      if (e) setError(friendlyError(e));
      if (data.session) apply(data.session.user.id, data.session.user.email ?? ''); else setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      if (session) apply(session.user.id, session.user.email ?? '');
      else { apply('', ''); reset(); setLoading(false); setError(''); }
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, [reset]);

  /* ---------- load data ---------- */
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    setLoading(true); setError('');
    loadAll().then(d => { if (alive) { dbRef.current = d; setDbState(d); } })
      .catch(e => { if (alive) setError(friendlyError(e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [signedIn, userId]);

  /* ---------- low-level writes ---------- */
  const put = useCallback(async <T extends { id: string }>(table: TableName, row: T): Promise<T> => {
    const saved = await saveRow(table, row);
    commit(d => ({ ...d, [table]: upsertById(d[table] as unknown as { id: string }[], saved) }) as DB);
    return saved;
  }, [commit]);
  const remove = useCallback(async (table: TableName, id: string) => {
    await deleteRow(table, id);
    commit(d => ({ ...d, [table]: (d[table] as unknown as { id: string }[]).filter(x => x.id !== id) }) as DB);
  }, [commit]);
  const log = useCallback((opportunity_id: string, action: string, details: Record<string, unknown> = {}) => {
    put('activity_logs', { id: uid(), opportunity_id, action, details, created_at: nowIso() }).catch(() => undefined);
  }, [put]);

  /* ---------- opportunities ---------- */
  const findDuplicate = useCallback((url: string, exceptId = '') => {
    const c = url ? canonicalUrl(url) : '';
    if (!c) return undefined;
    return dbRef.current.opportunities.find(o => o.id !== exceptId && o.source_url && canonicalUrl(o.source_url) === c);
  }, []);

  const syncTags = useCallback(async (oppId: string, names: string[]) => {
    const want: string[] = [];
    for (const n of names.map(x => x.trim()).filter(Boolean)) if (!want.some(w => w.toLowerCase() === n.toLowerCase())) want.push(n);
    const ids: string[] = [];
    for (const name of want) {
      let t = dbRef.current.tags.find(x => x.name.toLowerCase() === name.toLowerCase());
      if (!t) t = await put('tags', { id: uid(), name, created_at: nowIso() });
      ids.push(t.id);
    }
    const current = dbRef.current.opportunity_tags.filter(l => l.opportunity_id === oppId);
    for (const l of current) if (!ids.includes(l.tag_id)) await remove('opportunity_tags', l.id);
    for (const id of ids) if (!current.some(l => l.tag_id === id)) await put('opportunity_tags', { id: uid(), opportunity_id: oppId, tag_id: id, created_at: nowIso() });
  }, [put, remove]);

  const syncCollections = useCallback(async (oppId: string, collectionIds: string[]) => {
    const current = dbRef.current.opportunity_collections.filter(l => l.opportunity_id === oppId);
    for (const l of current) if (!collectionIds.includes(l.collection_id)) await remove('opportunity_collections', l.id);
    for (const id of collectionIds) if (!current.some(l => l.collection_id === id)) await put('opportunity_collections', { id: uid(), opportunity_id: oppId, collection_id: id, created_at: nowIso() });
  }, [put, remove]);

  const saveOpportunity = useCallback(async (input: Opportunity, tagNames: string[], collectionIds: string[]) => {
    for (const [label, u] of [['source link', input.source_url], ['application link', input.application_url]] as const)
      if (u.trim() && !/^https?:\/\//i.test(u.trim())) throw new Error(`The ${label} must start with http:// or https://`);
    const isNew = !dbRef.current.opportunities.some(o => o.id === input.id);
    const dup = findDuplicate(input.source_url, input.id);
    if (dup) throw Object.assign(new Error(`You already saved this link: "${dup.title}".`), { duplicateId: dup.id });
    const row: Opportunity = {
      ...input, title: input.title.trim(), institution: input.institution.trim(),
      source_url: input.source_url.trim() ? canonicalUrl(input.source_url) : '', location: placeOf(input),
      deadline: input.deadline_type === 'fixed' ? input.deadline : '',
    };
    const saved = await put('opportunities', row);
    await syncTags(saved.id, tagNames);
    await syncCollections(saved.id, collectionIds);
    log(saved.id, isNew ? 'created' : 'edited', isNew ? { source: saved.source_type } : {});
    return saved;
  }, [findDuplicate, log, put, syncCollections, syncTags]);

  const saveApplication = useCallback(async (oppId: string, patch: Partial<Application>) => {
    const existing = dbRef.current.applications.find(a => a.opportunity_id === oppId);
    const opp = dbRef.current.opportunities.find(o => o.id === oppId);
    const base: Application = existing ?? { id: uid(), opportunity_id: oppId, status: opp?.status ?? 'Saved', applied_at: '', interview_at: '', outcome: '', personal_notes: '', created_at: nowIso() };
    return put('applications', { ...base, ...patch });
  }, [put]);

  const setStatus = useCallback(async (id: string, status: string) => {
    const o = dbRef.current.opportunities.find(x => x.id === id);
    if (!o || o.status === status) return;
    await put('opportunities', { ...o, status });
    log(id, 'status_changed', { from: o.status, to: status });
    const app = dbRef.current.applications.find(a => a.opportunity_id === id);
    if (app || !['Saved', 'Interested'].includes(status)) {
      const patch: Partial<Application> = { status };
      if (status === 'Applied' && !app?.applied_at) patch.applied_at = new Date().toISOString().slice(0, 10);
      await saveApplication(id, patch);
    }
  }, [log, put, saveApplication]);

  const setArchived = useCallback(async (id: string, archived: boolean) => {
    const o = dbRef.current.opportunities.find(x => x.id === id);
    if (!o) return;
    await put('opportunities', { ...o, archived_at: archived ? nowIso() : '' });
    log(id, archived ? 'archived' : 'restored');
  }, [log, put]);

  const removeOpportunity = useCallback(async (id: string) => {
    await deleteRow('opportunities', id);
    commit(d => ({
      ...d, opportunities: d.opportunities.filter(x => x.id !== id),
      opportunity_collections: d.opportunity_collections.filter(x => x.opportunity_id !== id),
      opportunity_tags: d.opportunity_tags.filter(x => x.opportunity_id !== id),
      applications: d.applications.filter(x => x.opportunity_id !== id), notes: d.notes.filter(x => x.opportunity_id !== id),
      reminders: d.reminders.filter(x => x.opportunity_id !== id), activity_logs: d.activity_logs.filter(x => x.opportunity_id !== id),
    }));
  }, [commit]);

  /* ---------- collections ---------- */
  const saveCollection = useCallback((c: Partial<Collection> & { name: string }) =>
    put('collections', { id: c.id ?? uid(), name: c.name.trim(), description: c.description ?? '', color: c.color ?? 'blue', created_at: c.created_at ?? nowIso() }), [put]);
  const removeCollection = useCallback(async (id: string) => {
    await deleteRow('collections', id);
    commit(d => ({ ...d, collections: d.collections.filter(c => c.id !== id), opportunity_collections: d.opportunity_collections.filter(l => l.collection_id !== id) }));
  }, [commit]);
  const toggleCollection = useCallback(async (oppId: string, collectionId: string) => {
    const link = dbRef.current.opportunity_collections.find(l => l.opportunity_id === oppId && l.collection_id === collectionId);
    if (link) await remove('opportunity_collections', link.id);
    else await put('opportunity_collections', { id: uid(), opportunity_id: oppId, collection_id: collectionId, created_at: nowIso() });
  }, [put, remove]);

  /* ---------- notes and reminders ---------- */
  const addNote = useCallback((oppId: string, content: string) => put('notes', { id: uid(), opportunity_id: oppId, content: content.trim(), created_at: nowIso() }), [put]);
  const removeNote = useCallback((id: string) => remove('notes', id), [remove]);
  const addReminder = useCallback((oppId: string, title: string, remindAt: string, type = 'follow_up') =>
    put<Reminder>('reminders', { id: uid(), opportunity_id: oppId, title: title.trim(), remind_at: new Date(remindAt).toISOString(), reminder_type: type, is_completed: false, created_at: nowIso() }), [put]);
  const toggleReminder = useCallback(async (id: string) => {
    const r = dbRef.current.reminders.find(x => x.id === id);
    if (r) await put('reminders', { ...r, is_completed: !r.is_completed });
  }, [put]);
  const removeReminder = useCallback((id: string) => remove('reminders', id), [remove]);

  /* ---------- detail page data (full text, notes, history) ---------- */
  const loadDetail = useCallback(async (id: string) => {
    const d = await fetchDetail(id);
    if (!d) return;
    commit(db => ({
      ...db,
      opportunities: d.opportunity ? db.opportunities.map(o => o.id === id ? d.opportunity! : o) : db.opportunities,
      notes: [...db.notes.filter(n => n.opportunity_id !== id), ...d.notes],
      activity_logs: [...db.activity_logs.filter(n => n.opportunity_id !== id), ...d.logs],
    }));
  }, [commit]);

  const library = queryPage;

  /* ---------- email reminder preference ---------- */
  const getEmailPref = useCallback(async (): Promise<boolean> => {
    if (!supabase || !userId) return false;
    const { data } = await supabase.from('profiles').select('email_reminders').eq('id', userId).maybeSingle();
    return data?.email_reminders !== false;
  }, [userId]);
  const setEmailPref = useCallback(async (on: boolean) => {
    if (!supabase || !userId) return;
    const { error: e } = await supabase.from('profiles').upsert({ id: userId, email_reminders: on });
    if (e) throw e;
  }, [userId]);

  /* ---------- URL import ---------- */
  const importUrl = useCallback(async (url: string, ai = false): Promise<ImportResult> => {
    if (!supabase || !userId) return { ok: false, error: 'Automatic import needs a cloud account. Sign in, or fill in the details yourself.' };
    const { data, error: e } = await supabase.functions.invoke('extract-url', { body: { url, ai } });
    if (e) {
      const status = (e as { context?: { status?: number } }).context?.status;
      if (status === 404) return { ok: false, error: 'The import service is not set up yet (deploy the extract-url function). You can still save the link and type the details.' };
      if (status === 401) return { ok: false, error: 'Please sign in again to import links.' };
      return { ok: false, error: 'The import service could not be reached. You can still save the link and type the details.' };
    }
    if (!data?.ok) return { ok: false, error: data?.error ?? 'Could not read that page.' };
    return { ok: true, result: data as ExtractResult, finalUrl: data.final_url as string };
  }, [userId]);

  /* ---------- account ---------- */
  const signIn = (email: string, password: string) => supabase!.auth.signInWithPassword({ email, password });
  const signUp = (email: string, password: string) => supabase!.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + window.location.pathname } });
  const signOut = async () => { await supabase?.auth.signOut(); };
  const sendReset = (email: string) => supabase!.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
  const updatePassword = (password: string) => supabase!.auth.updateUser({ password });
  const deleteAccount = async () => {
    const { error: e } = await supabase!.rpc('delete_my_account');
    if (e) throw e;
    await supabase!.auth.signOut();
  };

  return {
    db, loading, error, userEmail, userId, signedIn, recovery, setRecovery, hasSupabase,
    loadDetail, library, getEmailPref, setEmailPref,
    findDuplicate, saveOpportunity, saveApplication, setStatus, setArchived, removeOpportunity,
    saveCollection, removeCollection, toggleCollection, addNote, removeNote, addReminder, toggleReminder, removeReminder,
    importUrl, signIn, signUp, signOut, sendReset, updatePassword, deleteAccount,
  };
}
export type Vault = ReturnType<typeof useVault>;
