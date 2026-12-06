export const QUESTIONS = [
  { key: 'source', label: 'Source', ask: 'What generated the metadata?' },
  { key: 'meaning', label: 'Meaning', ask: 'What event does the field record?' },
  { key: 'integrity', label: 'Integrity', ask: 'How was the evidence preserved?' },
  { key: 'attribution', label: 'Attribution', ask: 'What connects the evidence to a person?' },
  { key: 'corroboration', label: 'Corroboration', ask: 'What supports or challenges the inference?' },
];
export const TYPES = {
  photo: { label: 'Photo', abbr: 'IMG' }, document: { label: 'Office document', abbr: 'DOC' }, pdf: { label: 'PDF', abbr: 'PDF' },
  email: { label: 'Email', abbr: 'EML' }, network: { label: 'Network log', abbr: 'LOG' }, media: { label: 'Audio / video', abbr: 'AV' }, other: { label: 'Other file', abbr: 'FILE' },
};
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const now = () => new Date().toISOString();
export function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return String(iso);
  return d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
export const fmtUtc = (iso) => (iso && !isNaN(new Date(iso)) ? new Date(iso).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC') : iso || '—');
export function fmtSize(n) {
  if (n == null) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function emptyClaim() {
  return {
    id: uid(), proposition: '', evidenceIds: [], createdAt: now(), updatedAt: now(),
    picked: {}, // finding key -> true
    notes: { source: '', meaning: '', integrity: '', attribution: '', corroboration: '' },
    links: { file: '', device: '', account: '', person: '' },
    competing: '',
    corroborators: [], // { id, text, independent: 'yes'|'no'|'unsure' }
    draft: { supports: '', limits: '', change: '' },
    versions: [], // { at, reason, supports, limits, change, evidenceIds }
  };
}
export const findingKey = (evId, f) => `${evId}::${f.q}::${f.title}`;
