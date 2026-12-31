// Where does a value come from, how old is it, and did someone check it?
export const STATUS = { checked: 'Checked', unsure: 'Not certain', conflicting: 'Sources disagree' };
export const today = () => new Date().toISOString().slice(0, 10);

/** Source of one value. Falls back to the product page when nothing was saved for the value itself. */
export function sourceOf(p, attr) {
  const s = p.sources?.[attr];
  return {
    url: s ? (s.url ?? null) : (p.url ?? null),
    date: s?.date ?? (p.checkedAt ?? p.createdAt ?? '').slice(0, 10),
    status: s?.status ?? null,
    note: s?.note ?? p.notes?.[attr] ?? '',
    saved: !!s,
  };
}

/** `sources` after the values of `attrs` changed. Without a source the old one is dropped: it belonged to the old value. */
export function setSource(sources, attrs, source) {
  const out = { ...sources };
  for (const a of attrs) {
    if (source) out[a] = Object.fromEntries(Object.entries({ date: today(), ...source }).filter(([, v]) => v));
    else delete out[a];
  }
  return out;
}

const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const host = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
/** "giordanoglobal.com, 28 Dec 2026. Checked" */
export function sourceText(p, attr, always = true) {
  const s = sourceOf(p, attr);
  return `${[host(s.url) || 'Filled in by the team', day(s.date)].filter(Boolean).join(', ')}${s.status || always ? `. ${STATUS[s.status] ?? 'Not checked yet'}` : ''}`;
}
