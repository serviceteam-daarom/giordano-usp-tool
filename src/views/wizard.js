// "Find competitors" wizard:
//   1. Product      pick a Giordano product, or fetch any product from a website
//   2. Competitors  web search finds competing companies and their comparable product
//   3. Compare      every specification side by side, editable, then save
// Every value stays editable. Web and AI values are suggestions, shown in a fixed short notation.
import { $, esc, act, onInput, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { safeUrl, assetUrl } from '../lib/format.js';
import { state, byId, ownProducts, tavilyReady, aiReady } from '../state.js';
import { openBox, closeModal, notice, modal } from '../ui/modal.js';
import { FIELDS, extract, fieldByLabel, base, overrideKey } from '../domain/attributes.js';
import { normalize, formatFor } from '../domain/normalize.js';
import { research, aiFields, createProduct, createComparisonFrom, uploadProductImage } from '../data/api.js';
import { load, go } from './workspace.js';
import { requireEdit, errorText } from './common.js';

const MAX_COMPETITORS = 4;
const STEPS = ['Product', 'Competitors', 'Compare & save'];
const unitOf = (label) => fieldByLabel(label)?.unit?.trim() ?? '';

let W = null;

const emptyFields = () => Object.fromEntries(FIELDS.map((f) => [f.label, '']));

function draftFromProduct(p) {
  const fields = {};
  for (const f of FIELDS) fields[f.label] = p.fields[f.label] === null || p.fields[f.label] === undefined ? '' : String(p.fields[f.label]);
  return { id: p.id, brand: p.brand, name: p.name, url: p.url ?? '', image: p.image ?? '', images: [], fields, raw: p.raw ?? '', status: 'saved' };
}

const newDraft = (extra = {}) => ({ id: null, brand: '', name: '', url: '', image: '', images: [], fields: emptyFields(), raw: '', status: 'empty', ...extra });

// ---------------------------------------------------------------------------
// Reading a product from the web
// ---------------------------------------------------------------------------

function productName(title, brand) {
  let t = String(title || '').split(/\s[|·–-]\s/)[0].trim();
  if (brand) t = t.replace(new RegExp('^' + brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*', 'i'), '');
  return t.slice(0, 60);
}

/** Fills a draft from page text: regex first, AI for the rest, then the fixed notation. */
async function fillDraft(draft, page) {
  draft.url = page.url || draft.url;
  draft.raw = page.text || '';
  draft.images = page.images ?? [];
  if (!draft.image && draft.images.length) draft.image = draft.images[0];
  if (!draft.name) draft.name = productName(page.title, draft.brand);
  if (!draft.brand && page.url) draft.brand = new URL(page.url).hostname.replace(/^www\./, '').split('.')[0].replace(/^\w/, (c) => c.toUpperCase());
  for (const f of FIELDS) if (!draft.fields[f.label]) draft.fields[f.label] = normalize(f.label, extract(draft.raw, f.label));
  // Patterns the generic extractor misses: sizes in cm and egg weight ranges.
  const flat = draft.raw.replace(/\s+/g, ' ');
  if (!draft.fields.Footprint) {
    const dims = flat.match(/\d+(?:[.,]\d+)?\s*(?:mm|cm)?\s*[x×*]\s*\d+(?:[.,]\d+)?(?:\s*[x×*]\s*\d+(?:[.,]\d+)?)?\s*(?:mm|cm)/i);
    if (dims) draft.fields.Footprint = normalize('Footprint', dims[0]);
  }
  if (!draft.fields['Egg size']) {
    const eggs = flat.match(/(?:up to|max(?:imum)?)\s*\d{2,3}\s*g|\d{2,3}\s*(?:-|–|to)\s*\d{2,3}\s*g/i);
    if (eggs) draft.fields['Egg size'] = normalize('Egg size', eggs[0]);
  }
  if (aiReady()) {
    const missing = FIELDS.filter((f) => !draft.fields[f.label]).map((f) => f.label);
    if (missing.length) {
      const values = await aiFields(draft.raw, missing, Object.fromEntries(missing.map((m) => [m, formatFor(m)]))).catch(() => ({}));
      for (const m of missing) if (values[m]) draft.fields[m] = normalize(m, values[m]);
    }
  }
  draft.status = 'found';
}

async function fetchDraft(draft, request) {
  draft.status = 'loading';
  try {
    const page = await research('product', request);
    await fillDraft(draft, page);
  } catch (err) {
    draft.status = 'failed';
    draft.error = err.message;
  }
}

// ---------------------------------------------------------------------------
// Shared pieces of markup
// ---------------------------------------------------------------------------

function stepper() {
  return `<ol class="wz-steps">${STEPS.map(
    (s, i) => `<li class="${i === W.step ? 'on' : i < W.step ? 'done' : ''}"><span class="mono">0${i + 1}</span>${s}</li>`,
  ).join('')}</ol>`;
}

const imgSrc = (u) => (u ? (u.startsWith('https://') ? safeUrl(u) : assetUrl(u)) : '');

function imagePicker(draft, key) {
  const list = [...new Set([draft.image, ...draft.images].filter(Boolean))].slice(0, 10);
  return `<div class="wz-images">${list
    .map(
      (u) =>
        `<button type="button" class="wz-img ${u === draft.image ? 'on' : ''}" aria-label="Use this photo" ${act('wzPickImage', key, u)}><img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(imgSrc(u))}"></button>`,
    )
    .join('')}<label class="wz-img wz-upload" title="Upload a photo">${icon('plus')}<input type="file" accept="image/jpeg,image/png,image/webp" data-key="${esc(key)}" hidden></label></div>${
    list.length ? '' : '<p class="reading">No photo found. Upload one, or save without a photo.</p>'
  }`;
}

function fieldInputs(draft, key) {
  return `<div class="wz-fields">${FIELDS.map((f) => {
    const unit = unitOf(f.label);
    return `<label><span>${esc(f.label)}${unit ? ` <small>(${unit})</small>` : ''}</span><input value="${esc(draft.fields[f.label])}" maxlength="60" placeholder="${esc(example(f.label))}" ${onInput('wzField', key, f.label)}></label>`;
  }).join('')}</div>`;
}

function draftEditor(draft, key) {
  return `<div class="wz-editor">${imagePicker(draft, key)}<div class="wz-fields wz-ident"><label><span>Brand / company</span><input value="${esc(draft.brand)}" maxlength="45" ${onInput(
    'wzMeta',
    key,
    'brand',
  )}></label><label><span>Product</span><input value="${esc(draft.name)}" maxlength="60" ${onInput('wzMeta', key, 'name')}></label><label class="wide"><span>Product page</span><input value="${esc(
    draft.url,
  )}" maxlength="500" placeholder="https://…" ${onInput('wzMeta', key, 'url')}></label></div>${fieldInputs(draft, key)}</div>`;
}

/** "e.g." part of the format hint, used as placeholder. */
function example(label) {
  const m = formatFor(label).match(/e\.g\. (.*)$/);
  return m ? 'e.g. ' + m[1].replace(/"/g, '') : '';
}

const draftOf = (key) => (key === 'main' ? W.main : W.competitors[Number(key)]);

// ---------------------------------------------------------------------------
// Steps
// ---------------------------------------------------------------------------

function render() {
  const body = [stepOne, stepTwo, stepThree][W.step]();
  openBox('Find competitors', stepper() + body);
  modal().classList.add('wizard');
  bindUploads();
}

function stepOne() {
  const own = ownProducts();
  const tabs = `<div class="controls wz-tabs"><button class="${W.source === 'library' ? 'on' : ''}" ${act('wzSource', 'library')}>Giordano product</button><button class="${
    W.source === 'web' ? 'on' : ''
  }" ${act('wzSource', 'web')}>From a website</button></div>`;
  let content;
  if (W.source === 'library') {
    content = `<p class="muted">Which product do you want to compare? Sales arguments work best with a Giordano product.</p><div class="wz-list">${own
      .map(
        (p) =>
          `<button class="option ${W.main?.id === p.id ? 'on' : ''}" ${act('wzPickOwn', p.id)}>${p.image ? `<img class="thumb" alt="" src="${esc(assetUrl(p.image))}">` : ''}<span><small>${esc(
            p.brand,
          )}</small>${esc(p.name)}<small>${esc([p.fields['Eggs per tray'] && p.fields['Eggs per tray'] + ' eggs', p.fields['Egg size']].filter(Boolean).join(' · '))}</small></span><em>${
            W.main?.id === p.id ? 'Selected' : 'Select'
          }</em></button>`,
      )
      .join('')}</div>`;
  } else {
    const d = W.main && !W.main.id ? W.main : null;
    content = `<p class="muted">Paste a product page, or describe the product. The page is read for you, and you can change every value afterwards.</p><form class="wz-search" id="wzfind"><input id="wzq" maxlength="300" placeholder="https://… or company and product name" value="${esc(
      W.query ?? '',
    )}"><button class="dark">${icon('search')} Fetch product</button></form>${
      tavilyReady() ? '' : '<p class="reading">Web search needs a Tavily key (Settings). You can still fill in everything yourself.</p>'
    }<p class="reading" id="wzmsg">${d?.status === 'loading' ? 'Reading the product page…' : d?.status === 'failed' ? esc(d.error) : d?.status === 'found' ? 'Found. Check the values below and correct anything that is off.' : ''}</p>${
      d ? draftEditor(d, 'main') : `<button class="btn" ${act('wzManual')}>${icon('pencil')} Fill in manually</button>`
    }`;
  }
  const ready = W.main && (W.main.id || (W.main.brand && W.main.name));
  return `${tabs}${content}<div class="wz-nav between"><span></span><button class="primary" ${act('wzNext')} ${ready ? '' : 'disabled'}>Next: competitors</button></div>`;
}

function stepTwo() {
  const m = W.main;
  const companies = W.companies;
  const picked = W.competitors.length;
  const companyList = !tavilyReady()
    ? '<p class="reading">Add a Tavily key in Settings to find competitors automatically. You can still add them by URL below.</p>'
    : companies === null
      ? '<p class="reading">Searching the web for competing companies…</p>'
      : companies.error
        ? `<p class="reading">${esc(companies.error)}</p>`
        : companies.length
          ? `<div class="wz-companies">${companies
              .map((c, n) => {
                const added = W.competitors.some((x) => x.domain === c.domain);
                const on = W.selected.has(n) || added;
                return `<label class="wz-company ${on ? 'on' : ''}"><input type="checkbox" ${on ? 'checked' : ''} ${!added && (on || W.selected.size < MAX_COMPETITORS - picked) ? '' : 'disabled'} ${onInput(
                  'wzToggleCompany',
                  n,
                )}><span><b>${esc(c.name)}${added ? ' <small>· added</small>' : ''}</b><small>${esc(c.domain)}${c.country ? ' · ' + esc(c.country) : ''}</small>${c.note ? `<small>${esc(c.note)}</small>` : ''}</span></label>`;
              })
              .join('')}</div><div class="flex wrap"><button class="dark" ${act('wzFindProducts')} ${W.selected.size ? '' : 'disabled'}>${icon('search')} Find their products (${W.selected.size})</button><button class="btn" ${act(
              'wzMoreCompanies',
            )}>Search again</button></div>`
          : '<p class="reading">No new competing companies found. Add one by URL below.</p>';

  const library = state.products.filter((p) => !p.own && p.id !== m.id && !W.competitors.some((c) => c.id === p.id));
  const cards = W.competitors
    .map((c, n) => {
      const head = `<div class="between"><div><small class="mono">${esc(c.brand || 'Competitor')}</small><h3>${esc(c.name || (c.status === 'loading' ? 'Finding product…' : 'New competitor'))}</h3></div><button class="circle" aria-label="Remove" title="Remove" ${act(
        'wzRemove',
        n,
      )}>${icon('close')}</button></div>`;
      if (c.status === 'loading') return `<section class="wz-card loading">${head}<p class="reading">Reading ${esc(c.domain ?? 'the product page')}…</p></section>`;
      if (c.status === 'saved') return `<section class="wz-card">${head}<p class="reading">From your library. Values can be adjusted in the next step.</p></section>`;
      return `<section class="wz-card">${head}${c.status === 'failed' ? `<p class="error">${esc(c.error)} Fill in the values yourself or remove this card.</p>` : ''}${draftEditor(c, String(n))}</section>`;
    })
    .join('');

  return `<div class="wz-main"><span class="mono">Main product</span><b>${esc(m.brand)} · ${esc(m.name)}</b></div>
<h3 class="wz-h">Competing companies</h3>${companyList}
<h3 class="wz-h">Competitors in this comparison <small>${picked} of ${MAX_COMPETITORS}</small></h3>${cards || '<p class="reading">None yet.</p>'}
<div class="wz-add"><form class="wz-search" id="wzurl"><input id="wzu" maxlength="500" placeholder="Add a competitor by product URL or company name" ${picked >= MAX_COMPETITORS ? 'disabled' : ''}><button class="btn" ${
    picked >= MAX_COMPETITORS ? 'disabled' : ''
  }>${icon('plus')} Add</button></form>${
    library.length && picked < MAX_COMPETITORS
      ? `<details><summary>Add from your library (${library.length})</summary><div class="wz-list">${library
          .map((p) => `<button class="option" ${act('wzAddLibrary', p.id)}><span><small>${esc(p.brand)}</small>${esc(p.name)}</span><em>Add</em></button>`)
          .join('')}</div></details>`
      : ''
  }</div>
<div class="wz-nav between"><button class="btn" ${act('wzBack')}>Back</button><button class="primary" ${act('wzNext')} ${
    picked && !W.competitors.some((c) => c.status === 'loading') ? '' : 'disabled'
  }>Next: compare</button></div>`;
}

function stepThree() {
  const all = [W.main, ...W.competitors];
  const head = all
    .map(
      (d) =>
        `<th>${d.image ? `<img alt="" referrerpolicy="no-referrer" src="${esc(imgSrc(d.image))}">` : '<span class="swatch">' + esc((d.brand || '?').slice(0, 2)) + '</span>'}<small>${esc(
          d.brand,
        )}</small><b>${esc(d.name)}</b></th>`,
    )
    .join('');
  const rows = FIELDS.map((f) => {
    const values = all.map((d) => d.fields[f.label] ?? '');
    const differs = new Set(values.map((v) => v.toLowerCase())).size > 1;
    return `<tr class="${differs ? 'differs' : ''}"><th>${esc(f.label)}${unitOf(f.label) ? ` <small>(${unitOf(f.label)})</small>` : ''}</th>${all
      .map((d, i) => `<td><input value="${esc(values[i])}" maxlength="60" placeholder="Not found" ${onInput('wzField', i === 0 ? 'main' : String(i - 1), f.label)}></td>`)
      .join('')}</tr>`;
  }).join('');
  const missing = all.reduce((n, d) => n + FIELDS.filter((f) => !d.fields[f.label]).length, 0);
  return `<p class="muted">All values in one notation, so they compare at a glance. Rows that differ are marked. Change anything you know better.</p><div class="wz-table"><table><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
<label class="wz-name"><span>Comparison name</span><input id="wzname" maxlength="48" value="${esc(W.name)}" ${onInput('wzName')}></label>
${missing ? `<p class="reading">${missing} values are still empty. That is fine: empty means "not stated", not "no".</p>` : ''}
<p class="error" role="alert"></p><div class="wz-nav between"><button class="btn" ${act('wzBack')}>Back</button><button class="primary" ${act('wzSave')}>Save comparison</button></div>`;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function bindUploads() {
  modal()
    .querySelectorAll('.wz-upload input')
    .forEach((input) => {
      input.onchange = async () => {
        const file = input.files[0];
        if (!file) return;
        const d = draftOf(input.dataset.key);
        try {
          notice('Uploading photo…');
          d.image = await uploadProductImage(file);
          d.images.unshift(d.image);
          render();
        } catch (err) {
          notice(err.message || 'Upload failed');
        }
      };
    });
  const find = $('#wzfind');
  if (find) find.onsubmit = (e) => (e.preventDefault(), fetchMain());
  const add = $('#wzurl');
  if (add) add.onsubmit = (e) => (e.preventDefault(), addByQuery($('#wzu').value.trim()));
}

async function fetchMain() {
  const q = $('#wzq').value.trim();
  if (!q) return;
  W.query = q;
  W.main = newDraft();
  W.main.status = 'loading';
  render();
  await fetchDraft(W.main, /^https:\/\//.test(q) ? { url: q } : { query: q });
  if (W.step === 0) render();
}

async function loadCompanies(force = false) {
  if (!tavilyReady()) return;
  if (W.companies && !force) return;
  W.companies = null;
  W.selected = new Set();
  render();
  const known = [...new Set(state.products.map((p) => p.url && safeUrl(p.url) && new URL(p.url).hostname.replace(/^www\./, '')).filter(Boolean))];
  try {
    const m = W.main;
    const { companies } = await research('competitors', {
      eggs: Number(m.fields['Eggs per tray']) || 30,
      intended_use: m.fields['Intended use'],
      known_domains: known,
    });
    W.companies = companies ?? [];
    W.companies.slice(0, Math.min(3, MAX_COMPETITORS - W.competitors.length)).forEach((_, n) => W.selected.add(n));
  } catch (err) {
    W.companies = { error: err.message };
  }
  if (W.step === 1) render();
}

async function findProducts() {
  const eggs = Number(W.main.fields['Eggs per tray']) || 30;
  const jobs = [...W.selected].map((n) => W.companies[n]).filter(Boolean);
  const taken = new Set(W.competitors.map((c) => c.domain));
  const drafts = jobs.filter((c) => !taken.has(c.domain)).slice(0, MAX_COMPETITORS - W.competitors.length).map((c) => newDraft({ brand: c.name, domain: c.domain, status: 'loading' }));
  W.competitors.push(...drafts);
  W.selected = new Set();
  render();
  await Promise.all(
    drafts.map((d) =>
      fetchDraft(d, { query: d.brand, domain: d.domain, eggs }).then(() => {
        if (W?.step === 1) render();
      }),
    ),
  );
}

async function addByQuery(q) {
  if (!q || W.competitors.length >= MAX_COMPETITORS) return;
  const d = newDraft({ status: 'loading', domain: /^https:\/\//.test(q) ? new URL(q).hostname : q });
  W.competitors.push(d);
  render();
  if (!tavilyReady()) {
    d.status = 'found';
    if (/^https:\/\//.test(q)) d.url = q;
    else d.brand = q.slice(0, 45);
  } else await fetchDraft(d, /^https:\/\//.test(q) ? { url: q } : { query: q, eggs: Number(W.main.fields['Eggs per tray']) || 30 });
  if (W?.step === 1) render();
}

function validDraft(d) {
  return d.brand.trim() && d.name.trim();
}

async function save(button) {
  const msg = modal().querySelector('.error');
  const all = [W.main, ...W.competitors];
  const bad = all.find((d) => !d.id && !validDraft(d));
  if (bad) {
    msg.textContent = 'Every product needs a brand and a product name. Go back to fill them in.';
    return;
  }
  button.disabled = true;
  msg.textContent = '';
  try {
    const ids = [];
    const over = {};
    for (const d of all) {
      if (d.id) {
        // Edits to library products are kept as reviewed values in this comparison.
        const p = byId(d.id);
        for (const label of d.edited ?? []) {
          const typed = d.fields[label].trim();
          const v = normalize(label, typed) || typed;
          const withUnit = v && fieldByLabel(label)?.unit && /^[\d.]+$/.test(v) ? v + fieldByLabel(label).unit : v;
          if (withUnit !== base(p, label)) over[overrideKey(d.id, label)] = withUnit;
        }
        ids.push(d.id);
        continue;
      }
      let image = d.image || null;
      if (image && image.startsWith('https://') && !image.includes('.supabase.co/')) {
        image = await research('image', { url: image }).then((r) => r.url).catch(() => image);
      }
      const fields = {};
      for (const f of FIELDS) {
        const v = normalize(f.label, d.fields[f.label]);
        fields[f.label] = v ? (f.number ? Number(v) || null : v) : null;
      }
      const created = await createProduct({
        brand: d.brand.trim().slice(0, 45),
        name: d.name.trim().slice(0, 60),
        url: safeUrl(d.url) || null,
        image,
        raw: d.raw.slice(0, 65000),
        fields,
        extras: {},
        origin: d.url ? new URL(safeUrl(d.url) || 'https://web').hostname.replace(/^www\./, '') : 'User supplied',
      });
      state.products.push(created);
      d.id = created.id;
      ids.push(created.id);
    }
    const comparison = await createComparisonFrom(W.name.trim().slice(0, 48) || W.main.name, ids, state.comparisons.length, over);
    state.comparisons.push(comparison);
    W = null;
    modal().classList.remove('wizard');
    closeModal();
    load(state.comparisons.length - 1);
    go(0);
    notice('Comparison saved');
  } catch (err) {
    msg.textContent = errorText(err, 'Could not save. Your input is still here; try again.');
    button.disabled = false;
  }
}

export function openWizard(start = {}) {
  if (!requireEdit()) return;
  const current = byId(state.ids[0]);
  const ownStart = start.source !== 'web' && current?.own ? current : ownProducts()[0];
  W = {
    step: 0,
    source: start.source ?? 'library',
    main: start.source === 'web' ? null : ownStart ? draftFromProduct(ownStart) : null,
    competitors: [],
    companies: null,
    selected: new Set(),
    name: '',
    query: '',
  };
  render();
  modal().addEventListener('close', () => modal().classList.remove('wizard'), { once: true });
}

export function initWizard() {
  register({
    openWizard: (arg) => openWizard(typeof arg === 'string' ? { source: arg } : {}),
    wzSource: (s) => {
      W.source = s;
      if (s === 'library' && (!W.main || !W.main.id)) W.main = ownProducts()[0] ? draftFromProduct(ownProducts()[0]) : null;
      if (s === 'web' && W.main?.id) W.main = null;
      render();
    },
    wzPickOwn: (id) => {
      W.main = draftFromProduct(byId(id));
      render();
    },
    wzManual: () => {
      W.main = newDraft({ status: 'found' });
      render();
    },
    wzMeta: (el, key, prop) => {
      draftOf(key)[prop] = el.value;
      if (W.step === 0) $('.wz-nav .primary').disabled = !(W.main.brand && W.main.name);
    },
    wzField: (el, key, label) => {
      const d = draftOf(key);
      d.fields[label] = el.value;
      (d.edited ??= new Set()).add(label);
    },
    wzPickImage: (key, url) => {
      draftOf(key).image = url;
      render();
    },
    wzToggleCompany: (el, n) => {
      if (el.checked) W.selected.add(n);
      else W.selected.delete(n);
      render();
    },
    wzFindProducts: findProducts,
    wzMoreCompanies: () => loadCompanies(true),
    wzAddLibrary: (id) => {
      W.competitors.push(draftFromProduct(byId(id)));
      render();
    },
    wzRemove: (n) => {
      W.competitors.splice(n, 1);
      render();
    },
    wzName: (el) => (W.name = el.value),
    wzBack: () => {
      W.step = Math.max(0, W.step - 1);
      render();
    },
    wzNext: () => {
      if (W.step === 0) {
        // Normalise what the user typed for the main product before moving on.
        if (!W.main.id) for (const f of FIELDS) W.main.fields[f.label] = normalize(f.label, W.main.fields[f.label]) || W.main.fields[f.label];
        W.step = 1;
        W.name ||= `${W.main.name} vs competitors`.slice(0, 48);
        render();
        loadCompanies();
        return;
      }
      if (W.step === 1) {
        for (const c of W.competitors) if (!c.id) for (const f of FIELDS) c.fields[f.label] = normalize(f.label, c.fields[f.label]) || c.fields[f.label];
        W.step = 2;
        render();
      }
    },
    wzSave: save,
  });
}

