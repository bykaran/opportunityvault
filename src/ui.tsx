import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { deadlineInfo, type Opportunity } from './lib';

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const StatusChip = ({ status }: { status: string }) => <span className={`status-chip ${slug(status)}`}>{status}</span>;
export const CategoryChip = ({ category }: { category: string }) => <span className="category-chip">{category}</span>;

export function DeadlineChip({ o }: { o: Pick<Opportunity, 'deadline' | 'deadline_type'> }) {
  const d = deadlineInfo(o);
  return <span className={`deadline ${d.tone}`}><b>{d.label}</b>{d.sub && <small>{d.sub}</small>}</span>;
}

export function Modal({ title, subtitle, onClose, children, wide }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-header">
          <div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const Empty = ({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) => (
  <div className="empty-state"><b>{title}</b>{hint && <span>{hint}</span>}{children}</div>
);

export const Banner = ({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'error' | 'ok'; children: ReactNode }) => <div className={`banner ${tone}`}>{children}</div>;

export const go = (hash: string) => { window.location.hash = hash; };

/** Only http(s) links are ever rendered as clickable (blocks javascript: and data: URLs from imported pages). */
export const safeHref = (u: string) => (/^https?:\/\//i.test(u.trim()) ? u.trim() : undefined);
