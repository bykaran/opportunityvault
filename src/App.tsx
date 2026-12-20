import { useEffect, useMemo, useState } from 'react';
import { Activity, Archive, Bell, Bookmark, BriefcaseBusiness, CalendarDays, ChevronDown, CircleHelp, Command, FileText, Filter, Folder, GraduationCap, LayoutDashboard, LogOut, Plus, Search, Settings, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import { hasSupabase, supabase, starterOpportunities, type Opportunity } from './lib';

const categories = ['All types', 'PhD', 'Postdoc', 'Research job', 'Fellowship', 'Internship', 'Industry job'];
const statuses = ['Saved', 'Interested', 'Shortlisted', 'Contacted', 'Preparing application', 'Applied', 'Interview', 'Offer', 'Rejected', 'Withdrawn'];
const emptyForm = { title: '', institution: '', category: 'PhD', location: '', deadline: '', source_url: '', description: '' };

function formatDeadline(value: string) {
  if (!value) return 'No deadline';
  return new Date(`${value}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
function daysUntil(value: string) {
  if (!value) return null;
  return Math.ceil((new Date(`${value}T23:59:59`).getTime() - Date.now()) / 86400000);
}

export default function App() {
  const [items, setItems] = useState<Opportunity[]>(() => {
    if (hasSupabase) return []; // Never mix demo/local data into a cloud account.
    try { const saved = localStorage.getItem('ov-opportunities'); return saved ? JSON.parse(saved) : starterOpportunities; }
    catch { return starterOpportunities; }
  });
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All types');
  const [statusFilter, setStatusFilter] = useState('All statuses');
  const [activeNav, setActiveNav] = useState('My opportunities');
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [selected, setSelected] = useState<Opportunity | null>(null);
  const [userEmail, setUserEmail] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [cloudLoading, setCloudLoading] = useState(Boolean(hasSupabase));
  const [cloudError, setCloudError] = useState('');
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login'|'signup'>('signup');
  const [authPassword, setAuthPassword] = useState('');
  const [authMessage, setAuthMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [importUrl, setImportUrl] = useState('');

  useEffect(() => { if (!hasSupabase) localStorage.setItem('ov-opportunities', JSON.stringify(items)); }, [items]);
  useEffect(() => {
    if (!supabase) { setCloudLoading(false); return; }
    let alive = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!alive) return;
      if (error) setCloudError(error.message);
      setUserEmail(data.session?.user.email ?? '');
      if (!data.session) setCloudLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user.email ?? '');
      if (!session) { setItems([]); setCloudLoading(false); setCloudError(''); }
      else setCloudLoading(true);
    });
    return () => { alive = false; listener.subscription.unsubscribe(); };
  }, []);
  useEffect(() => {
    if (!supabase || !userEmail) return;
    let alive = true;
    setCloudLoading(true); setCloudError('');
    supabase.from('opportunities').select('*').order('created_at', { ascending: false }).then(({ data, error }) => {
      if (!alive) return;
      if (error) setCloudError(error.message);
      else setItems((data ?? []) as Opportunity[]);
      setCloudLoading(false);
    });
    return () => { alive = false; };
  }, [userEmail]);

  const filtered = useMemo(() => items.filter(item => {
    const q = query.toLowerCase();
    return (!q || `${item.title} ${item.institution} ${item.location}`.toLowerCase().includes(q))
      && (category === 'All types' || item.category === category)
      && (statusFilter === 'All statuses' || item.status === statusFilter)
      && (activeNav !== 'Applications' || !['Saved', 'Interested'].includes(item.status))
      && (activeNav !== 'Upcoming deadlines' || (daysUntil(item.deadline) !== null && daysUntil(item.deadline)! >= 0 && daysUntil(item.deadline)! <= 30));
  }), [items, query, category, statusFilter, activeNav]);

  const persist = async (item: Opportunity) => {
    if (!hasSupabase) return item;
    if (!supabase || !userEmail) throw new Error('Please sign in to your cloud account before saving.');
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) throw new Error('Your session has expired. Please sign in again.');
    const payload = { ...item, deadline: item.deadline || null, user_id: user.id };
    const { data, error } = await supabase.from('opportunities').upsert(payload).select().single();
    if (error) throw error;
    return data as Opportunity;
  };

  const addOpportunity = async () => {
    if (!form.title.trim() || !form.institution.trim()) return;
    setBusy(true);
    const existing = editingId ? items.find(x => x.id === editingId) : undefined;
    const item: Opportunity = { ...form, id: editingId ?? crypto.randomUUID(), status: existing?.status ?? 'Saved', created_at: existing?.created_at ?? new Date().toISOString() };
    try {
      const saved = await persist(item);
      setItems(prev => editingId ? prev.map(x => x.id === editingId ? saved : x) : [saved, ...prev]); setForm(emptyForm); setEditingId(null); setShowAdd(false); setImportUrl('');
    } catch (e) { alert(`Could not save opportunity: ${e instanceof Error ? e.message : 'Please try again.'}`); }
    finally { setBusy(false); }
  };

  const updateStatus = async (item: Opportunity, status: string) => {
    const updated = { ...item, status };
    setItems(prev => prev.map(x => x.id === item.id ? updated : x));
    setSelected(updated);
    if (supabase && userEmail) {
      const { error } = await supabase.from('opportunities').update({ status }).eq('id', item.id);
      if (error) { setItems(prev => prev.map(x => x.id === item.id ? item : x)); setSelected(item); alert(`Status update failed: ${error.message}`); }
    }
  };

  const authenticate = async () => {
    if (!supabase) return;
    setBusy(true); setAuthMessage('');
    const result = authMode === 'signup'
      ? await supabase.auth.signUp({ email: authEmail, password: authPassword })
      : await supabase.auth.signInWithPassword({ email: authEmail, password: authPassword });
    setBusy(false);
    if (result.error) setAuthMessage(result.error.message);
    else if (authMode === 'signup' && !result.data.session) setAuthMessage('Account created. Check your inbox and confirm your email, then sign in.');
    else { setAuthMessage('Signed in successfully.'); setAuthOpen(false); setAuthPassword(''); }
  };

  const signOut = async () => { await supabase?.auth.signOut(); setUserEmail(''); setItems([]); setSelected(null); };

  const saveLink = () => {
    if (!importUrl.trim()) return;
    let host = '';
    try { host = new URL(importUrl).hostname.replace(/^www\./, ''); }
    catch { alert('Please enter a valid URL including https://'); return; }
    setForm({ ...emptyForm, title: host, institution: host, source_url: importUrl });
    setShowAdd(true);
  };

  const total = items.length;
  const active = items.filter(x => ['Preparing application', 'Applied', 'Interview'].includes(x.status)).length;
  const upcoming = items.filter(x => { const d = daysUntil(x.deadline); return d !== null && d >= 0 && d <= 30; }).length;
  const interviews = items.filter(x => x.status === 'Interview').length;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Bookmark size={19}/></div><span>opportunity<span className="brand-light">vault</span></span></div>
      <button className="workspace-switch"><div className="workspace-avatar">K</div><div className="workspace-copy"><b>Personal workspace</b><small>Free plan</small></div><ChevronDown size={15}/></button>
      <div className="nav-label">WORKSPACE</div>
      <nav>
        <button className={activeNav === 'Overview' ? 'nav-item active' : 'nav-item'} onClick={() => setActiveNav('Overview')}><LayoutDashboard size={17}/> Overview</button>
        <button className={activeNav === 'My opportunities' ? 'nav-item active' : 'nav-item'} onClick={() => setActiveNav('My opportunities')}><Bookmark size={17}/> My opportunities <span className="nav-count">{total}</span></button>
        <button className={activeNav === 'Applications' ? 'nav-item active' : 'nav-item'} onClick={() => setActiveNav('Applications')}><BriefcaseBusiness size={17}/> Applications</button>
        <button className={activeNav === 'Upcoming deadlines' ? 'nav-item active' : 'nav-item'} onClick={() => setActiveNav('Upcoming deadlines')}><CalendarDays size={17}/> Upcoming deadlines {upcoming > 0 && <span className="nav-count">{upcoming}</span>}</button>
      </nav>
      <div className="nav-label collections-label">YOUR COLLECTIONS <button title="Create collection"><Plus size={14}/></button></div>
      <div className="collection-item"><span className="collection-dot blue"/><span>PhD opportunities</span><small>12</small></div>
      <div className="collection-item"><span className="collection-dot purple"/><span>Materials science</span><small>8</small></div>
      <div className="collection-item"><span className="collection-dot green"/><span>Denmark</span><small>6</small></div>
      <div className="collection-item"><span className="collection-dot orange"/><span>Industry R&amp;D</span><small>4</small></div>
      <div className="sidebar-bottom">
        <button className="nav-item"><Settings size={17}/> Settings</button>
        <button className="nav-item"><CircleHelp size={17}/> Help &amp; feedback</button>
        <div className="profile-row"><div className="profile-avatar">{userEmail ? userEmail[0].toUpperCase() : 'K'}</div><div className="profile-copy"><b>{userEmail || 'Guest user'}</b><small>{hasSupabase ? (userEmail ? 'Synced account' : 'Cloud not connected') : 'Local preview mode'}</small></div>{userEmail && <button className="icon-button" title="Sign out" onClick={signOut}><LogOut size={15}/></button>}</div>
      </div>
    </aside>

    <main className="main-area">
      <header className="topbar"><div className="breadcrumb">Workspace <span>/</span> <b>{activeNav}</b></div><div className="top-actions"><div className="sync-pill"><span className={hasSupabase && userEmail ? 'sync-dot online' : 'sync-dot'}/>{hasSupabase ? (userEmail ? 'Cloud account' : 'Sign in to sync') : 'Local preview'}</div><button className="icon-button notification" title="Notifications"><Bell size={18}/><i/></button><button className="avatar-small" title={userEmail ? 'Account signed in' : 'Sign in'} onClick={() => { setAuthEmail(userEmail); setAuthOpen(true); }}>{userEmail ? userEmail[0].toUpperCase() : 'K'}</button></div></header>
      <div className="content-wrap">
        {hasSupabase && !userEmail && <div className="capture-card"><div className="capture-icon"><Bookmark size={19}/></div><div className="capture-copy"><b>Connect your cloud account</b><span>Your opportunities will sync across devices after you sign in.</span></div><button className="primary-button" onClick={() => { setAuthEmail(''); setAuthOpen(true); }}>Sign in / Create account</button></div>}
        {cloudError && <div className="auth-message">Cloud error: {cloudError}</div>}
        <section className="welcome-row"><div><div className="eyebrow"><Sparkles size={13}/> YOUR CAREER, ORGANISED</div><h1>{activeNav === 'Overview' ? 'Your opportunity overview' : activeNav}</h1><p className="subheading">Keep every opportunity you find in one place. Make your next move count.</p></div><button className="primary-button" onClick={() => { setEditingId(null); setForm(emptyForm); setShowAdd(true); }}><Plus size={17}/> Add opportunity</button></section>

        <section className="stats-grid">
          <div className="stat-card"><div className="stat-top"><span>Total opportunities</span><div className="stat-icon indigo"><Bookmark size={17}/></div></div><div className="stat-number">{total}<span className="stat-trend">in your library</span></div><div className="stat-foot">Across all categories</div></div>
          <div className="stat-card"><div className="stat-top"><span>In progress</span><div className="stat-icon blue-bg"><Activity size={17}/></div></div><div className="stat-number">{active}<span className="stat-trend">active</span></div><div className="stat-foot">Applications you're working on</div></div>
          <div className="stat-card"><div className="stat-top"><span>Due in 30 days</span><div className="stat-icon amber"><CalendarDays size={17}/></div></div><div className="stat-number">{upcoming}<span className="stat-trend">deadlines</span></div><div className="stat-foot">Keep an eye on these</div></div>
          <div className="stat-card"><div className="stat-top"><span>Interviews</span><div className="stat-icon green-bg"><GraduationCap size={17}/></div></div><div className="stat-number">{interviews}<span className="stat-trend">scheduled</span></div><div className="stat-foot">One step closer</div></div>
        </section>

        <section className="capture-card"><div className="capture-icon"><Command size={19}/></div><div className="capture-copy"><b>Found an interesting opportunity?</b><span>Paste a link and we'll help you save the details to your library.</span></div><div className="capture-input-wrap"><input value={importUrl} onChange={e => setImportUrl(e.target.value)} onKeyDown={e => e.key === 'Enter' && saveLink()} placeholder="Paste opportunity URL here..."/><button onClick={saveLink}>Import link <span>→</span></button></div></section>

        <section className="library-section"><div className="section-heading"><div><h2>{activeNav === 'Upcoming deadlines' ? 'Coming up' : activeNav === 'Applications' ? 'Your applications' : 'Your library'}</h2><p>{filtered.length} {filtered.length === 1 ? 'opportunity' : 'opportunities'} saved</p></div><button className="secondary-button"><SlidersHorizontal size={15}/> Customise</button></div>
          <div className="toolbar"><div className="search-box"><Search size={16}/><input placeholder="Search opportunities or organisations..." value={query} onChange={e => setQuery(e.target.value)}/><kbd>⌘ K</kbd></div><div className="filter-group"><div className="select-wrap"><Filter size={14}/><select value={category} onChange={e => setCategory(e.target.value)}>{categories.map(c => <option key={c}>{c}</option>)}</select><ChevronDown size={13}/></div><div className="select-wrap"><select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>{['All statuses', ...statuses].map(s => <option key={s}>{s}</option>)}</select><ChevronDown size={13}/></div></div></div>
          <div className="table-wrap"><table><thead><tr><th>OPPORTUNITY</th><th>CATEGORY</th><th>LOCATION</th><th>DEADLINE</th><th>STATUS</th><th></th></tr></thead><tbody>
            {filtered.map(item => { const d = daysUntil(item.deadline); return <tr key={item.id} onClick={() => setSelected(item)}><td><div className="opportunity-cell"><div className="org-avatar">{item.institution.slice(0,1).toUpperCase()}</div><div className="opportunity-name"><b>{item.title}</b><span>{item.institution}</span></div></div></td><td><span className="category-chip">{item.category}</span></td><td className="location-cell">{item.location || '—'}</td><td><div className={d !== null && d >= 0 && d <= 14 ? 'deadline urgent' : 'deadline'}>{formatDeadline(item.deadline)}{d !== null && d >= 0 && d <= 14 && <small>{d === 0 ? 'Due today' : `${d} days left`}</small>}</div></td><td><span className={`status-chip ${item.status.toLowerCase().replaceAll(' ', '-')}`}>{item.status}</span></td><td><button className="row-more" onClick={e => { e.stopPropagation(); setSelected(item); }}>···</button></td></tr>; })}
            {filtered.length === 0 && <tr><td colSpan={6}><div className="empty-state"><div className="empty-icon"><FileText size={22}/></div><b>{cloudLoading ? 'Loading your opportunities…' : hasSupabase && !userEmail ? 'Sign in to view your library' : 'No opportunities found'}</b><span>{cloudLoading ? 'Connecting to your Supabase database.' : hasSupabase && !userEmail ? 'Your cloud library is private to your account.' : 'Try changing your search or add your first opportunity.'}</span>{(!hasSupabase || userEmail) && !cloudLoading && <button className="secondary-button" onClick={() => setShowAdd(true)}><Plus size={15}/> Add opportunity</button>}</div></td></tr>}
          </tbody></table></div>
          <div className="table-footer"><span>Showing {filtered.length} of {total} opportunities</span><span className="footer-hint"><Archive size={13}/> Your library is your own</span></div>
        </section>
        <footer className="app-footer"><span>OpportunityVault <span>·</span> Your personal opportunity library</span><span>Built for your next chapter <span>✦</span></span></footer>
      </div>
    </main>

    {showAdd && <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && setShowAdd(false)}><div className="modal"><div className="modal-header"><div><div className="eyebrow">ADD TO YOUR LIBRARY</div><h2>{editingId ? 'Edit opportunity' : 'Save an opportunity'}</h2><p>Add the details you have. You can fill in the rest later.</p></div><button className="icon-button" onClick={() => setShowAdd(false)}><X size={18}/></button></div><div className="form-grid"><label className="full">Position title *<input autoFocus value={form.title} onChange={e => setForm({...form, title:e.target.value})} placeholder="e.g. PhD in Computational Materials"/></label><label>University / company *<input value={form.institution} onChange={e => setForm({...form, institution:e.target.value})} placeholder="Organisation name"/></label><label>Opportunity type<select value={form.category} onChange={e => setForm({...form, category:e.target.value})}>{categories.slice(1).map(c => <option key={c}>{c}</option>)}</select></label><label>Location<input value={form.location} onChange={e => setForm({...form, location:e.target.value})} placeholder="City, country"/></label><label>Application deadline<input type="date" value={form.deadline} onChange={e => setForm({...form, deadline:e.target.value})}/></label><label className="full">Source URL<input value={form.source_url} onChange={e => setForm({...form, source_url:e.target.value})} placeholder="https://..."/></label><label className="full">Description / notes<textarea rows={4} value={form.description} onChange={e => setForm({...form, description:e.target.value})} placeholder="Paste a description or add your notes..."/></label></div><div className="modal-actions"><button className="secondary-button" onClick={() => setShowAdd(false)}>Cancel</button><button className="primary-button" disabled={busy || !form.title.trim() || !form.institution.trim()} onClick={addOpportunity}>{busy ? 'Saving...' : editingId ? 'Save changes' : 'Save opportunity'} <span>→</span></button></div></div></div>}

    {selected && <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && setSelected(null)}><div className="modal detail-modal"><div className="modal-header"><div><div className="eyebrow">OPPORTUNITY DETAILS</div><h2>{selected.title}</h2><p>{selected.institution} · {selected.location || 'Location not specified'}</p></div><button className="icon-button" onClick={() => setSelected(null)}><X size={18}/></button></div><div className="detail-meta"><span className="category-chip">{selected.category}</span><span className="deadline">Deadline: {formatDeadline(selected.deadline)}</span></div><label className="detail-label">Application status<select value={selected.status} onChange={e => updateStatus(selected, e.target.value)}>{statuses.map(s => <option key={s}>{s}</option>)}</select></label><div className="detail-description"><b>Description / personal notes</b><p>{selected.description || 'No description added yet.'}</p></div>{selected.source_url && <a className="source-link" href={selected.source_url} target="_blank" rel="noreferrer">Open original opportunity ↗</a>}<div className="modal-actions"><button className="secondary-button" onClick={() => { setForm({title:selected.title,institution:selected.institution,category:selected.category,location:selected.location,deadline:selected.deadline,source_url:selected.source_url,description:selected.description}); setEditingId(selected.id); setSelected(null); setShowAdd(true); }}>Edit details</button><button className="primary-button" onClick={() => setSelected(null)}>Done</button></div></div></div>}

    {authOpen && <div className="modal-backdrop"><div className="modal auth-modal"><div className="modal-header"><div><div className="eyebrow">CLOUD ACCOUNT</div><h2>{authMode === 'signup' ? 'Create your account' : 'Welcome back'}</h2><p>Sync your opportunities across devices.</p></div><button className="icon-button" onClick={() => setAuthOpen(false)}><X size={18}/></button></div><label className="full">Email<input type="email" value={authEmail} onChange={e => setAuthEmail(e.target.value)} placeholder="you@example.com"/></label><label className="full">Password<input type="password" value={authPassword} onChange={e => setAuthPassword(e.target.value)} placeholder="At least 6 characters"/></label>{authMessage && <p className="auth-message">{authMessage}</p>}<button className="primary-button full-button" disabled={busy || !authEmail || !authPassword} onClick={authenticate}>{busy ? 'Please wait...' : authMode === 'signup' ? 'Create account' : 'Sign in'}</button><button className="text-button" onClick={() => {setAuthMode(authMode === 'signup' ? 'login' : 'signup');setAuthMessage('');}}>{authMode === 'signup' ? 'Already have an account? Sign in' : 'New here? Create an account'}</button></div></div>}

    {!hasSupabase && <button className="setup-nudge" onClick={() => setAuthOpen(true)}><span className="setup-nudge-dot"/><span><b>Enable cloud sync</b><small>Connect your free Supabase project</small></span><ChevronDown size={15}/></button>}
  </div>;
}
