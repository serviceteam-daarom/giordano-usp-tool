// Every competitor of every product, and one competitor in detail.
import { $, esc, act, register, onInput, onChange } from '../lib/dom.js';
import { state, byId, canEdit, canEditProduct, ownProducts, isAdmin } from '../state.js';
import { notice } from '../ui/modal.js';
import { updateProduct } from '../data/api.js';
import { FIELDS } from '../domain/attributes.js';
import * as C from '../domain/compare.js';
import { view, href, render, run } from './shell.js';
import { pic, sourceLink, claimText, back, specFields, readSpecs, errorText } from './common.js';
import { countryList, removeProduct } from './products.js';
import { canRead, readPages } from './reading.js';

const filter = { q: '', country: '', own: '' };
const all = () => state.products.filter((p) => !p.own);

function result() {
  const q = filter.q.trim().toLowerCase();
  const own = byId(filter.own);
  const list = (own ? C.rivals(own) : all()).filter((r) => (!filter.country || (r.country || '-') === filter.country) && (!q || [r.brand, r.name, r.country, r.description, ...r.usps].join(' ').toLowerCase().includes(q)));
  return `<p class="muted" style="margin-top:18px" role="status">${C.count(list.length, 'product')} from ${C.count(C.companies(list).length, 'company')}</p>${countryList(list) || '<p style="padding:26px 0">Nobody found. Change the filters or look the company up.</p>'}`;
}

view('competitors', () => {
  const options = [...new Set(all().map((r) => r.country || '-'))].sort((a, b) => (a === '-' ? 1 : b === '-' ? -1 : a.localeCompare(b)));
  const first = byId(filter.own) ?? ownProducts()[0];
  return `<div class="page"><div class="head"><div><h1>All competitors</h1><p class="muted" style="margin-top:8px">Every company we know, per country. Nothing is hidden.</p></div>${canEdit() && first ? `<div class="row"><a class="primary" href="${href('search', first.id)}">Find competitors with AI</a><a class="btn" href="#/add/competitor">Add one myself</a></div>` : ''}</div>
<div class="filt"><input class="in" type="search" value="${esc(filter.q)}" aria-label="Search competitors" placeholder="Search a company or a claim" ${onInput('rivalFilter', 'q')}><select class="in" aria-label="Country" ${onChange('rivalFilter', 'country')}><option value="">All countries</option>${options
    .map((c) => `<option value="${esc(c)}" ${filter.country === c ? 'selected' : ''}>${c === '-' ? 'Country not stated' : esc(c)}</option>`)
    .join('')}</select><select class="in" aria-label="Our product" ${onChange('rivalFilter', 'own')}><option value="">Against all our products</option>${ownProducts()
    .map((p) => `<option value="${p.id}" ${Number(filter.own) === p.id ? 'selected' : ''}>${esc(p.name)}</option>`)
    .join('')}</select></div><div id="rivals">${result()}</div></div>`;
});

view('competitor', (id) => {
  const p = byId(id);
  if (!p || p.own) return null;
  const edit = canEditProduct(p);
  const ours = C.ownFor(p);
  const choices = state.products.filter((x) => x.own && x.groupId === p.groupId);
  return `<div class="page">${back('#/competitors', 'All competitors')}<form id="rival" data-form data-id="${p.id}"><div class="prod" style="margin-top:12px"><div><div class="ph">${pic(p)}</div>
<p style="margin-top:16px" class="muted small">Country: ${esc(p.country || 'not stated on their page')}<br>Source: ${sourceLink(p)}</p>
<div class="stack" style="gap:6px;justify-items:start;margin-top:14px">${ours.length ? `<button type="button" class="btn" ${act('against', p.id)}>Selling points against ${esc(p.brand)}</button>` : ''}${edit && canRead(p) ? `<button type="button" class="txt" ${act('readMore', p.id)}>Look up missing details on their page</button>` : ''}${edit ? `<a class="txt" href="${href('add', 'edit', p.id)}">Change name, country, link or photo</a>` : ''}${isAdmin() || p.createdBy === state.profile.id ? `<button type="button" class="txt" ${act('removeRival', p.id)}>Delete</button>` : ''}</div></div>
<div><h1 style="font-size:36px">${esc(p.brand)} ${esc(p.name)}</h1><label style="display:block;margin-top:14px">What is it?<textarea class="in" name="description" rows="3" maxlength="2000" ${edit ? '' : 'readonly'}>${esc(p.description)}</textarea></label>
<h2 style="margin-top:28px">What they claim</h2><p style="margin-top:8px">${esc(claimText(p))}.</p>${edit ? `<button type="button" class="txt" ${act('editClaims', p.id)}>Change their claims</button>` : ''}
<h2 style="margin-top:28px">Specifications</h2><p class="muted" style="margin:8px 0 12px">Empty means we do not know it, not that the answer is no.</p>${specFields(p, C.groupOf(p), edit)}
${choices.length > 1 ? `<h2 style="margin:28px 0 8px">Competes with</h2>${choices.map((x) => `<label class="chk"><input type="checkbox" name="competes" value="${x.id}" ${ours.includes(x) ? 'checked' : ''} ${edit ? '' : 'disabled'}>${esc(x.name)}</label>`).join('')}` : ''}
${edit ? '<div class="row" style="margin-top:24px"><button class="primary">Save changes</button></div>' : ''}</div></div></form></div>`;
});

async function save(form) {
  const p = byId(form.dataset.id);
  await run(form.querySelector('.primary'), async () => {
    const { fields, extras } = readSpecs(form, p.extras);
    const patch = { description: form.elements.description.value.trim() || null, extras };
    for (const f of FIELDS) if (f.label in fields) patch[f.col] = fields[f.label];
    const boxes = [...form.querySelectorAll('[name=competes]')];
    if (boxes.length) {
      const on = boxes.filter((b) => b.checked).map((b) => Number(b.value));
      if (!on.length) return notice('Choose at least one of our products, or delete this competitor.');
      patch.competes_with = on;
    }
    await updateProduct(p.id, patch);
    render(true);
    notice('Saved for the whole team');
  }, errorText);
}

export function initCompetitors() {
  register({
    rivalFilter: (el, key) => {
      filter[key] = el.value;
      $('#rivals').innerHTML = result();
    },
    readMore: (id, button) => {
      button.disabled = true;
      readPages([id]);
    },
    removeRival: (id) => removeProduct(id, ['competitors']),
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'rival') return;
    e.preventDefault();
    save(e.target);
  });
}
