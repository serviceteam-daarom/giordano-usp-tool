import { esc, act } from '../lib/dom.js';
import { assetUrl, safeUrl } from '../lib/format.js';
import { state, canEdit, isAdmin, canEditProduct } from '../state.js';
import { notice } from '../ui/modal.js';
import { icon } from '../lib/icons.js';
import { normalize } from '../domain/normalize.js';
import { fieldByLabel } from '../domain/attributes.js';
import { joinLower, known, groupOf, asVariant, brandOf } from '../domain/compare.js';
import { sourceOf, sourceText } from '../domain/sources.js';

export const pic = (p) =>
  p?.image
    ? `<img alt="${esc(`${p.own ? '' : p.brand + ' '}${p.name}`)}" loading="lazy" referrerpolicy="no-referrer" src="${esc(assetUrl(p.image))}">`
    : `<span class="noimg" aria-hidden="true">${p?.own ? icon('box') : esc((p?.brand ?? '?').slice(0, 2))}</span>`;

/** Logo of the brand, or its name when there is no logo. `size`: '' or 'small'. */
export function brandMark(p, size = '') {
  const b = brandOf(p);
  return b?.logo ? `<span class="blogo ${size}"><img alt="${esc(b.name)}" title="${esc(b.name)}" loading="lazy" src="${esc(assetUrl(b.logo))}"></span>` : `<span class="bname ${size}">${esc(b?.name ?? p?.brand ?? '')}</span>`;
}
/** Picture of a company in a list: its logo, or its first letters. Never a product photo. */
export const companyPic = (p) => (brandOf(p)?.logo ? brandMark(p, 'pic') : pic({ brand: p.brand }));
export const hasLogo = (p) => !!brandOf(p)?.logo;

/** Our products as options, per product group. */
export const ownOptions = (selected) =>
  state.groups
    .map((g) => [g, state.products.filter((p) => p.own && p.status === 'active' && p.groupId === g.id)])
    .filter(([, list]) => list.length)
    .map(([g, list]) => `<optgroup label="${esc(g.name)}">${list.map((p) => `<option value="${p.id}" ${Number(selected) === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</optgroup>`)
    .join('');

/** The version of a product that is chosen on screen, or the product itself. */
export const chosen = (p) => (p && state.versions[p.id] !== undefined ? asVariant(p, state.versions[p.id]) : p);
export const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

/** The website a value comes from, as a link. */
export function sourceLink(p) {
  const url = safeUrl(p.url);
  if (!url) return esc(p.origin || 'your team');
  const host = new URL(url).hostname.replace(/^www\./, '');
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:underline">${esc(p.origin && p.origin !== 'Giordano Global' && !p.origin.includes('supplied') ? p.origin : host)}</a>`;
}

export const claimText = (p) => (p.usps.length ? joinLower(p.usps) : 'No USPs found on their page');
export const knownText = (p) => `${known(p)} of ${groupOf(p).attributes.length} details known`;
export const back = (href, text) => `<a class="txt" href="${href}">${icon('left')} ${esc(text)}</a>`;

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
  if (/violates check constraint/i.test(msg)) return 'One of the fields is too long or not valid.';
  if (/foreign key/i.test(msg)) return 'This is still in use somewhere else.';
  return error?.shown ? msg : fallback;
}
/** An error whose text may be shown as it is. */
export const problem = (text) => Object.assign(new Error(text), { shown: true });

// ---------------------------------------------------------------------------
// Product form, shared by our products, competitors and new products
// ---------------------------------------------------------------------------

const inputValue = (p, a) => (fieldByLabel(a.attr) ? p.fields[a.attr] : p.extras[a.attr]) ?? '';

/** Where a value comes from, below the value. Editors click it to change it. */
export function sourceButton(p, attr) {
  const status = sourceOf(p, attr).status;
  const text = esc(sourceText(p, attr, false));
  const cls = `src ${status === 'unsure' || status === 'conflicting' ? 'warn' : ''}`;
  return canEditProduct(p) ? `<button type="button" class="${cls}" title="Change the source" ${act('editSource', p.id, attr)}>${text}</button>` : `<span class="${cls}">${text}</span>`;
}

export const specFields = (p, group, edit) =>
  group.attributes
    .map(
      (a, i) =>
        `<div class="spec"><label for="spec${i}" style="font-weight:500">${esc(a.name)}${a.unit ? ` <span class="muted small">in ${esc(a.unit)}</span>` : ''}</label><div><input class="in" id="spec${i}" data-spec="${esc(a.attr)}" maxlength="110" value="${esc(inputValue(p, a))}" placeholder="Not known" ${edit ? '' : 'readonly'}>${p.id && inputValue(p, a) !== '' ? sourceButton(p, a.attr) : ''}</div></div>`,
    )
    .join('');

/** Reads the specification inputs. Returns { fields, extras }; empty means not known. */
export function readSpecs(root, extrasBefore = {}) {
  const fields = {};
  const extras = { ...extrasBefore };
  for (const el of root.querySelectorAll('[data-spec]')) {
    const attr = el.dataset.spec;
    const typed = el.value.trim();
    const f = fieldByLabel(attr);
    if (!f) {
      if (typed) extras[attr] = typed;
      else delete extras[attr];
      continue;
    }
    if (!typed) fields[attr] = null;
    else if (f.number || f.unit) {
      const v = normalize(attr, typed);
      if (!v) {
        el.focus();
        throw problem(`"${typed}" is not a valid ${attr.toLowerCase()}. Example: ${{ 'Tray weight': '145', 'Eggs per tray': '30', Footprint: '299 × 299' }[attr]}`);
      }
      fields[attr] = f.number ? Number(v) : v;
    } else fields[attr] = typed;
  }
  return { fields, extras };
}

export const claimChecks = (p, group) => {
  const all = [...new Set([...group.claims, ...p.usps])];
  return `<div class="claims">${all.map((k) => `<label class="chk"><input type="checkbox" data-claim value="${esc(k)}" ${p.usps.includes(k) ? 'checked' : ''}>${esc(k)}</label>`).join('')}</div><div class="ask" style="margin-top:14px;max-width:460px"><input class="in" id="newclaim" maxlength="60" aria-label="Another USP" placeholder="Another USP"><button type="button" class="btn" ${act('addClaim')}>Add</button></div>`;
};
export const readClaims = (root) => [...root.querySelectorAll('[data-claim]:checked')].map((el) => el.value);
export const lines = (text, max) => [...new Set(String(text).split('\n').map((l) => l.trim().slice(0, max)).filter(Boolean))].slice(0, 12);

export const adminNote = () => (isAdmin() ? '' : '<p class="muted small" style="margin-top:18px">Only admins can change our own products.</p>');
