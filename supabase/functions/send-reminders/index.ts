// Sends reminder emails: (a) custom reminders that are due, (b) deadline warnings 7 and 1 day ahead.
// Called hourly by pg_cron (see supabase/004_features_and_security.sql). Not callable by browsers:
// it requires the x-cron-secret header. Deploy with:  supabase functions deploy send-reminders --no-verify-jwt
// Secrets: CRON_SECRET, RESEND_API_KEY, MAIL_FROM (e.g. "OpportunityVault <reminders@yourdomain.com>"), APP_URL.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically; the service key never leaves the server.
import { createClient } from 'npm:@supabase/supabase-js@2';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const safeEq = (a: string, b: string) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };
const DAYS = [7, 1];
const ACTIVE = ['Saved', 'Interested', 'Shortlisted', 'Contacted', 'Preparing application'];
const MAX_EMAILS = 200;

Deno.serve(async (req: Request) => {
  const secret = Deno.env.get('CRON_SECRET') ?? '';
  if (!secret || req.method !== 'POST' || !safeEq(req.headers.get('x-cron-secret') ?? '', secret)) return new Response('Forbidden', { status: 403 });
  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) return new Response(JSON.stringify({ ok: false, error: 'RESEND_API_KEY missing' }), { status: 500 });
  const appUrl = (Deno.env.get('APP_URL') ?? '').replace(/\/$/, '');
  const from = Deno.env.get('MAIL_FROM') ?? 'OpportunityVault <onboarding@resend.dev>';
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  type Item = { text: string; link: string; mark: () => Promise<unknown> };
  const perUser = new Map<string, Item[]>();
  const add = (uid: string, it: Item) => perUser.set(uid, [...(perUser.get(uid) ?? []), it]);
  const link = (id: string) => (appUrl ? `${appUrl}/#/o/${encodeURIComponent(id)}` : '');

  // (a) custom reminders due now
  const { data: due } = await db.from('reminders').select('id,user_id,title,remind_at,opportunity_id,opportunities(title)').eq('is_completed', false).is('sent_at', null).lte('remind_at', new Date().toISOString()).limit(500);
  for (const r of due ?? []) add(r.user_id, { text: `Reminder: ${r.title} (${(r as any).opportunities?.title ?? ''})`, link: link(r.opportunity_id), mark: () => db.from('reminders').update({ sent_at: new Date().toISOString() }).eq('id', r.id) });

  // (b) deadline warnings
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const horizon = new Date(today.getTime() + Math.max(...DAYS) * 86400000).toISOString().slice(0, 10);
  const { data: opps } = await db.from('opportunities').select('id,user_id,title,institution,deadline').eq('deadline_type', 'fixed').is('archived_at', null).in('status', ACTIVE).gte('deadline', today.toISOString().slice(0, 10)).lte('deadline', horizon).limit(1000);
  for (const o of opps ?? []) {
    const left = Math.round((new Date(o.deadline + 'T00:00:00Z').getTime() - today.getTime()) / 86400000);
    const bucket = DAYS.filter(d => left <= d).sort((a, b) => a - b)[0]; // smallest bucket that applies
    if (bucket === undefined) continue;
    const { data: seen } = await db.from('deadline_notices').select('id').eq('opportunity_id', o.id).eq('deadline', o.deadline).lte('days_before', bucket).limit(1);
    if (seen?.length) continue;
    add(o.user_id, { text: `Deadline in ${left} day${left === 1 ? '' : 's'} (${o.deadline}): ${o.title}${o.institution ? ', ' + o.institution : ''}`, link: link(o.id), mark: () => db.from('deadline_notices').insert({ user_id: o.user_id, opportunity_id: o.id, deadline: o.deadline, days_before: bucket }) });
  }

  let sent = 0, skipped = 0;
  for (const [uid, items] of perUser) {
    if (sent >= MAX_EMAILS) break;
    const { data: prof } = await db.from('profiles').select('email_reminders').eq('id', uid).maybeSingle();
    if (prof && prof.email_reminders === false) { skipped++; await Promise.all(items.map(i => i.mark())); continue; }
    const { data: u } = await db.auth.admin.getUserById(uid);
    const to = u?.user?.email;
    if (!to) continue;
    const html = `<div style="font-family:system-ui,sans-serif;font-size:14px;color:#202633"><h2 style="margin:0 0 12px">Your OpportunityVault reminders</h2><ul>${items.map(i => `<li>${esc(i.text)}${i.link ? ` &middot; <a href="${esc(i.link)}">open</a>` : ''}</li>`).join('')}</ul>${appUrl ? `<p style="color:#8b92a0;font-size:12px">Turn these emails off in <a href="${esc(appUrl)}/#/settings">Settings</a>.</p>` : ''}</div>`;
    const res = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to, subject: `OpportunityVault: ${items.length} reminder${items.length === 1 ? '' : 's'}`, html }) });
    if (res.ok) { sent++; await Promise.all(items.map(i => i.mark())); } // only mark as sent after the provider accepted it
  }
  return new Response(JSON.stringify({ ok: true, sent, skipped }), { headers: { 'Content-Type': 'application/json' } });
});
