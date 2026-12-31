// Every competitor of every product, and one competitor in detail.
import { $, esc, act, register, onInput, onChange } from '../lib/dom.js';
import { state, byId, canEdit, canEditProduct, isAdmin } from '../state.js';
import { notice, openBox } from '../ui/modal.js';
import { updateProduct } from '../data/api.js';
import { FIELDS } from '../domain/attributes.js';
import * as C from '../domain/compare.js';
import { view, href, render, run } from './shell.js';
import { brandMark, hasLogo, pic, sourceLink, claimText, knownText, back, specFields, readSpecs, errorText, ownOptions } from './common.js';
import { companyProfiles, companyByName } from '../domain/companies.js';
import { removeProduct, versions, typedSources } from './products.js';
import { canRead, readPages } from './reading.js';

const filter = { q: '', country: '', own: '' };
const all = () => state.products.filter((p) => !p.own);

function result() {
  const q = filter.q.trim().toLowerCase();
  const own = byId(filter.own);
  const list = (own ? C.rivals(own) : all()).filter((r) => (!filter.country || (r.country || '-') === filter.country) && (!q || [r.brand, r.name, r.country, r.description, ...r.usps].join(' ').toLowerCase().includes(q)));
  const companies = companyProfiles(list);
  const lands = [...new Set(companies.map((c) => c.countries[0] ?? ''))].sort((a, b) => (a || '\uffff').localeCompare(b || '\uffff'));
  return `<p class="muted" style="margin-top:18px" role="status">${C.count(companies.length, 'company')}, ${C.count(list.length, 'product')}</p>${
    lands
      .map((land) => {
        const here = companies.filter((c) => (c.countries[0] ?? '') === land);
        return `<div class="cty"><h3>${esc(land || 'Country not stated')}<span>${C.count(here.length, 'company')}</span></h3>${here.map(companyRow).join('')}</div>`;
      })
      .join('') || '<p style="padding:26px 0">Nobody found. Change the filters or look the company up.</p>'
  }`;
}

const against = (c) => (c.against.length > 3 ? `${c.against.slice(0, 2).map((p) => p.name).join(', ')} and ${c.against.length - 2} more` : c.against.map((p) => p.name).join(', ')) || 'none of our products yet';
const companyRow = (c) =>
  `<div class="rv"><span>${pic(c.products.find((p) => p.image) ?? c.products[0])}</span><div>${hasLogo(c.products[0]) ? brandMark(c.products[0], 'small') : ''}<h4><a href="${href('company', c.name)}">${esc(c.name)}</a></h4><p class="muted small">${c.products.length > 1 ? `${c.products.length} products: ` : ''}${esc(c.products.map((p) => p.name).join(', '))}</p></div><p class="small cl"><b style="font-weight:600">Claims:</b> ${esc(claimText({ usps: c.usps.map((u) => u.usp) }))}<br><span class="muted">Competes with ${esc(against(c))}</span></p><a class="txt ac" href="${href('company', c.name)}">View</a></div>`;

/** One company: all its products, what it claims and what we can say about it. */
view('company', (name) => {
  const c = companyByName(state.products, name);
  if (!c) return null;
  const b = c.brand;
  const site = b?.website || c.products.map((p) => p.url).find(Boolean);
  return `<div class="page">${back('#/competitors', 'All competitors')}<div class="head" style="margin:8px 0 0"><div>${b?.logo ? brandMark(c.products[0], 'big') : ''}<h1>${esc(c.name)}</h1></div>${b && canEdit() ? `<a class="btn" href="${href('brand', b.id)}">${b.logo ? 'Change logo and details' : 'Add logo and details'}</a>` : ''}</div><p class="muted" style="margin-top:10px;font-size:17px">${esc(c.countries.join(', ') || 'Country not stated')}. ${C.count(c.products.length, 'product')}.${site ? ` ${b?.website ? 'Website' : 'Source'}: ${sourceLink({ url: site })}` : ''}</p>
<section class="s" style="padding-top:36px"><h2>Products</h2>${c.products.map((p) => `<div class="rv"><span>${pic(p)}</span><div><h4><a href="${href('competitor', p.id)}">${esc(p.name)}</a></h4><p class="muted small">${esc(C.groupOf(p).name)}${p.status === 'active' ? '' : ', no longer available'}</p></div><p class="small cl">${esc(p.description || 'No description yet.')}<br><span class="muted">${knownText(p)}</span></p><a class="txt ac" href="${href('competitor', p.id)}">Details</a></div>`).join('')}${canEdit() ? `<a class="txt" style="margin-top:10px" href="${href('add', 'competitor', c.against[0]?.id ?? '', '')}">Add another product</a>` : ''}</section>
<section class="s"><h2>What they claim</h2>${c.usps.length ? c.usps.map((u) => `<div class="line" style="padding:12px 0"><div><b style="font-weight:600">${esc(u.usp)}</b></div><span class="muted small">${c.products.length > 1 ? esc(u.products.map((p) => p.name).join(', ')) : ''}</span></div>`).join('') : '<p class="muted" style="margin-top:8px">No USPs found on their pages.</p>'}</section>
<section class="s"><h2>Against our products</h2>${
    c.products
      .flatMap((p) => C.ownFor(p).map((own) => [own, p]))
      .map(([own, p]) => `<div class="line"><div><h3>${esc(own.name)}${c.products.length > 1 ? ` or ${esc(p.name)}` : ''}</h3><p class="muted small">${esc(C.verdict(own, p))}</p></div><a class="txt" href="${href('compare', own.id, p.id)}">Selling points</a></div>`)
      .join('') || '<p class="muted" style="margin-top:8px">Not linked to one of our products yet.</p>'
  }</section></div>`;
});

view('competitors', () => {
  const options = [...new Set(all().map((r) => r.country || '-'))].sort((a, b) => (a === '-' ? 1 : b === '-' ? -1 : a.localeCompare(b)));
  return `<div class="page"><div class="head"><div><h1>All competitors</h1><p class="muted" style="margin-top:8px">Every company we know, per country.</p></div>${canEdit() ? `<div class="row"><button class="primary" ${act('findFor')}>Find competitors with AI</button><a class="btn" href="#/add/competitor">Add one myself</a></div>` : ''}</div>
<div class="filt"><input class="in" type="search" value="${esc(filter.q)}" aria-label="Search competitors" placeholder="Search a company or a claim" ${onInput('rivalFilter', 'q')}><select class="in" aria-label="Country" ${onChange('rivalFilter', 'country')}><option value="">All countries</option>${options
    .map((c) => `<option value="${esc(c)}" ${filter.country === c ? 'selected' : ''}>${c === '-' ? 'Country not stated' : esc(c)}</option>`)
    .join('')}</select><select class="in" aria-label="Our product" ${onChange('rivalFilter', 'own')}><option value="">Against all our products</option>${ownOptions(filter.own)}</select></div><div id="rivals">${result()}</div></div>`;
});

view('competitor', (id) => {
  const p = byId(id);
  if (!p || p.own) return null;
  const edit = canEditProduct(p);
  const ours = C.ownFor(p);
  const choices = state.products.filter((x) => x.own && x.groupId === p.groupId);
  return `<div class="page">${back(href('company', p.brand), p.brand)}<form id="rival" data-form data-id="${p.id}"><div class="prod" style="margin-top:12px"><div><div class="ph">${pic(p)}</div>
<p style="margin-top:16px" class="muted small">Country: ${esc(p.country || 'not stated on their page')}<br>Source: ${sourceLink(p)}</p>
<div class="stack" style="gap:6px;justify-items:start;margin-top:14px">${ours.length ? `<button type="button" class="btn" ${act('against', p.id)}>Selling points against ${esc(p.brand)}</button>` : ''}${edit && canRead(p) ? `<button type="button" class="txt" ${act('readMore', p.id)}>Look up missing details on their page</button>` : ''}${edit ? `<a class="txt" href="${href('add', 'edit', p.id)}">Change name, country, link or photo</a>` : ''}${isAdmin() || p.createdBy === state.profile.id ? `<button type="button" class="txt" ${act('removeRival', p.id)}>Delete</button>` : ''}${edit ? `<button type="button" class="txt" ${act('available', p.id)}>${p.status === 'active' ? 'They no longer sell this' : 'They sell this again'}</button>` : ''}<a class="txt" href="${href('history', 'products', p.id)}">History</a></div></div>
<div><h1 style="font-size:36px">${esc(p.brand)} ${esc(p.name)}</h1><label style="display:block;margin-top:14px">What is it?<textarea class="in" name="description" rows="3" maxlength="2000" ${edit ? '' : 'readonly'}>${esc(p.description)}</textarea></label>
<h2 style="margin-top:28px">What they claim</h2><p style="margin-top:8px">${esc(claimText(p))}.</p>${edit ? `<button type="button" class="txt" ${act('editClaims', p.id)}>Change their claims</button>` : ''}
<h2 style="margin-top:28px">Specifications</h2><p class="muted" style="margin:8px 0 12px">Empty means we do not know it, not that the answer is no.</p>${specFields(p, C.groupOf(p), edit)}
${choices.length > 1 ? `<h2 style="margin:28px 0 8px">Competes with</h2>${choices.map((x) => `<label class="chk"><input type="checkbox" name="competes" value="${x.id}" ${ours.includes(x) ? 'checked' : ''} ${edit ? '' : 'disabled'}>${esc(x.name)}</label>`).join('')}` : ''}
${edit ? '<div class="row" style="margin-top:24px"><button class="primary">Save changes</button></div>' : ''}</div></div></form>${versions(p, edit)}</div>`;
});

async function save(form) {
  const p = byId(form.dataset.id);
  await run(form.querySelector('.primary'), async () => {
    const { fields, extras } = readSpecs(form, p.extras);
    const patch = { description: form.elements.description.value.trim() || null, extras, field_sources: typedSources(p, fields, extras) };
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
    findFor: () => {
      const p = byId(filter.own);
      if (p) return void (location.hash = href('search', p.id));
      openBox('For which of our products?', `<form><label>Our product<select name="own">${ownOptions()}</select></label><button class="primary">Continue</button></form>`);
      $('#modal form').onsubmit = (e) => {
        e.preventDefault();
        location.hash = href('search', e.target.elements.own.value);
      };
    },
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
