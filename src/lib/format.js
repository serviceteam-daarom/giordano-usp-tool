import { esc } from './dom.js';

export const fmt = (n) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(n);
export const cut = (s) => String(s || '').trim().slice(0, 200);

/** Only https links without credentials are shown or stored. */
export function safeUrl(s) {
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !u.username && !u.password ? u.href : '';
  } catch {
    return '';
  }
}

export const link = (s, text) =>
  safeUrl(s)
    ? `<a href="${esc(safeUrl(s))}" target="_blank" rel="noopener noreferrer">${esc(text)} ↗</a>`
    : 'Manual entry';

/** Bundled images use a relative path; uploaded photos are full https URLs. */
export function assetUrl(path) {
  if (!path) return '';
  if (/^https:\/\//.test(path)) return safeUrl(path);
  return import.meta.env.BASE_URL + String(path).replace(/^\/+/, '');
}
