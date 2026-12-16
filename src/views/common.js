import { esc } from '../lib/dom.js';
import { assetUrl, link } from '../lib/format.js';
import { canEdit } from '../state.js';
import { notice } from '../ui/modal.js';

export const brandMark = () =>
  `<div class="brand"><img alt="Giordano" src="${esc(assetUrl('img/brands/giordano.png'))}"><span>Tray Studio</span></div>`;

export const pic = (p, cl = '') =>
  p?.image
    ? `<img class="${cl}" alt="" src="${esc(assetUrl(p.image))}">`
    : `<span class="swatch">${esc((p?.brand ?? '?').slice(0, 2))}</span>`;

export const mark = (p) =>
  `<div class="logos">${p.logo ? `<img alt="" src="${esc(assetUrl(p.logo))}">` : ''}${esc(p.brand)}</div>`;

export const source = (p) => link(p.url, p.name);

/** Guard for actions that change shared data. */
export function requireEdit() {
  if (canEdit()) return true;
  notice('View only. Ask an admin for edit access.');
  return false;
}

export function errorText(error, fallback = 'Something went wrong. Try again.') {
  const msg = String(error?.message ?? '');
  if (/row-level security|permission denied|42501/i.test(msg)) return 'You do not have permission for this action.';
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'No connection. Check your internet and try again.';
  return fallback;
}
