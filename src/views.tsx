import { useEffect, useMemo, useState } from 'react';
import { Archive, ArrowLeft, Bell, Calendar, ExternalLink, LayoutGrid, List, Mail, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { CATEGORIES, PIPELINE, STATUSES, deadlineInfo, fmtDate, fmtDateTime, isUpcoming, placeOf, type Opportunity } from './lib';
import { CategoryChip, DeadlineChip, Empty, Banner, StatusChip, go, safeHref } from './ui';
import { exportCsv, exportJson } from './exporter';
import { friendlyError } from './store';
import type { Vault } from './vault';

export const tagsOf = (v: Vault, id: string) => v.db.opportunity_tags.filter(l => l.opportunity_id === id).map(l => v.db.tags.find(t => t.id === l.tag_id)?.name).filter((x): x is string => !!x);
export const colsOf = (v: Vault, id: string) => v.db.opportunity_collections.filter(l => l.opportunity_id === id).map(l => v.db.collections.find(c => c.id === l.collection_id)).filter((x): x is NonNullable<typeof x> => !!x);
const initials = (s: string) => (s || '?').split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const open = (id: string) => go(`/o/${id}`);

/* ---------------- Overview ---------------- */
export function Overview({ v, onAdd }: { v: Vault; onAdd: () => void }) {
  const live = v.db.opportunities.filter(o => !o.archived_at);
  const inProgress = live.filter(o => ['Contacted', 'Preparing application', 'Applied'].includes(o.status)).length;
  const upcoming = live.filter(o => isUpcoming(o)).sort((a, b) => deadlineInfo(a).sortKey - deadlineInfo(b).sortKey);
  const recent = [...live].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);
  const stats: [string, number][] = [['Saved opportunities', live.length], ['Applications in progress', inProgress], ['Deadlines in 30 days', upcoming.length], ['Interviews', live.filter(o => o.status === 'Interview').length], ['Offers', live.filter(o => o.status === 'Offer').length]];
  return (<>
    <div className="welcome-row"><div><h1>Overview</h1><p className="page-sub" style={{ margin: 0 }}>Your opportunities at a glance.</p></div>
      <button className="primary-button" onClick={onAdd}><Plus size={14} /> Add opportunity</button></div>
    <div className="stats-grid">{stats.map(([l, n]) => <div className="stat-card" key={l}><span>{l}</span><b>{n}</b></div>)}</div>
    {live.length === 0 ? <div className="panel"><Empty title="Nothing saved yet" hint="Add your first PhD, postdoc, fellowship or job."><button className="primary-button" onClick={onAdd}><Plus size={14} /> Add opportunity</button></Empty></div> :
      <div className="two-col">
        <div className="panel"><h3>Recently saved <a href="#/library">View all</a></h3>{recent.map(o => <Row key={o.id} o={o} />)}</div>
        <div className="panel"><h3>Upcoming deadlines <a href="#/deadlines">View all</a></h3>{upcoming.length ? upcoming.slice(0, 6).map(o => <Row key={o.id} o={o} deadline />) : <Empty title="No deadlines in the next 30 days" />}</div>
      </div>}
  </>);
}
function Row({ o, deadline }: { o: Opportunity; deadline?: boolean }) {
  return <div className="row-link" onClick={() => open(o.id)}><div className="org-avatar">{initials(o.institution || o.title)}</div>
    <div className="grow"><div className="t">{o.title}</div><div className="s">{[o.institution, placeOf(o)].filter(Boolean).join(' · ')}</div></div>
    {deadline ? <DeadlineChip o={o} /> : <StatusChip status={o.status} />}</div>;
}

/* ---------------- Library ---------------- */
const PAGE = 20;
export function Library({ v, collectionId, onAdd }: { v: Vault; collectionId?: string; onAdd: () => void }) {
  const [q, setQ] = useState(''); const [cat, setCat] = useState(''); const [country, setCountry] = useState(''); const [status, setStatus] = useState('');
  const [col, setCol] = useState(collectionId ?? ''); const [sort, setSort] = useState('saved'); const [showArchived, setShowArchived] = useState(false);
  const [view, setView] = useState<'list' | 'cards'>(() => (localStorage.getItem('ov-view') as 'list' | 'cards') || 'list');
  const activeCol = collectionId ?? col;
  const countries = useMemo(() => [...new Set(v.db.opportunities.map(o => o.country).filter(Boolean))].sort(), [v.db.opportunities]);
  const [page, setPage] = useState(0);
  const server = v.hasSupabase;
  const [dq, setDq] = useState('');
  const [srv, setSrv] = useState<{ rows: Opportunity[]; total: number }>({ rows: [], total: 0 });
  const [srvLoading, setSrvLoading] = useState(server); const [srvErr, setSrvErr] = useState('');
  useEffect(() => { const t = setTimeout(() => setDq(q), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => { setPage(0); }, [dq, cat, country, status, activeCol, sort, showArchived]);
  useEffect(() => {
    if (!server) return;
    let alive = true; setSrvLoading(true);
    v.library({ q: dq, category: cat, country, status, collectionId: activeCol, sort, showArchived, page, size: PAGE })
      .then(r => { if (alive) { setSrv(r); setSrvErr(''); } }).catch(e => { if (alive) setSrvErr(friendlyError(e)); }).finally(() => { if (alive) setSrvLoading(false); });
    return () => { alive = false; };
  }, [server, v.library, dq, cat, country, status, activeCol, sort, showArchived, page, v.db.opportunities, v.db.opportunity_collections, v.db.opportunity_tags]);
  const localRows = useMemo(() => {
    if (server) return [];
    const s = q.trim().toLowerCase();
    const list = v.db.opportunities.filter(o => {
      if (!showArchived && o.archived_at) return false;
      if (cat && o.category !== cat) return false; if (country && o.country !== country) return false; if (status && o.status !== status) return false;
      if (activeCol && !v.db.opportunity_collections.some(l => l.opportunity_id === o.id && l.collection_id === activeCol)) return false;
      if (!s) return true;
      return `${o.title} ${o.institution} ${o.department} ${o.location} ${o.research_area} ${o.description} ${tagsOf(v, o.id).join(' ')}`.toLowerCase().includes(s);
    });
    return list.sort((a, b) => sort === 'deadline' ? deadlineInfo(a).sortKey - deadlineInfo(b).sortKey : sort === 'title' ? a.title.localeCompare(b.title) : b.created_at.localeCompare(a.created_at));
  }, [server, v, q, cat, country, status, activeCol, sort, showArchived]);
  const total = server ? srv.total : localRows.length;
  const rows = server ? srv.rows : localRows;
  const pages = Math.max(1, Math.ceil(total / PAGE)); const cur = Math.min(page, pages - 1); const shown = server ? srv.rows : rows.slice(cur * PAGE, cur * PAGE + PAGE);
  const setV = (x: 'list' | 'cards') => { setView(x); localStorage.setItem('ov-view', x); };
  const collection = v.db.collections.find(c => c.id === collectionId);
  return (<>
    <div className="welcome-row"><div><h1>{collection ? collection.name : 'Library'}</h1><p className="page-sub" style={{ margin: 0 }}>{total} opportunit{total === 1 ? 'y' : 'ies'}</p></div>
      <button className="primary-button" onClick={onAdd}><Plus size={14} /> Add opportunity</button></div>
    <section className="library-section">
      <div className="filters">
        <label className="search-box"><Search size={14} /><input placeholder="Search title, institution, tags…" value={q} onChange={e => setQ(e.target.value)} /></label>
        <Sel value={cat} on={setCat} all="All types" opts={[...CATEGORIES]} /><Sel value={status} on={setStatus} all="All statuses" opts={[...STATUSES]} /><Sel value={country} on={setCountry} all="All countries" opts={countries} />
        {!collectionId && v.db.collections.length > 0 && <label className="select-wrap"><select value={col} onChange={e => setCol(e.target.value)}><option value="">All collections</option>{v.db.collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        <label className="select-wrap"><select value={sort} onChange={e => setSort(e.target.value)}><option value="saved">Newest saved</option><option value="deadline">Deadline</option><option value="title">Title</option></select></label>
        <label className="check"><input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} /> Archived</label>
        <div className="seg"><button className={view === 'list' ? 'on' : ''} onClick={() => setV('list')} aria-label="List view"><List size={13} /></button><button className={view === 'cards' ? 'on' : ''} onClick={() => setV('cards')} aria-label="Card view"><LayoutGrid size={13} /></button></div>
      </div>
      {srvErr && <Banner tone="error">{srvErr}</Banner>}
      {server && srvLoading && rows.length === 0 ? <p className="page-sub">Loading…</p> : rows.length === 0 ? <Empty title={v.db.opportunities.length ? 'No matches' : 'Your library is empty'} hint={v.db.opportunities.length ? 'Try clearing a filter.' : 'Save your first opportunity.'}><button className="secondary-button" onClick={onAdd}><Plus size={13} /> Add opportunity</button></Empty>
        : view === 'cards' ? <div className="cards">{shown.map(o => <div className="card" key={o.id} onClick={() => open(o.id)}>
          <div className="meta"><CategoryChip category={o.category} /><StatusChip status={o.status} /></div><h4>{o.title}</h4><p>{[o.institution, placeOf(o)].filter(Boolean).join(' · ')}</p><DeadlineChip o={o} />
          <div className="tags">{tagsOf(v, o.id).slice(0, 4).map(t => <span className="tag" key={t}>{t}</span>)}</div></div>)}</div>
        : <div className="table-wrap"><table className="lib"><thead><tr><th>Opportunity</th><th className="hide-s">Type</th><th className="hide-s">Location</th><th>Deadline</th><th>Status</th></tr></thead><tbody>
          {shown.map(o => <tr key={o.id} className="click" onClick={() => open(o.id)}><td><div className="cell-main"><div className="org-avatar">{initials(o.institution || o.title)}</div><div><b>{o.title}{o.archived_at ? ' (archived)' : ''}</b><small>{o.institution}</small></div></div></td>
            <td className="hide-s"><CategoryChip category={o.category} /></td><td className="hide-s">{placeOf(o)}</td><td><DeadlineChip o={o} /></td><td><StatusChip status={o.status} /></td></tr>)}</tbody></table></div>}
      {total > PAGE && <div className="pager"><span>Page {cur + 1} of {pages}</span><span className="inline"><button className="secondary-button" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Previous</button><button className="secondary-button" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</button></span></div>}
    </section>
  </>);
}
const Sel = ({ value, on, all, opts }: { value: string; on: (v: string) => void; all: string; opts: string[] }) =>
  <label className="select-wrap"><select value={value} onChange={e => on(e.target.value)}><option value="">{all}</option>{opts.map(o => <option key={o}>{o}</option>)}</select></label>;

/* ---------------- Detail ---------------- */
export function Detail({ v, id, onEdit }: { v: Vault; id: string; onEdit: (o: Opportunity) => void }) {
  const o = v.db.opportunities.find(x => x.id === id);
  useEffect(() => { if (v.hasSupabase) v.loadDetail(id).catch(() => undefined); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [note, setNote] = useState(''); const [rt, setRt] = useState(''); const [rd, setRd] = useState(''); const [err, setErr] = useState('');
  if (!o) return <><a className="back" href="#/library"><ArrowLeft size={13} /> Library</a><Empty title="Opportunity not found" hint="It may have been deleted." /></>;
  const app = v.db.applications.find(a => a.opportunity_id === id);
  const notes = v.db.notes.filter(n => n.opportunity_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const reminders = v.db.reminders.filter(r => r.opportunity_id === id).sort((a, b) => a.remind_at.localeCompare(b.remind_at));
  const acts = v.db.activity_logs.filter(a => a.opportunity_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const run = async (fn: () => Promise<unknown>) => { setErr(''); try { await fn(); } catch (e) { setErr(friendlyError(e)); } };
  const kv = (k: string, val: string, link?: boolean) => val ? <><dt>{k}</dt><dd>{link ? safeHref(val) ? <a href={safeHref(val)} target="_blank" rel="noopener noreferrer">{val}</a> : val : val}</dd></> : null;
  const my = colsOf(v, id).map(c => c.id);
  return (<>
    <a className="back" href="#/library"><ArrowLeft size={13} /> Library</a>
    {err && <Banner tone="error">{err}</Banner>}
    {o.archived_at && <Banner tone="info">This opportunity is archived.</Banner>}
    <div className="detail-head"><div><div className="meta" style={{ display: 'flex', gap: 6 }}><CategoryChip category={o.category} /><StatusChip status={o.status} /></div>
      <h1>{o.title}</h1><p className="page-sub" style={{ margin: 0 }}>{[o.institution, o.department, placeOf(o)].filter(Boolean).join(' · ')}</p></div>
      <div className="inline" style={{ alignSelf: 'flex-start' }}>
        {safeHref(o.source_url) && <a className="secondary-button" href={safeHref(o.source_url)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Source</a>}
        <button className="secondary-button" disabled={!('description' in o)} onClick={() => onEdit(o)}><Pencil size={13} /> Edit</button>
        <button className="secondary-button" onClick={() => run(() => v.setArchived(o.id, !o.archived_at))}><Archive size={13} /> {o.archived_at ? 'Restore' : 'Archive'}</button>
        <button className="secondary-button danger" onClick={() => { if (confirm('Delete this opportunity and everything attached to it? This cannot be undone.')) run(async () => { await v.removeOpportunity(o.id); go('/library'); }); }}><Trash2 size={13} /> Delete</button></div></div>
    <div className="detail-grid"><div>
      <div className="panel"><h3>Details</h3><dl className="kv">
        <dt>Deadline</dt><dd><DeadlineChip o={o} /></dd>{kv('Start date', o.start_date)}{kv('Research area', o.research_area)}{kv('Funding', o.funding_info)}{kv('Salary', o.salary)}
        {kv('Contact', o.contact_name)}{o.contact_email && <><dt>Email</dt><dd><a href={`mailto:${encodeURIComponent(o.contact_email).replace(/%40/g, '@')}`}><Mail size={11} /> {o.contact_email}</a></dd></>}{kv('Apply at', o.application_url, true)}
        {kv('Saved via', o.source_type === 'url_import' ? 'Link import' : o.source_type === 'extension' ? 'Browser extension' : 'Manual entry')}{kv('Captured', fmtDateTime(o.captured_at))}</dl>
        {o.description && <><h3>Description</h3><p className="prose">{o.description}</p></>}{o.requirements && <><h3>Requirements</h3><p className="prose">{o.requirements}</p></>}</div>
      <div className="panel"><h3>Activity</h3>{acts.length ? <ul className="timeline">{acts.map(a => <li key={a.id}>{a.action === 'status_changed' ? `Status: ${String(a.details.from)} → ${String(a.details.to)}` : a.action.replace('_', ' ')}<time>{fmtDateTime(a.created_at)}</time></li>)}</ul> : <Empty title="No activity yet" />}</div>
    </div><div>
      <div className="panel"><h3>Application</h3>
        <div className="field"><label htmlFor="st">Status</label><select id="st" value={o.status} onChange={e => run(() => v.setStatus(o.id, e.target.value))}>{STATUSES.map(s => <option key={s}>{s}</option>)}</select></div>
        <div className="field"><label>Applied on</label><input type="date" value={app?.applied_at?.slice(0, 10) ?? ''} onChange={e => run(() => v.saveApplication(o.id, { applied_at: e.target.value }))} /></div>
        <div className="field"><label>Interview</label><input type="datetime-local" value={app?.interview_at?.slice(0, 16) ?? ''} onChange={e => run(() => v.saveApplication(o.id, { interview_at: e.target.value ? new Date(e.target.value).toISOString() : '' }))} /></div>
        <div className="field"><label>Outcome</label><input defaultValue={app?.outcome ?? ''} onBlur={e => e.target.value !== (app?.outcome ?? '') && run(() => v.saveApplication(o.id, { outcome: e.target.value }))} placeholder="e.g. Offer accepted" /></div></div>
      <div className="panel"><h3>Collections</h3>{v.db.collections.length ? <div className="chips" style={{ marginBottom: 12 }}>{v.db.collections.map(c => <button key={c.id} className={`chip-toggle${my.includes(c.id) ? ' on' : ''}`} onClick={() => run(() => v.toggleCollection(o.id, c.id))}>{c.name}</button>)}</div> : <p className="prose">Create a collection from the sidebar first.</p>}
        <h3>Tags</h3><div className="tags" style={{ marginBottom: 12 }}>{tagsOf(v, o.id).map(t => <span className="tag" key={t}>{t}</span>)}{!tagsOf(v, o.id).length && <span className="prose">None. Use Edit to add tags.</span>}</div></div>
      <div className="panel"><h3>Notes</h3>
        <textarea className="input" rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="Private note…" />
        <button className="secondary-button" style={{ margin: '8px 0 12px' }} disabled={!note.trim()} onClick={() => run(async () => { await v.addNote(o.id, note); setNote(''); })}>Add note</button>
        {notes.map(n => <div className="note" key={n.id}>{n.content}<small><span>{fmtDateTime(n.created_at)}</span><a href="#/" onClick={e => { e.preventDefault(); run(() => v.removeNote(n.id)); }}>Delete</a></small></div>)}</div>
      <div className="panel"><h3>Reminders</h3>
        <input className="input" placeholder="e.g. Email the professor" value={rt} onChange={e => setRt(e.target.value)} style={{ marginBottom: 8 }} />
        <div className="inline" style={{ marginBottom: 12 }}><input className="input" type="datetime-local" value={rd} onChange={e => setRd(e.target.value)} /><button className="secondary-button" disabled={!rt.trim() || !rd} onClick={() => run(async () => { await v.addReminder(o.id, rt, rd); setRt(''); setRd(''); })}><Bell size={13} /> Add</button></div>
        {reminders.map(r => <div className="row-link" key={r.id}><input type="checkbox" checked={r.is_completed} onChange={() => run(() => v.toggleReminder(r.id))} /><div className="grow"><div className="t" style={r.is_completed ? { textDecoration: 'line-through' } : {}}>{r.title}</div><div className="s">{fmtDateTime(r.remind_at)}</div></div><button className="icon-button" onClick={() => run(() => v.removeReminder(r.id))} aria-label="Delete reminder"><Trash2 size={13} /></button></div>)}
        <p className="s" style={{ fontSize: 9, color: '#a0a5ae' }}>Reminders appear on the Deadlines page and are emailed when due (turn this off in Settings).</p></div>
    </div></div></>);
}

/* ---------------- Collections ---------------- */
const COLORS = ['blue', 'purple', 'green', 'orange'];
export function Collections({ v }: { v: Vault }) {
  const [name, setName] = useState(''); const [err, setErr] = useState('');
  const add = async () => { if (!name.trim()) return; try { await v.saveCollection({ name, color: COLORS[v.db.collections.length % 4] }); setName(''); setErr(''); } catch (e) { setErr(friendlyError(e)); } };
  return (<><div className="welcome-row"><div><h1>Collections</h1><p className="page-sub" style={{ margin: 0 }}>Group opportunities your own way.</p></div></div>
    {err && <Banner tone="error">{err}</Banner>}
    <div className="panel"><div className="inline" style={{ marginBottom: 12 }}><input className="input" placeholder="New collection name (e.g. Denmark PhDs)" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} /><button className="primary-button" onClick={add}><Plus size={13} /> Create</button></div>
      {v.db.collections.length === 0 && <Empty title="No collections yet" hint="Create one above, then assign opportunities to it." />}
      {v.db.collections.map(c => { const n = v.db.opportunity_collections.filter(l => l.collection_id === c.id).length;
        return <div className="row-link" key={c.id}><span className={`collection-dot ${c.color}`} /><div className="grow" onClick={() => go(`/collections/${c.id}`)}><div className="t">{c.name}</div><div className="s">{n} opportunit{n === 1 ? 'y' : 'ies'}</div></div>
          <button className="secondary-button" onClick={() => { const nn = prompt('Rename collection', c.name); if (nn?.trim()) v.saveCollection({ ...c, name: nn }).catch(e => setErr(friendlyError(e))); }}><Pencil size={12} /> Rename</button>
          <button className="secondary-button danger" onClick={() => { if (confirm(`Delete "${c.name}"? The opportunities inside are kept.`)) v.removeCollection(c.id).catch(e => setErr(friendlyError(e))); }}><Trash2 size={12} /></button></div>; })}</div></>);
}

/* ---------------- Applications ---------------- */
export function Applications({ v }: { v: Vault }) {
  const live = v.db.opportunities.filter(o => !o.archived_at);
  const [err, setErr] = useState('');
  return (<><div className="welcome-row"><div><h1>Applications</h1><p className="page-sub" style={{ margin: 0 }}>Where each opportunity stands.</p></div></div>
    {err && <Banner tone="error">{err}</Banner>}
    <div className="board">{PIPELINE.map(st => { const items = live.filter(o => o.status === st);
      return <div className="col" key={st}><h4>{st}<span>{items.length}</span></h4>{items.map(o => <div className="card" key={o.id} onClick={() => open(o.id)}><h4>{o.title}</h4><p>{o.institution}</p><DeadlineChip o={o} />
        <select className="input" value={o.status} onClick={e => e.stopPropagation()} onChange={e => v.setStatus(o.id, e.target.value).catch(x => setErr(friendlyError(x)))}>{STATUSES.map(s => <option key={s}>{s}</option>)}</select></div>)}</div>; })}</div>
    {live.every(o => ['Saved', 'Interested'].includes(o.status)) && <p className="page-sub">Move an opportunity to "Shortlisted" or later and it appears here.</p>}</>);
}

/* ---------------- Deadlines ---------------- */
export function Deadlines({ v }: { v: Vault }) {
  const live = v.db.opportunities.filter(o => !o.archived_at);
  const by = (f: (o: Opportunity) => boolean) => live.filter(f).sort((a, b) => deadlineInfo(a).sortKey - deadlineInfo(b).sortKey);
  const groups: [string, Opportunity[]][] = [
    ['Expired', by(o => deadlineInfo(o).tone === 'expired')], ['Next 7 days', by(o => isUpcoming(o, 7))], ['Next 30 days', by(o => isUpcoming(o, 30) && !isUpcoming(o, 7))],
    ['Later', by(o => o.deadline_type === 'fixed' && !!o.deadline && !isUpcoming(o, 30) && deadlineInfo(o).tone !== 'expired')],
    ['Rolling', by(o => o.deadline_type === 'rolling')], ['Deadline unknown', by(o => o.deadline_type === 'unknown' || (o.deadline_type === 'fixed' && !o.deadline))],
  ];
  const rem = v.db.reminders.filter(r => !r.is_completed).sort((a, b) => a.remind_at.localeCompare(b.remind_at));
  return (<><div className="welcome-row"><div><h1>Deadlines</h1><p className="page-sub" style={{ margin: 0 }}>Grouped by urgency. Unknown deadlines are never treated as "no deadline".</p></div></div>
    {rem.length > 0 && <div className="panel"><h3>Reminders</h3>{rem.map(r => { const o = v.db.opportunities.find(x => x.id === r.opportunity_id);
      return <div className="row-link" key={r.id} onClick={() => open(r.opportunity_id)}><Bell size={14} /><div className="grow"><div className="t">{r.title}</div><div className="s">{o?.title}</div></div><span className="s">{fmtDateTime(r.remind_at)}</span></div>; })}</div>}
    {groups.map(([t, items]) => items.length > 0 && <div key={t}><div className="group-title"><Calendar size={13} />{t}<span>{items.length}</span></div><div className="panel">{items.map(o => <Row key={o.id} o={o} deadline />)}</div></div>)}
    {live.length === 0 && <Empty title="No opportunities yet" />}</>);
}

/* ---------------- Settings ---------------- */
const setupCode = () => btoa(JSON.stringify({ appUrl: window.location.origin + window.location.pathname, url: import.meta.env.VITE_SUPABASE_URL, key: import.meta.env.VITE_SUPABASE_ANON_KEY }));
export function Settings({ v }: { v: Vault }) {
  const [pw, setPw] = useState(''); const [msg, setMsg] = useState<{ t: 'ok' | 'error'; s: string } | null>(null);
  const [emailOn, setEmailOn] = useState<boolean | null>(null);
  useEffect(() => { if (v.hasSupabase) v.getEmailPref().then(setEmailOn).catch(() => setEmailOn(null)); }, [v.userId]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); setMsg({ t: 'ok', s: ok }); } catch (e) { setMsg({ t: 'error', s: friendlyError(e) }); } };
  return (<><div className="welcome-row"><div><h1>Settings</h1></div></div>
    {msg && <Banner tone={msg.t}>{msg.s}</Banner>}
    <div className="panel"><h3>Account</h3>{v.hasSupabase ? <>
      <p className="prose">Signed in as <b>{v.userEmail}</b></p>
      <div className="inline" style={{ maxWidth: 420, marginBottom: 12 }}><input className="input" type="password" placeholder="New password (min 8 characters)" value={pw} onChange={e => setPw(e.target.value)} /><button className="secondary-button" disabled={pw.length < 8} onClick={() => run(async () => { const r = await v.updatePassword(pw); if (r.error) throw r.error; setPw(''); }, 'Password updated.')}>Change</button></div>
      <button className="secondary-button" onClick={v.signOut}>Sign out</button></> : <p className="prose">You are using local preview mode: data stays in this browser only. Add your Supabase keys to enable accounts and sync.</p>}</div>
    {v.hasSupabase && <div className="panel"><h3>Email reminders</h3><p className="prose">Get an email when a custom reminder is due and when a fixed deadline is 7 days and 1 day away (only for opportunities you have not applied to yet).</p>
      <label className="check" style={{ marginBottom: 12 }}><input type="checkbox" disabled={emailOn === null} checked={emailOn ?? false} onChange={e => { const on = e.target.checked; setEmailOn(on); run(() => v.setEmailPref(on), on ? 'Email reminders on.' : 'Email reminders off.'); }} /> Send me reminder emails</label></div>}
    <div className="panel"><h3>Export your data</h3><p className="prose">Download everything you have saved.</p><div className="inline" style={{ justifyContent: 'flex-start', marginBottom: 12 }}><button className="secondary-button" onClick={() => exportJson(v.db)}>Export JSON</button><button className="secondary-button" onClick={() => exportCsv(v.db)}>Export CSV</button></div></div>
    <div className="panel"><h3>Browser extension</h3><p className="prose">Install the OpportunityVault extension, open its settings and paste this setup code. It contains only public connection details, never your password.</p>
      {v.hasSupabase ? <div className="inline" style={{ marginBottom: 12 }}><input className="input" readOnly value={setupCode()} onFocus={e => e.target.select()} /><button className="secondary-button" onClick={() => { navigator.clipboard?.writeText(setupCode()); setMsg({ t: 'ok', s: 'Setup code copied.' }); }}>Copy</button></div> : <p className="prose">Available once this app is connected to Supabase.</p>}</div>
    <div className="panel"><h3>Legal</h3><p className="prose"><a href="#/privacy">Privacy policy</a> · <a href="#/terms">Terms of service</a></p></div>
    {v.hasSupabase && <div className="panel"><h3>Delete account</h3><p className="prose">Permanently deletes your account and all saved data. Export first if you want a copy.</p>
      <button className="secondary-button danger" style={{ marginBottom: 12 }} onClick={() => { if (confirm('Delete your account and all data permanently?') && prompt('Type DELETE to confirm') === 'DELETE') run(v.deleteAccount, 'Account deleted.'); }}><Trash2 size={13} /> Delete my account</button></div>}
  </>);
}

/* ---------------- Legal ---------------- */
const CONTACT = 'karankumaryadav297@gmail.com';
const UPDATED = '21 December 2026';
type Sec = [string, string[]];
const PRIVACY: Sec[] = [
  ['1. Who is responsible', [`OpportunityVault is a personal project run by Karan Yadav, Copenhagen, Denmark ("we", "the operator"). The operator is the data controller under the EU General Data Protection Regulation (GDPR) for the personal data described here. Contact: ${CONTACT}.`]],
  ['2. What we collect', [
    'Account data: your email address and a password hash (we never see or store your plain password).',
    'Content you save: opportunities (titles, institutions, links, descriptions, deadlines, contact details found on vacancy pages), collections, tags, notes, reminders, application status and activity history.',
    'Usage counters: how many link imports and AI imports you ran today, to enforce fair-use limits.',
    'Technical data: your IP address and browser information are processed by our hosting and backend providers when you use the service (for security and operation). We do not run analytics or advertising trackers.',
  ]],
  ['3. Why we use it and our legal basis', [
    'To provide the service you asked for, such as saving, organising and reminding you about opportunities (Art. 6(1)(b) GDPR, performance of a contract).',
    'To keep the service secure, prevent abuse and enforce fair-use limits (Art. 6(1)(f), legitimate interests).',
    'To send reminder emails you can switch off at any time in Settings (Art. 6(1)(b) and, for optional emails, your choice).',
    'We do not sell your data, do not use it for advertising and do not use it to train AI models.',
  ]],
  ['4. Who receives your data (processors)', [
    'Supabase (database, authentication, server functions): stores your account and saved content.',
    'GitHub Pages: hosts the website files. GitHub can see ordinary connection data such as your IP address.',
    'Google Fonts: the page loads fonts from Google, which receives your IP address.',
    'Resend (email delivery): receives your email address and the reminder text when a reminder email is sent.',
    'An AI provider (Google Gemini or Anthropic, depending on configuration): receives the text of a vacancy page only when you press "Improve with AI". Do not use that button for pages containing information you do not want to share. Do not save others\' sensitive personal data.',
    'The Chrome extension reads the page you are on only when you click it, and sends the details you review to your account.',
    'Some providers are located outside the EU/EEA, for example in the United States. Transfers rely on safeguards such as the EU Standard Contractual Clauses or the EU-US Data Privacy Framework where the provider is certified.',
  ]],
  ['5. How long we keep it', ['Your content is kept until you delete it or delete your account. Deleting your account (Settings) permanently removes your account and all saved content. Backups held by our database provider may persist for a limited period before they are overwritten. Usage counters older than a week are deleted automatically.']],
  ['6. Your rights', [
    'You can access, correct and export your data (Settings > Export JSON or CSV) and delete it (Settings > Delete account).',
    'Under the GDPR you also have the rights to restriction, objection and data portability, and to withdraw consent where we rely on it.',
    `To exercise a right or ask a question, email ${CONTACT}. You may lodge a complaint with the Danish Data Protection Agency (Datatilsynet, datatilsynet.dk) or your local supervisory authority.`,
  ]],
  ['7. Cookies and local storage', ['We use your browser\'s local storage only to keep you signed in, remember your list/card view preference and, in local preview mode, to hold your data on your own device. We do not use tracking or advertising cookies.']],
  ['8. Security', ['Each account can read and change only its own rows (database row-level security). Connections use HTTPS. Link imports are restricted to public web pages. No system is perfectly secure; please use a unique password and report any vulnerability you find to the contact above.']],
  ['9. Vacancy content from third parties', ['Vacancy text you import belongs to its original publisher. It is stored privately in your account as your personal reference together with its source link and the date you saved it. It is not published or shared with other users.']],
  ['10. Children', ['The service is not intended for people under 16.']],
  ['11. Changes', ['We may update this policy. Material changes will be announced in the app. The date at the top shows the latest version.']],
];
const TERMS: Sec[] = [
  ['1. Agreement', ['By creating an account or using OpportunityVault you agree to these terms and to the Privacy policy. If you do not agree, please do not use the service.']],
  ['2. The service', ['OpportunityVault helps you save, organise and track career opportunities. It is a personal organisation tool, not a job board, recruitment agency or advice service. It is provided free of charge for personal, non-commercial use.']],
  ['3. Your account', ['You must give a valid email address, keep your password confidential and be responsible for activity under your account. You must be at least 16 years old.']],
  ['4. Your content', [
    'You keep ownership of what you save. You give us only the permission needed to store and display it to you and to operate the service.',
    'Only save content you are allowed to keep for personal reference. Do not store unlawful content or sensitive personal data about other people.',
    'Imported vacancy text remains the property of its publisher. Do not redistribute it in breach of the publisher\'s rights.',
  ]],
  ['5. Acceptable use', [
    'Do not attack, overload or probe the service, bypass its limits, or use the import feature to access private networks or to scrape websites at scale.',
    'Do not use the service to send spam, to harass anyone or to break the law.',
    'Fair-use limits (for example daily import and AI import limits) apply and may change.',
  ]],
  ['6. Imported data and AI results', ['Automatic and AI-assisted extraction can be incomplete or wrong, including deadlines and eligibility. Always check the original posting before you rely on a date or apply. Reminder emails are a convenience and are not guaranteed to arrive on time.']],
  ['7. Availability and changes', ['The service is provided "as is" and "as available", may be interrupted, and may be changed or discontinued. Keep your own copy of important data using the export function.']],
  ['8. Liability', ['To the extent permitted by law, the operator is not liable for missed deadlines, lost opportunities, data loss or indirect damages arising from use of the service. Nothing in these terms limits liability that cannot be limited under mandatory law, including your statutory consumer rights.']],
  ['9. Termination', ['You may stop using the service and delete your account at any time. We may suspend or remove accounts that breach these terms or endanger the service.']],
  ['10. Governing law', ['These terms are governed by Danish law. Disputes are handled by the competent courts in Denmark, without affecting any mandatory consumer rights you have in your country of residence.']],
  ['11. Contact', [`Questions about these terms: ${CONTACT}.`]],
];
export function Legal({ kind }: { kind: 'privacy' | 'terms' }) {
  const secs = kind === 'privacy' ? PRIVACY : TERMS;
  return <div className="legal"><a className="back" href="#/settings"><ArrowLeft size={13} /> Settings</a>
    <h1 className="page-title">{kind === 'privacy' ? 'Privacy policy' : 'Terms of service'}</h1>
    <p className="page-sub">Last updated {UPDATED}</p>
    {secs.map(([h, ps]) => <div key={h}><h2>{h}</h2>{ps.length > 1 && ps.every(x => x.length < 400) && h.match(/^(2|3|4|5|6)\./) ? <ul>{ps.map(x => <li key={x}>{x}</li>)}</ul> : ps.map(x => <p key={x}>{x}</p>)}</div>)}
    <p className="page-sub" style={{ marginTop: 28, fontSize: 10 }}>This text was drafted for a small personal service and is not a substitute for advice from a qualified lawyer. If you operate this service for others, have it reviewed before launch.</p>
  </div>;
}
