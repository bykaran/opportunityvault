import { useEffect, useState, type FormEvent } from 'react';
import { CalendarDays, Folder, GraduationCap, LayoutDashboard, LogOut, Plus, Settings as Cog, Library as Lib, Columns3 as Kanban } from 'lucide-react';
import { useVault } from './vault';
import { friendlyError } from './store';
import type { Opportunity } from './lib';
import OpportunityForm from './OpportunityForm';
import { Applications, Collections, Deadlines, Detail, Legal, Library, Overview, Settings } from './views';
import { Banner, Modal } from './ui';

const useRoute = () => {
  const read = () => (window.location.hash.replace(/^#/, '') || '/overview');
  const [r, setR] = useState(read);
  useEffect(() => { const h = () => setR(read()); window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h); }, []);
  return r;
};

function AuthScreen({ v }: { v: ReturnType<typeof useVault> }) {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [email, setEmail] = useState(''); const [pw, setPw] = useState('');
  const [msg, setMsg] = useState<{ tone: 'error' | 'ok'; text: string } | null>(null); const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try {
      if (mode === 'forgot') { const r = await v.sendReset(email); if (r.error) throw r.error; setMsg({ tone: 'ok', text: 'If that email has an account, a reset link is on its way.' }); }
      else if (mode === 'signup') { const r = await v.signUp(email, pw); if (r.error) throw r.error; if (!r.data.session) setMsg({ tone: 'ok', text: 'Check your email to confirm your account, then sign in.' }); }
      else { const r = await v.signIn(email, pw); if (r.error) throw r.error; }
    } catch (x) { setMsg({ tone: 'error', text: friendlyError(x) }); } finally { setBusy(false); }
  };
  return <div className="auth-wrap"><form className="auth-card" onSubmit={submit}>
    <h1>OpportunityVault</h1><p>{mode === 'login' ? 'Sign in to your library.' : mode === 'signup' ? 'Create an account to save opportunities.' : 'We will email you a reset link.'}</p>
    {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
    <div className="field"><label htmlFor="em">Email</label><input id="em" type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} /></div>
    {mode !== 'forgot' && <div className="field"><label htmlFor="pw">Password</label><input id="pw" type="password" required minLength={8} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={pw} onChange={e => setPw(e.target.value)} /></div>}
    <button className="primary-button" style={{ width: '100%' }} disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}</button>
    <div style={{ marginTop: 14, fontSize: 11, display: 'flex', justifyContent: 'space-between' }}>
      {mode === 'login' ? <><a href="#/" onClick={e => { e.preventDefault(); setMode('signup'); setMsg(null); }}>Create account</a><a href="#/" onClick={e => { e.preventDefault(); setMode('forgot'); setMsg(null); }}>Forgot password?</a></> : <a href="#/" onClick={e => { e.preventDefault(); setMode('login'); setMsg(null); }}>Back to sign in</a>}
    </div></form></div>;
}

function RecoveryModal({ v }: { v: ReturnType<typeof useVault> }) {
  const [pw, setPw] = useState(''); const [err, setErr] = useState('');
  const submit = async () => { const r = await v.updatePassword(pw); if (r.error) setErr(friendlyError(r.error)); else v.setRecovery(false); };
  return <Modal title="Set a new password" onClose={() => v.setRecovery(false)}>{err && <Banner tone="error">{err}</Banner>}
    <div className="field"><label>New password</label><input type="password" minLength={8} value={pw} onChange={e => setPw(e.target.value)} /></div>
    <div className="modal-actions"><button className="primary-button" disabled={pw.length < 8} onClick={submit}>Update password</button></div></Modal>;
}

export default function App() {
  const v = useVault();
  const route = useRoute();
  const [form, setForm] = useState<{ initial?: Opportunity } | null>(null);

  if (v.hasSupabase && !v.signedIn) return <AuthScreen v={v} />;
  const [, section, arg] = route.split('/');
  const nav: [string, string, typeof Lib][] = [['overview', 'Overview', LayoutDashboard], ['library', 'Library', Lib], ['collections', 'Collections', Folder], ['applications', 'Applications', Kanban], ['deadlines', 'Deadlines', CalendarDays]];
  const live = v.db.opportunities.filter(o => !o.archived_at).length;
  const openForm = () => setForm({});
  let page;
  if (v.loading) page = <p className="page-sub">Loading your library…</p>;
  else switch (section) {
    case 'library': page = <Library v={v} onAdd={openForm} />; break;
    case 'collections': page = arg ? <Library key={arg} v={v} collectionId={arg} onAdd={openForm} /> : <Collections v={v} />; break;
    case 'applications': page = <Applications v={v} />; break;
    case 'deadlines': page = <Deadlines v={v} />; break;
    case 'settings': page = <Settings v={v} />; break;
    case 'privacy': page = <Legal kind="privacy" />; break;
    case 'terms': page = <Legal kind="terms" />; break;
    case 'o': page = <Detail v={v} id={arg} onEdit={o => setForm({ initial: o })} />; break;
    default: page = <Overview v={v} onAdd={openForm} />;
  }
  const active = section === 'o' ? 'library' : section || 'overview';
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark"><GraduationCap size={18} /></div><span>OpportunityVault</span></div>
        <nav>{nav.map(([k, label, Icon]) => <a key={k} href={`#/${k}`} className={`nav-item${active === k ? ' active' : ''}`}><Icon size={16} /><span className="nav-text">{label}</span>{k === 'library' && <span className="nav-count">{live}</span>}</a>)}</nav>
        <div className="collections-label"><span className="nav-label">COLLECTIONS</span></div>
        {v.db.collections.map(c => <a key={c.id} href={`#/collections/${c.id}`} className={`collection-item${arg === c.id ? ' active' : ''}`}><span className={`collection-dot ${c.color}`} />{c.name}<small>{v.db.opportunity_collections.filter(l => l.collection_id === c.id).length}</small></a>)}
        <div className="sidebar-bottom">
          <a href="#/settings" className={`nav-item${active === 'settings' ? ' active' : ''}`}><Cog size={16} /><span className="nav-text">Settings</span></a>
          {v.hasSupabase && <a href="#/" className="nav-item" onClick={e => { e.preventDefault(); v.signOut(); }}><LogOut size={16} /><span className="nav-text">Sign out</span></a>}
        </div>
      </aside>
      <div className="main-area">
        <header className="topbar"><span style={{ fontSize: 11, color: '#8b92a0' }}>{v.hasSupabase ? v.userEmail : 'Local preview mode · data stays in this browser'}</span>
          <button className="primary-button" onClick={openForm}><Plus size={14} /> Add</button></header>
        <main className="content-wrap">
          {v.error && <Banner tone="error">{v.error}</Banner>}
          {page}
        </main>
      </div>
      {form && <OpportunityForm key={form.initial?.id ?? 'new'} vault={v} initial={form.initial} onClose={() => setForm(null)} />}
      {v.recovery && <RecoveryModal v={v} />}
    </div>
  );
}
