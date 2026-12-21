import type { DB } from './lib';

export function download(name: string, text: string, type: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export const exportJson = (db: DB) => download(`opportunityvault-export-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ exported_at: new Date().toISOString(), ...db }, null, 2), 'application/json');

export function exportCsv(db: DB) {
  const cols = ['title', 'institution', 'category', 'status', 'country', 'city', 'department', 'deadline', 'deadline_type', 'start_date', 'research_area', 'funding_info', 'salary', 'contact_name', 'contact_email', 'application_url', 'source_url', 'created_at'] as const;
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const tagsOf = (id: string) => db.opportunity_tags.filter(l => l.opportunity_id === id).map(l => db.tags.find(t => t.id === l.tag_id)?.name).filter(Boolean).join('; ');
  const collsOf = (id: string) => db.opportunity_collections.filter(l => l.opportunity_id === id).map(l => db.collections.find(c => c.id === l.collection_id)?.name).filter(Boolean).join('; ');
  const lines = [[...cols, 'tags', 'collections'].join(',')].concat(db.opportunities.map(o => [...cols.map(c => q(o[c])), q(tagsOf(o.id)), q(collsOf(o.id))].join(',')));
  download(`opportunities-${new Date().toISOString().slice(0, 10)}.csv`, '\ufeff' + lines.join('\n'), 'text/csv');
}
