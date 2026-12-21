import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const hasSupabase = Boolean(url && key && !url.includes('YOUR_PROJECT') && !key.includes('YOUR_SUPABASE'));
export const supabase = hasSupabase ? createClient(url!, key!) : null;

export const CATEGORIES = ['PhD', 'Postdoc', 'Research job', 'Fellowship', 'Internship', 'Industry job', 'Other'] as const;
export const STATUSES = ['Saved', 'Interested', 'Shortlisted', 'Contacted', 'Preparing application', 'Applied', 'Interview', 'Offer', 'Rejected', 'Withdrawn'] as const;
export const PIPELINE = ['Shortlisted', 'Contacted', 'Preparing application', 'Applied', 'Interview', 'Offer', 'Rejected', 'Withdrawn'] as const;
export const DEADLINE_TYPES = [
  { value: 'fixed', label: 'Fixed deadline' },
  { value: 'rolling', label: 'Rolling deadline' },
  { value: 'none', label: 'No deadline specified' },
  { value: 'unknown', label: 'Deadline unknown' },
] as const;
export type DeadlineType = typeof DEADLINE_TYPES[number]['value'];

export type Opportunity = {
  id: string; user_id?: string;
  title: string; institution: string; department: string; category: string;
  description: string; country: string; city: string; location: string; research_area: string;
  funding_info: string; salary: string; requirements: string;
  contact_name: string; contact_email: string; application_url: string; source_url: string;
  deadline: string; deadline_type: DeadlineType; start_date: string;
  status: string; source_type: 'manual' | 'url_import' | 'extension';
  captured_at: string; extraction_metadata: Record<string, unknown>;
  created_at: string; updated_at?: string; archived_at: string;
};
export type Collection = { id: string; user_id?: string; name: string; description: string; color: string; created_at: string };
export type OppCollection = { id: string; user_id?: string; opportunity_id: string; collection_id: string; created_at: string };
export type Tag = { id: string; user_id?: string; name: string; created_at: string };
export type OppTag = { id: string; user_id?: string; opportunity_id: string; tag_id: string; created_at: string };
export type Application = { id: string; user_id?: string; opportunity_id: string; status: string; applied_at: string; interview_at: string; outcome: string; personal_notes: string; created_at: string };
export type Note = { id: string; user_id?: string; opportunity_id: string; content: string; created_at: string };
export type Reminder = { id: string; user_id?: string; opportunity_id: string; title: string; remind_at: string; reminder_type: string; is_completed: boolean; created_at: string };
export type Activity = { id: string; user_id?: string; opportunity_id: string; action: string; details: Record<string, unknown>; created_at: string };

export type DB = {
  opportunities: Opportunity[]; collections: Collection[]; opportunity_collections: OppCollection[];
  tags: Tag[]; opportunity_tags: OppTag[]; applications: Application[]; notes: Note[]; reminders: Reminder[]; activity_logs: Activity[];
};
export type TableName = keyof DB;
export const TABLES: TableName[] = ['opportunities', 'collections', 'opportunity_collections', 'tags', 'opportunity_tags', 'applications', 'notes', 'reminders', 'activity_logs'];
export const emptyDB = (): DB => ({ opportunities: [], collections: [], opportunity_collections: [], tags: [], opportunity_tags: [], applications: [], notes: [], reminders: [], activity_logs: [] });

export const uid = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();

export function blankOpportunity(): Opportunity {
  return {
    id: uid(), title: '', institution: '', department: '', category: 'PhD', description: '', country: '', city: '', location: '', research_area: '',
    funding_info: '', salary: '', requirements: '', contact_name: '', contact_email: '', application_url: '', source_url: '',
    deadline: '', deadline_type: 'unknown', start_date: '', status: 'Saved', source_type: 'manual', captured_at: nowIso(),
    extraction_metadata: {}, created_at: nowIso(), archived_at: '',
  };
}

export const placeOf = (o: Opportunity) => [o.city, o.country].filter(Boolean).join(', ') || o.location || '';

/* ---------- dates ---------- */
export const fmtDate = (v: string) => v ? new Date(`${v.slice(0, 10)}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
export const fmtDateTime = (v: string) => v ? new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
export function daysUntil(v: string): number | null {
  if (!v) return null;
  const end = new Date(`${v.slice(0, 10)}T23:59:59`).getTime();
  return Math.ceil((end - Date.now()) / 86400000) - 0;
}
export type DeadlineInfo = { label: string; sub: string; tone: 'ok' | 'soon' | 'urgent' | 'expired' | 'muted'; sortKey: number };
/** Unknown deadlines are shown as unknown, never as "no deadline". */
export function deadlineInfo(o: Pick<Opportunity, 'deadline' | 'deadline_type'>): DeadlineInfo {
  if (o.deadline_type === 'rolling') return { label: 'Rolling', sub: 'Applications reviewed as they arrive', tone: 'muted', sortKey: 8e15 };
  if (o.deadline_type === 'none') return { label: 'No deadline', sub: '', tone: 'muted', sortKey: 8.5e15 };
  if (!o.deadline) return { label: 'Deadline unknown', sub: 'Check the source page', tone: 'muted', sortKey: 9e15 };
  const d = daysUntil(o.deadline)!;
  const t = new Date(`${o.deadline.slice(0, 10)}T12:00:00`).getTime();
  if (d < 0) return { label: fmtDate(o.deadline), sub: 'Expired', tone: 'expired', sortKey: t };
  if (d === 0) return { label: fmtDate(o.deadline), sub: 'Due today', tone: 'urgent', sortKey: t };
  if (d <= 14) return { label: fmtDate(o.deadline), sub: `${d} day${d === 1 ? '' : 's'} left`, tone: 'urgent', sortKey: t };
  if (d <= 45) return { label: fmtDate(o.deadline), sub: `${d} days left`, tone: 'soon', sortKey: t };
  return { label: fmtDate(o.deadline), sub: '', tone: 'ok', sortKey: t };
}
export const isUpcoming = (o: Opportunity, days = 30) => o.deadline_type === 'fixed' && !!o.deadline && (daysUntil(o.deadline) ?? -1) >= 0 && (daysUntil(o.deadline) ?? 999) <= days;

/* ---------- demo data for local preview mode ---------- */
export function demoDB(): DB {
  const db = emptyDB();
  const mk = (p: Partial<Opportunity>): Opportunity => ({ ...blankOpportunity(), ...p });
  db.opportunities = [
    mk({ title: 'PhD in AI-Driven Materials Design', institution: 'Technical University of Denmark', category: 'PhD', city: 'Lyngby', country: 'Denmark', deadline: '2027-02-15', deadline_type: 'fixed', status: 'Interested', source_url: 'https://www.dtu.dk/english/about/job-and-career', description: 'Explore machine learning methods for accelerating the discovery and design of advanced materials.' }),
    mk({ title: 'Research Assistant, Energy Storage', institution: 'Aarhus University', category: 'Research job', city: 'Aarhus', country: 'Denmark', deadline: '2027-01-20', deadline_type: 'fixed', status: 'Preparing application', source_url: 'https://www.au.dk/en/', description: 'Research role focused on electrochemical energy storage and materials characterisation.' }),
    mk({ title: 'Postdoctoral Researcher in Computational Mechanics', institution: 'RWTH Aachen University', category: 'Postdoc', city: 'Aachen', country: 'Germany', deadline: '2027-03-01', deadline_type: 'fixed', status: 'Saved', source_url: 'https://www.rwth-aachen.de/', description: 'Develop computational methods for understanding the mechanical response of advanced materials.' }),
    mk({ title: 'Materials R&D Graduate Programme', institution: 'Vestas', category: 'Industry job', city: 'Aarhus', country: 'Denmark', deadline_type: 'rolling', status: 'Saved', source_url: 'https://www.vestas.com/', description: 'Graduate opportunity in product development and materials engineering.' }),
  ];
  const c1: Collection = { id: uid(), name: 'PhD opportunities 2027', description: '', color: 'blue', created_at: nowIso() };
  const c2: Collection = { id: uid(), name: 'Denmark', description: '', color: 'green', created_at: nowIso() };
  db.collections = [c1, c2];
  db.opportunity_collections = [
    { id: uid(), opportunity_id: db.opportunities[0].id, collection_id: c1.id, created_at: nowIso() },
    { id: uid(), opportunity_id: db.opportunities[0].id, collection_id: c2.id, created_at: nowIso() },
    { id: uid(), opportunity_id: db.opportunities[1].id, collection_id: c2.id, created_at: nowIso() },
  ];
  return db;
}
