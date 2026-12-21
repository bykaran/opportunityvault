import { useState } from 'react';
import { Link2, Loader2, Sparkles } from 'lucide-react';
import { CATEGORIES, DEADLINE_TYPES, STATUSES, blankOpportunity, type Opportunity } from './lib';
import { Banner, Modal } from './ui';
import { friendlyError } from './store';
import type { Vault } from './vault';

type Props = { vault: Vault; initial?: Opportunity; presetCollection?: string; onClose: () => void; onSaved?: (o: Opportunity) => void };

const TEXT_FIELDS: [keyof Opportunity, string][] = [
  ['institution', 'Institution / company'], ['department', 'Department'], ['research_area', 'Research area'],
  ['funding_info', 'Funding'], ['salary', 'Salary'], ['contact_name', 'Contact name'], ['contact_email', 'Contact email'], ['application_url', 'Application link'], ['start_date', 'Start date'],
];

export default function OpportunityForm({ vault, initial, presetCollection, onClose, onSaved }: Props) {
  const editing = Boolean(initial);
  const [o, setO] = useState<Opportunity>(initial ?? blankOpportunity());
  const [tags, setTags] = useState(() => initial ? vault.db.opportunity_tags.filter(l => l.opportunity_id === initial.id).map(l => vault.db.tags.find(t => t.id === l.tag_id)?.name ?? '').filter(Boolean).join(', ') : '');
  const [cols, setCols] = useState<string[]>(() => initial ? vault.db.opportunity_collections.filter(l => l.opportunity_id === initial.id).map(l => l.collection_id) : presetCollection ? [presetCollection] : []);
  const [url, setUrl] = useState('');
  const [importing, setImporting] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'info' | 'warn' | 'error' | 'ok'; text: string; dupId?: string } | null>(null);
  const [low, setLow] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Opportunity>(k: K, v: Opportunity[K]) => setO(p => ({ ...p, [k]: v }));

  const [imported, setImported] = useState(false); const [aiDone, setAiDone] = useState(false);
  const doImport = async (ai = false) => {
    if (!url.trim()) return;
    const dup = ai ? undefined : vault.findDuplicate(url);
    if (dup) { setMsg({ tone: 'warn', text: `You already saved this link: "${dup.title}".`, dupId: dup.id }); return; }
    setImporting(true); setMsg(null);
    const r = await vault.importUrl(url.trim(), ai);
    setImporting(false);
    if (!r.ok) { setMsg({ tone: 'warn', text: r.error }); setO(p => ({ ...p, source_url: url.trim() })); return; }
    const f = r.result.fields as Partial<Opportunity>;
    const conf = (r.result.confidence ?? {}) as Record<string, number>;
    setO(p => {
      const next = { ...p, source_url: r.finalUrl || url.trim(), source_type: 'url_import' as const, captured_at: new Date().toISOString(), extraction_metadata: { method: r.result.method, confidence: conf } };
      for (const [k, v] of Object.entries(f)) if (v) (next as Record<string, unknown>)[k] = v;
      return next;
    });
    const how = (r.result.method ?? {}) as Record<string, string>;
    setLow(Object.keys(conf).filter(k => conf[k] < 0.6 || how[k] === 'ai'));
    setImported(true); if (r.result.ai_used) setAiDone(true);
    const missing = r.result.missing?.length ?? 0;
    const aiNote = r.result.ai_used ? ` AI filled ${r.result.ai_fields?.length ?? 0} field(s) (highlighted; please verify)${typeof r.result.ai_remaining === 'number' ? `, ${r.result.ai_remaining} free AI imports left today` : ''}.` : r.result.ai_error ? ` ${r.result.ai_error}` : '';
    setMsg({ tone: missing || r.result.ai_error ? 'warn' : 'ok', text: (missing ? `Imported what we could find. Please check the highlighted fields and fill in: ${r.result.missing.join(', ')}.` : 'Imported. Review the details below, then save.') + aiNote });
  };

  const save = async () => {
    if (!o.title.trim()) { setMsg({ tone: 'error', text: 'A title is required.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const saved = await vault.saveOpportunity(o, tags.split(','), cols);
      onSaved?.(saved); onClose();
    } catch (e) {
      const dupId = (e as { duplicateId?: string }).duplicateId;
      setMsg({ tone: 'error', text: friendlyError(e), dupId });
    } finally { setBusy(false); }
  };

  const lowCls = (k: string) => low.includes(k) ? ' low' : '';
  return (
    <Modal wide title={editing ? 'Edit opportunity' : 'Add opportunity'} subtitle="Paste a link to import details, or fill them in yourself." onClose={onClose}>
      {!editing && (
        <div className="field">
          <label htmlFor="imp">Import from a link</label>
          <div className="inline">
            <input id="imp" className="input" placeholder="https://university.edu/jobs/phd-position" value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => e.key === 'Enter' && doImport()} />
            <button className="secondary-button" onClick={() => doImport()} disabled={importing || !url.trim()}>{importing ? <Loader2 size={14} className="spin" /> : <Link2 size={14} />} Import</button>
            {imported && !aiDone && <button className="secondary-button" onClick={() => doImport(true)} disabled={importing} title="Uses a limited number of free AI imports per day"><Sparkles size={14} /> Improve with AI</button>}
          </div>
        </div>
      )}
      {msg && <Banner tone={msg.tone}>{msg.text}{msg.dupId && <> <a href={`#/o/${msg.dupId}`} onClick={onClose}>Open existing</a></>}</Banner>}
      <div className="form-grid">
        <label className="full">Title *<input value={o.title} onChange={e => set('title', e.target.value)} /></label>
        {TEXT_FIELDS.map(([k, label]) => <label key={k} className={lowCls(k)}>{label}<input value={String(o[k] ?? '')} onChange={e => set(k, e.target.value as never)} /></label>)}
        <label>Category<select value={o.category} onChange={e => set('category', e.target.value)}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Country<input value={o.country} onChange={e => set('country', e.target.value)} /></label>
        <label>City<input value={o.city} onChange={e => set('city', e.target.value)} /></label>
        <label>Status<select value={o.status} onChange={e => set('status', e.target.value)}>{STATUSES.map(s => <option key={s}>{s}</option>)}</select></label>
        <label>Deadline<select value={o.deadline_type} onChange={e => set('deadline_type', e.target.value as Opportunity['deadline_type'])}>{DEADLINE_TYPES.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}</select></label>
        {o.deadline_type === 'fixed' && <label>Deadline date<input type="date" value={o.deadline.slice(0, 10)} onChange={e => set('deadline', e.target.value)} /></label>}
        <label className="full">Source link<input value={o.source_url} onChange={e => set('source_url', e.target.value)} placeholder="https://…" /></label>
        <label className="full">Description<textarea rows={5} value={o.description} onChange={e => set('description', e.target.value)} /></label>
        <label className="full">Requirements<textarea rows={3} value={o.requirements} onChange={e => set('requirements', e.target.value)} /></label>
        <label className="full">Tags (comma separated)<input value={tags} onChange={e => setTags(e.target.value)} placeholder="materials, denmark, fully funded" /></label>
        {vault.db.collections.length > 0 && (
          <div className="full"><div style={{ fontSize: 10, fontWeight: 600, color: '#596170', marginBottom: 6 }}>Collections</div>
            <div className="chips">{vault.db.collections.map(c => <button type="button" key={c.id} className={`chip-toggle${cols.includes(c.id) ? ' on' : ''}`} onClick={() => setCols(p => p.includes(c.id) ? p.filter(x => x !== c.id) : [...p, c.id])}>{c.name}</button>)}</div></div>
        )}
      </div>
      <div className="modal-actions">
        <button className="secondary-button" onClick={onClose}>Cancel</button>
        <button className="primary-button" onClick={save} disabled={busy}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Save opportunity'}</button>
      </div>
    </Modal>
  );
}
