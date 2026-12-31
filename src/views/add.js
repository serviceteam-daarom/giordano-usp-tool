// Add one product, or change its name, photo, country and link.
//   #/add/competitor/<our product id>/<name or link>   #/add/product   #/add/edit/<id>
import { $, esc, act, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { safeUrl, assetUrl } from '../lib/format.js';
import { state, byId, canEdit, isAdmin, canEditProduct, webReady, aiReady } from '../state.js';
import { notice } from '../ui/modal.js';
import { research, readPage, createProduct, updateProduct, uploadProductImage } from '../data/api.js';
import * as C from '../domain/compare.js';
import { ALL_COUNTRIES } from '../domain/countries.js';
import { FIELDS } from '../domain/attributes.js';
import { view, href, render, nav, run } from './shell.js';
import { back, specFields, readSpecs, claimChecks, readClaims, errorText, problem } from './common.js';
import { readingFor, pageSpecs } from '../domain/specs.js';
import { setSource } from '../domain/sources.js';
import { removeProduct } from './products.js';

let D = null; // the product being added or changed
const blank = (own, groupId) => ({ own, groupId, brand: own ? 'Giordano Global' : '', name: '', url: '', image: '', images: [], country: '', description: '', usps: [], fields: Object.fromEntries(FIELDS.map((f) => [f.label, null])), extras: {}, raw: '', competesWith: [] });

view('add', (kind, id, query) => {
  const key = location.hash;
  if (kind === 'edit') {
    const p = byId(id);
    if (!p || !canEditProduct(p)) return null;
    if (D?.key !== key) D = { key, step: 'form', edit: p.id, p: { ...structuredClone(p), images: [] } };
  } else if (!canEdit() || (kind === 'product' && !isAdmin())) return null;
  else if (D?.key !== key) {
    const ours = byId(id);
    const own = kind === 'product';
    D = { key, step: 'ask', p: { ...blank(own, ours?.groupId ?? state.groups[0]?.id), competesWith: own ? [] : likely(ours) }, q: query ?? '' };
    if (query) queueMicrotask(() => lookUp(query));
  }
  return { ask, busy, form }[D.step]();
});

/** Our products a new competitor most likely competes with. */
function likely(ours) {
  const first = ours ?? state.products.find((x) => x.own && x.groupId === state.groups[0]?.id);
  return first ? [first.id, ...C.siblings(first).map((x) => x.id)] : [];
}

const home = () => (D.edit ? (D.p.own ? href('product', D.edit, 'details') : href('competitor', D.edit)) : D.p.own ? '#/' : '#/competitors');

const ask = () => `<div class="page step">${back(home(), 'Back')}<h1 style="margin-top:8px">${D.p.own ? 'Add our product' : 'Add a competitor'}</h1><p class="muted" style="margin:12px 0 24px">${webReady() ? 'Type a name or paste the link of the product page. We fill in what we can find.' : 'Paste the link of the product page. We fill in what we can find.'}</p><form id="lookup" class="ask"><input class="in" name="q" maxlength="400" aria-label="Name or link" value="${esc(D.q)}" placeholder="${webReady() ? 'Company name or link' : 'https://'}"><button class="primary">Look it up</button></form>${D.error ? `<p class="error" role="alert" style="margin-top:14px">${esc(D.error)}</p>` : ''}<button class="txt" style="margin-top:14px" ${act('fillMyself')}>Fill it in myself</button></div>`;

const busy = () => `<div class="page step"><h1>Looking up ${esc(D.q)}</h1><div class="load"><i style="width:60%"></i></div><p class="muted" role="status">Finding and reading the product page. This takes about half a minute.</p></div>`;

function form() {
  const p = D.p;
  const g = C.groupOf(p);
  const pics = [...new Set([p.image, ...p.images].filter(Boolean))].slice(0, 8);
  const ours = state.products.filter((x) => x.own && x.groupId === p.groupId);
  const field = (label, name, extra = '') => `<label>${label}<input class="in" name="${name}" value="${esc(p[name] ?? '')}" ${extra}></label>`;
  return `<div class="page step">${back(home(), 'Back')}<h1 style="margin-top:8px">${D.edit ? esc(C.fullName(p)) : D.found ? 'Is this the right product?' : 'Fill in what you know'}</h1><p class="muted" style="margin:12px 0 22px">${D.edit ? 'These changes are for the whole team.' : D.found ? `We filled in ${C.known(p)} of ${g.attributes.length} details. Check them and correct what is wrong.` : 'Only the company and the product name are required.'}</p>
<form id="product" data-form class="stack"><div class="b3" style="margin-top:0;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:16px 20px">${field(p.own ? 'Brand' : 'Company', 'brand', 'maxlength="45" required')}${field('Product name', 'name', 'maxlength="60" required')}${p.own ? '' : field('Country', 'country', 'maxlength="60" list="lands" placeholder="Not known"')}${field('Link to the product page', 'url', 'maxlength="500" placeholder="https://"')}
${state.groups.length > 1 ? `<label>Product group<select class="in" name="groupId">${state.groups.map((x) => `<option value="${x.id}" ${x.id === p.groupId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : ''}</div><datalist id="lands">${ALL_COUNTRIES.map((c) => `<option value="${c}">`).join('')}</datalist>
<div><h3>Photo</h3><div class="pics" style="margin-top:10px">${pics.map((u) => `<button type="button" class="${u === p.image ? 'on' : ''}" aria-label="Use this photo" aria-pressed="${u === p.image}" ${act('usePhoto', u)}><img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(assetUrl(u))}"></button>`).join('')}<label class="btn" style="cursor:pointer">${icon('plus')} Upload<input type="file" id="photo" accept="image/jpeg,image/png,image/webp" hidden></label></div></div>
${D.edit ? '' : `<label>What is it?<textarea class="in" name="description" rows="3" maxlength="2000">${esc(p.description)}</textarea></label><div><h3 style="margin-bottom:8px">Specifications</h3>${specFields(p, g, true)}</div><div><h3>${p.own ? 'Our USPs' : 'What they claim'}</h3>${claimChecks(p, g)}</div>${!p.own && ours.length > 1 ? `<div><h3>Competes with</h3>${ours.map((x) => `<label class="chk"><input type="checkbox" name="competes" value="${x.id}" ${!p.competesWith.length || p.competesWith.includes(x.id) ? 'checked' : ''}>${esc(x.name)}</label>`).join('')}</div>` : ''}`}
<div class="row"><button class="primary">${D.edit ? 'Save changes' : p.own ? 'Save product' : 'Save and compare'}</button>${D.edit ? (p.own && isAdmin() ? `<button type="button" class="txt" ${act('removeOwn', D.edit)}>Delete product</button>` : '') : `<button type="button" class="txt" ${act('askAgain')}>Search again</button>`}</div></form></div>`;
}

/** Copies what is typed into the draft, so changing a photo or group loses nothing. */
function keep(form, strict) {
  const p = D.p;
  const v = (n) => form.elements[n]?.value.trim() ?? '';
  Object.assign(p, { brand: v('brand'), name: v('name'), url: v('url'), country: p.own ? p.country : v('country') });
  if (!D.edit) {
    p.description = v('description');
    try {
      const { fields, extras } = readSpecs(form, p.extras);
      Object.assign(p.fields, fields);
      p.extras = extras;
    } catch (err) {
      if (strict) throw err;
    }
    p.usps = readClaims(form);
    const boxes = [...form.querySelectorAll('[name=competes]')];
    if (boxes.length) p.competesWith = boxes.filter((b) => b.checked).map((b) => Number(b.value));
  }
}

async function lookUp(q) {
  const job = D;
  const p = job.p;
  const link = /^https?:\/\//i.test(q) || /^[\w-]+(\.[\w-]+)+(\/|$)/.test(q);
  Object.assign(job, { q, step: 'busy', error: '' });
  render();
  try {
    let url = link ? safeUrl(q.replace(/^http:/i, 'https:').replace(/^(?!https:)/i, 'https://')) : '';
    if (link && !url) throw problem('This link does not work. Paste the full address.');
    const g = C.groupOf(p);
    if (!url) {
      if (!webReady()) throw problem('Searching by name needs a web search key (Settings). Paste the link of the product page instead.');
      url = (await research('product', { query: q, about: state.products.find((x) => x.own && x.groupId === p.groupId)?.keywords[0] ?? g.name })).url;
    }
    let page;
    if (webReady() && aiReady()) page = await research('details', { url, product: link ? '' : q, ...readingFor(g) });
    else {
      const read = await readPage(url);
      page = { url, text: read.text, images: read.image ? [read.image] : [], claims: [] };
    }
    const specs = pageSpecs(page, g);
    Object.assign(p, {
      url,
      brand: p.own ? p.brand : page.company || (link ? new URL(url).hostname.replace(/^www\./, '').split('.')[0].replace(/^./, (c) => c.toUpperCase()) : q).slice(0, 45),
      name: page.product || (page.title ?? '').split(/\s[|·–-]\s/)[0].slice(0, 60),
      country: page.country ?? '',
      description: page.description ?? '',
      usps: page.claims ?? [],
      images: page.images ?? [],
      image: page.images?.[0] ?? '',
      raw: page.text ?? '',
      fields: { ...p.fields, ...specs.fields },
      extras: specs.extras,
    });
    Object.assign(job, { step: 'form', found: true });
  } catch (err) {
    Object.assign(job, { step: 'ask', error: err.shown || !/fetch|network/i.test(err.message) ? err.message : 'This page could not be read. Fill it in yourself.' });
  }
  if (D === job && location.hash === job.key) {
    render();
    if (job.step === 'form') state.dirty = true;
  }
}

async function save(form) {
  const p = D.p;
  await run(form.querySelector('.primary'), async () => {
    keep(form, true);
    if (!p.brand || !p.name) throw problem('Fill in the company and the product name');
    if (p.url && !safeUrl(p.url)) throw problem('The link must start with https://');
    let image = p.image || null;
    let photoProblem = '';
    // Photos found on the web are copied, so they stay available.
    if (/^https:/.test(image ?? '') && !image.includes('.supabase.co/')) {
      image = await research('image', { url: image }).then((r) => r.url).catch((err) => {
        photoProblem = err.message;
        return null;
      });
      // A photo that cannot be copied never replaces the one we have.
      if (!image && D.edit) image = byId(D.edit).image;
    }
    if (D.edit) {
      const before = byId(D.edit);
      await updateProduct(D.edit, { brand: p.brand, name: p.name, source_url: p.url || null, country: p.country || null, group_id: p.groupId, image_path: image, ...(before.groupId === p.groupId ? {} : { competes_with: [] }) });
      state.dirty = false;
      location.hash = home();
      D = null;
      return notice(photoProblem ? `Saved, but without the new photo. ${photoProblem}` : 'Saved for the whole team');
    }
    const ours = state.products.filter((x) => x.own && x.groupId === p.groupId);
    if (!p.own && ours.length > 1 && form.querySelector('[name=competes]') && !p.competesWith.length) throw problem('Choose at least one of our products it competes with');
    const saved = await createProduct({ ...p, image, sources: setSource({}, [...Object.keys(p.fields).filter((k) => p.fields[k] !== null && p.fields[k] !== ''), ...Object.keys(p.extras)], p.url ? { url: p.url } : {}), competesWith: p.own ? [] : p.competesWith.filter((id) => ours.some((x) => x.id === id)), origin: p.own ? 'Giordano Global' : p.url ? new URL(p.url).hostname.replace(/^www\./, '').slice(0, 80) : 'User supplied' });
    D = null;
    state.dirty = false;
    const own = saved.own ? null : C.ownFor(saved)[0];
    if (saved.own) nav('product', saved.id, 'details');
    else if (own) nav('compare', own.id, saved.id);
    else nav('competitor', saved.id);
    notice(photoProblem ? `Added, but without a photo. ${photoProblem}` : saved.own ? 'Product added' : 'Competitor added');
  }, (err) => errorText(err, 'Could not save. Your input is still here.'));
}

export function initAdd() {
  register({
    fillMyself: () => {
      Object.assign(D, { step: 'form', found: false });
      if (D.q && !/[./]/.test(D.q) && !D.p.own) D.p.brand = D.q.slice(0, 45);
      render();
    },
    askAgain: () => {
      Object.assign(D, { step: 'ask', p: { ...blank(D.p.own, D.p.groupId), competesWith: D.p.competesWith } });
      render();
    },
    usePhoto: (url) => {
      keep($('#product'));
      D.p.image = url;
      render(true);
      state.dirty = true;
    },
    removeOwn: (id) => {
      const p = byId(id);
      if (C.rivals(p).length) return notice('This product still has competitors. Delete or move those first.');
      removeProduct(id, ['']);
    },
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id === 'lookup') {
      e.preventDefault();
      const q = e.target.elements.q.value.trim();
      if (q) lookUp(q);
    }
    if (e.target.id === 'product') {
      e.preventDefault();
      save(e.target);
    }
  });
  document.addEventListener('change', async (e) => {
    if (e.target.id === 'photo' && e.target.files[0]) {
      keep($('#product'));
      const job = D;
      notice('Uploading photo');
      try {
        const url = await uploadProductImage(e.target.files[0]);
        job.p.image = url;
        job.p.images.unshift(url);
        if (D === job) render(true);
        state.dirty = true;
      } catch (err) {
        notice(/JPG|2 MB/.test(err.message) ? err.message : errorText(err, 'Upload failed'));
      }
    }
    if (e.target.name === 'groupId' && e.target.closest('#product')) {
      keep($('#product'));
      D.p.groupId = Number(e.target.value);
      D.p.competesWith = [];
      render(true);
      state.dirty = true;
    }
  });
}
