import { useMemo, useState } from 'react';
import { Archive, ArrowLeft, Bell, Calendar, ExternalLink, LayoutGrid, List, Mail, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { CATEGORIES, PIPELINE, STATUSES, deadlineInfo, fmtDate, fmtDateTime, isUpcoming, placeOf, type Opportunity } from './lib';
import { CategoryChip, DeadlineChip, Empty, Banner, StatusChip, go } from './ui';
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
  const [view, setView] = useState<'list' | 'cards'>(() => (localStorage.getItem('ov-view') as 'list' | 'cards') || 'list'); const [page, setPage] = useState(0);
  const activeCol = collectionId ?? col;
  const countries = useMemo(() => [...new Set(v.db.opportunities.map(o => o.country).filter(Boolean))].sort(), [v.db.opportunities]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    const list = v.db.opportunities.filter(o => {
      if (!showArchived && o.archived_at) return false;
      if (cat && o.category !== cat) return false; if (country && o.country !== country) return false; if (status && o.status !== status) return false;
      if (activeCol && !v.db.opportunity_collections.some(l => l.opportunity_id === o.id && l.collection_id === activeCol)) return false;
      if (!s) return true;
      return `${o.title} ${o.institution} ${o.department} ${o.location} ${o.research_area} ${o.description} ${tagsOf(v, o.id).join(' ')}`.toLowerCase().includes(s);
    });
    return list.sort((a, b) => sort === 'deadline' ? deadlineInfo(a).sortKey - deadlineInfo(b).sortKey : sort === 'title' ? a.title.localeCompare(b.title) : b.created_at.localeCompare(a.created_at));
  }, [v, q, cat, country, status, activeCol, sort, showArchived]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE)); const cur = Math.min(page, pages - 1); const shown = rows.slice(cur * PAGE, cur * PAGE + PAGE);
  const setV = (x: 'list' | 'cards') => { setView(x); localStorage.setItem('ov-view', x); };
  const collection = v.db.collections.find(c => c.id === collectionId);
  return (<>
    <div className="welcome-row"><div><h1>{collection ? collection.name : 'Library'}</h1><p className="page-sub" style={{ margin: 0 }}>{rows.length} opportunit{rows.length === 1 ? 'y' : 'ies'}</p></div>
      <button className="primary-button" onClick={onAdd}><Plus size={14} /> Add opportunity</button></div>
    <section className="library-section">
      <div className="filters">
        <label className="search-box"><Search size={14} /><input placeholder="Search title, institution, tags…" value={q} onChange={e => { setQ(e.target.value); setPage(0); }} /></label>
        <Sel value={cat} on={setCat} all="All types" opts={[...CATEGORIES]} /><Sel value={status} on={setStatus} all="All statuses" opts={[...STATUSES]} /><Sel value={country} on={setCountry} all="All countries" opts={countries} />
        {!collectionId && v.db.collections.length > 0 && <label className="select-wrap"><select value={col} onChange={e => setCol(e.target.value)}><option value="">All collections</option>{v.db.collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        <label className="select-wrap"><select value={sort} onChange={e => setSort(e.target.value)}><option value="saved">Newest saved</option><option value="deadline">Deadline</option><option value="title">Title</option></select></label>
        <label className="check"><input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} /> Archived</label>
        <div className="seg"><button className={view === 'list' ? 'on' : ''} onClick={() => setV('list')} aria-label="List view"><List size={13} /></button><button className={view === 'cards' ? 'on' : ''} onClick={() => setV('cards')} aria-label="Card view"><LayoutGrid size={13} /></button></div>
      </div>
      {rows.length === 0 ? <Empty title={v.db.opportunities.length ? 'No matches' : 'Your library is empty'} hint={v.db.opportunities.length ? 'Try clearing a filter.' : 'Save your first opportunity.'}><button className="secondary-button" onClick={onAdd}><Plus size={13} /> Add opportunity</button></Empty>
        : view === 'cards' ? <div className="cards">{shown.map(o => <div className="card" key={o.id} onClick={() => open(o.id)}>
          <div className="meta"><CategoryChip category={o.category} /><StatusChip status={o.status} /></div><h4>{o.title}</h4><p>{[o.institution, placeOf(o)].filter(Boolean).join(' · ')}</p><DeadlineChip o={o} />
          <div className="tags">{tagsOf(v, o.id).slice(0, 4).map(t => <span className="tag" key={t}>{t}</span>)}</div></div>)}</div>
        : <div className="table-wrap"><table className="lib"><thead><tr><th>Opportunity</th><th className="hide-s">Type</th><th className="hide-s">Location</th><th>Deadline</th><th>Status</th></tr></thead><tbody>
          {shown.map(o => <tr key={o.id} className="click" onClick={() => open(o.id)}><td><div className="cell-main"><div className="org-avatar">{initials(o.institution || o.title)}</div><div><b>{o.title}{o.archived_at ? ' (archived)' : ''}</b><small>{o.institution}</small></div></div></td>
            <td className="hide-s"><CategoryChip category={o.category} /></td><td className="hide-s">{placeOf(o)}</td><td><DeadlineChip o={o} /></td><td><StatusChip status={o.status} /></td></tr>)}</tbody></table></div>}
      {rows.length > PAGE && <div className="pager"><span>Page {cur + 1} of {pages}</span><span className="inline"><button className="secondary-button" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Previous</button><button className="secondary-button" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</button></span></div>}
    </section>
  </>);
}
const Sel = ({ value, on, all, opts }: { value: string; on: (v: string) => void; all: string; opts: string[] }) =>
  <label className="select-wrap"><select value={value} onChange={e => on(e.target.value)}><option value="">{all}</option>{opts.map(o => <option key={o}>{o}</option>)}</select></label>;

/* ---------------- Detail ---------------- */
export function Detail({ v, id, onEdit }: { v: Vault; id: string; onEdit: (o: Opportunity) => void }) {
  const o = v.db.opportunities.find(x => x.id === id);
  const [note, setNote] = useState(''); const [rt, setRt] = useState(''); const [rd, setRd] = useState(''); const [err, setErr] = useState('');
  if (!o) return <><a className="back" href="#/library"><ArrowLeft size={13} /> Library</a><Empty title="Opportunity not found" hint="It may have been deleted." /></>;
  const app = v.db.applications.find(a => a.opportunity_id === id);
  const notes = v.db.notes.filter(n => n.opportunity_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const reminders = v.db.reminders.filter(r => r.opportunity_id === id).sort((a, b) => a.remind_at.localeCompare(b.remind_at));
  const acts = v.db.activity_logs.filter(a => a.opportunity_id === id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const run = async (fn: () => Promise<unknown>) => { setErr(''); try { await fn(); } catch (e) { setErr(friendlyError(e)); } };
  const kv = (k: string, val: string, link?: boolean) => val ? <><dt>{k}</dt><dd>{link ? <a href={val} target="_blank" rel="noopener noreferrer">{val}</a> : val}</dd></> : null;
  const my = colsOf(v, id).map(c => c.id);
  return (<>
    <a className="back" href="#/library"><ArrowLeft size={13} /> Library</a>
    {err && <Banner tone="error">{err}</Banner>}
    {o.archived_at && <Banner tone="info">This opportunity is archived.</Banner>}
    <div className="detail-head"><div><div className="meta" style={{ display: 'flex', gap: 6 }}><CategoryChip category={o.category} /><StatusChip status={o.status} /></div>
      <h1>{o.title}</h1><p className="page-sub" style={{ margin: 0 }}>{[o.institution, o.department, placeOf(o)].filter(Boolean).join(' · ')}</p></div>
      <div className="inline" style={{ alignSelf: 'flex-start' }}>
        {o.source_url && <a className="secondary-button" href={o.source_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Source</a>}
        <button className="secondary-button" onClick={() => onEdit(o)}><Pencil size={13} /> Edit</button>
        <button className="secondary-button" onClick={() => run(() => v.setArchived(o.id, !o.archived_at))}><Archive size={13} /> {o.archived_at ? 'Restore' : 'Archive'}</button>
        <button className="secondary-button danger" onClick={() => { if (confirm('Delete this opportunity and everything attached to it? This cannot be undone.')) run(async () => { await v.removeOpportunity(o.id); go('/library'); }); }}><Trash2 size={13} /> Delete</button></div></div>
    <div className="detail-grid"><div>
      <div className="panel"><h3>Details</h3><dl className="kv">
        <dt>Deadline</dt><dd><DeadlineChip o={o} /></dd>{kv('Start date', o.start_date)}{kv('Research area', o.research_area)}{kv('Funding', o.funding_info)}{kv('Salary', o.salary)}
        {kv('Contact', o.contact_name)}{o.contact_email && <><dt>Email</dt><dd><a href={`mailto:${o.contact_email}`}><Mail size={11} /> {o.contact_email}</a></dd></>}{kv('Apply at', o.application_url, true)}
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
        <p className="s" style={{ fontSize: 9, color: '#a0a5ae' }}>Reminders appear on the Deadlines page. Email reminders are not available yet.</p></div>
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
export function Settings({ v }: { v: Vault }) {
  const [pw, setPw] = useState(''); const [msg, setMsg] = useState<{ t: 'ok' | 'error'; s: string } | null>(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); setMsg({ t: 'ok', s: ok }); } catch (e) { setMsg({ t: 'error', s: friendlyError(e) }); } };
  return (<><div className="welcome-row"><div><h1>Settings</h1></div></div>
    {msg && <Banner tone={msg.t}>{msg.s}</Banner>}
    <div className="panel"><h3>Account</h3>{v.hasSupabase ? <>
      <p className="prose">Signed in as <b>{v.userEmail}</b></p>
      <div className="inline" style={{ maxWidth: 420, marginBottom: 12 }}><input className="input" type="password" placeholder="New password (min 8 characters)" value={pw} onChange={e => setPw(e.target.value)} /><button className="secondary-button" disabled={pw.length < 8} onClick={() => run(async () => { const r = await v.updatePassword(pw); if (r.error) throw r.error; setPw(''); }, 'Password updated.')}>Change</button></div>
      <button className="secondary-button" onClick={v.signOut}>Sign out</button></> : <p className="prose">You are using local preview mode: data stays in this browser only. Add your Supabase keys to enable accounts and sync.</p>}</div>
    <div className="panel"><h3>Export your data</h3><p className="prose">Download everything you have saved.</p><div className="inline" style={{ justifyContent: 'flex-start', marginBottom: 12 }}><button className="secondary-button" onClick={() => exportJson(v.db)}>Export JSON</button><button className="secondary-button" onClick={() => exportCsv(v.db)}>Export CSV</button></div></div>
    <div className="panel"><h3>Browser extension</h3><p className="prose">Save pages straight from your browser with the Chrome extension (folder <code>extension/</code> in the repository). Open chrome://extensions, enable Developer mode, choose "Load unpacked" and select that folder. Open its options page and enter your app URL, Supabase URL and anon key.</p></div>
    <div className="panel"><h3>Legal</h3><p className="prose"><a href="#/privacy">Privacy policy</a> · <a href="#/terms">Terms of service</a></p></div>
    {v.hasSupabase && <div className="panel"><h3>Delete account</h3><p className="prose">Permanently deletes your account and all saved data. Export first if you want a copy.</p>
      <button className="secondary-button danger" style={{ marginBottom: 12 }} onClick={() => { if (confirm('Delete your account and all data permanently?') && prompt('Type DELETE to confirm') === 'DELETE') run(v.deleteAccount, 'Account deleted.'); }}><Trash2 size={13} /> Delete my account</button></div>}
  </>);
}

/* ---------------- Legal ---------------- */
export function Legal({ kind }: { kind: 'privacy' | 'terms' }) {
  return <div className="legal"><a className="back" href="#/settings"><ArrowLeft size={13} /> Settings</a>
    <Banner tone="warn">Template text for a personal project. It is not legal advice; have it reviewed before offering this service to the public.</Banner>
    {kind === 'privacy' ? <>
      <h1 className="page-title">Privacy policy</h1>
      <h2>What we store</h2><p>Your account email, and the opportunities, notes, tags, collections, reminders and application details you save.</p>
      <h2>How it is used</h2><p>Only to show your data back to you. We do not sell data or use it for advertising. Row-level security means each account can read only its own rows.</p>
      <h2>Links you import</h2><p>When you import a link, a server fetches that public page to read its title and details. The page content is not kept beyond the fields you choose to save.</p>
      <h2>Your controls</h2><p>You can export all data (JSON or CSV) and permanently delete your account from Settings.</p>
      <h2>Providers</h2><p>Data is stored with Supabase. The site is hosted on GitHub Pages.</p></> : <>
      <h1 className="page-title">Terms of service</h1>
      <h2>Use of the service</h2><p>OpportunityVault is a personal organisation tool provided as is, without warranty. Keep your own backups using the export feature.</p>
      <h2>Accuracy</h2><p>Imported details may be incomplete or wrong. Always check the original posting before applying; deadlines especially.</p>
      <h2>Acceptable use</h2><p>Do not misuse the import feature to probe private networks or overload third-party sites.</p>
      <h2>Termination</h2><p>You can delete your account at any time. We may suspend accounts that abuse the service.</p></>}</div>;
}

