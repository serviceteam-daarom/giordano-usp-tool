import { $, esc, act, onInput, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { safeUrl } from '../lib/format.js';
import { state, byId, canEdit, tavilyReady, aiReady } from '../state.js';
import { openBox, closeModal, notice } from '../ui/modal.js';
import { FIELDS, extract, get, searchText } from '../domain/attributes.js';
import { createProduct, readPage, uploadProductImage, research, aiFields } from '../data/api.js';
import { render, snapshot, go } from './workspace.js';
import { pic, mark, source, requireEdit, errorText } from './common.js';

export function renderLibrary(v) {
  v.innerHTML = `<div class="find flex open">${icon('search')}<input type="search" placeholder="Find a product" aria-label="Find a product" ${onInput('library')}></div><div id="lib"></div>`;
  library('');
}

function library(q) {
  const { ids } = state;
  const edit = canEdit();
  $('#lib').innerHTML =
    state.products
      .map((p) => {
        if (!searchText(p).includes(q.toLowerCase())) return '';
        const on = ids.includes(p.id);
        const disabled = (p.own && on) || (!p.own && on && ids.length === 2) || (!on && !p.own && ids.length >= 5);
        const label = p.own ? (on ? 'Selected' : 'Switch') : on ? 'Remove' : 'Add';
        return `<div class="line">${pic(p, 'thumb')}<div>${mark(p)}<h3>${esc(p.name)}</h3><small>${esc(get(p.id, 'Egg size') || 'Size unknown')} · ${source(p)}</small></div>${
          edit ? `<button class="btn end" ${act('change', p.own ? 0 : -1, p.id)} ${disabled ? 'disabled' : ''}>${label}</button>` : ''
        }</div>`;
      })
      .join('') || `<p class="empty">No results. ${edit ? `<button ${act('custom')}>Create a competitor</button>` : ''}</p>`;
}

/** i >= 0 replaces column i, i < 0 adds or removes a competitor. */
function change(i, n) {
  if (!requireEdit()) return;
  snapshot();
  let ids = state.ids;
  if (i >= 0) ids[i] = n;
  else if (ids.includes(n)) {
    if (ids.length <= 2) return;
    ids = ids.filter((x) => x !== n);
  } else if (ids.length < 5) ids.push(n);
  else return;
  state.ids = ids;
  const fromLibrary = state.page === 1;
  closeModal();
  if (fromLibrary) render();
  else {
    go(0);
    if (i < 0 && ids.includes(n)) $('.sheet').scrollLeft = $('.sheet').scrollWidth;
  }
  notice('Comparison updated');
}

function choose(i) {
  if (!requireEdit()) return;
  const own = byId(state.ids[0]);
  openBox(
    i === 0 ? 'Select your tray' : i < 0 ? 'Find competitors' : 'Switch competitor',
    `<input type="search" placeholder="Search name or brand" aria-label="Search products" ${onInput('filterChoices', i)}>${
      i !== 0
        ? `<p class="muted">Suggested from your library by capacity and intended use. Select up to four alternatives.</p><button class="dark" ${act('custom')}>+ Add your own competitor</button>`
        : ''
    }${i < 0 ? '<div class="mono" style="margin:18px 0 6px">Competitor companies · web search</div><div id="companies"></div><div class="mono" style="margin:18px 0 6px">In your library</div>' : ''}<div id="choices"></div>`,
  );
  if (i < 0) loadCompanies();
  const rank = (p) => (p.fields['Eggs per tray'] === own.fields['Eggs per tray'] ? 2 : 0) + (own.slug !== 'xl-tray' && p.slug === 'bypc-30-cell' ? 1 : 0);
  const fill = (text) => {
    const { ids } = state;
    $('#choices').innerHTML =
      state.products
        .filter((p) => (i === 0 ? p.own : !p.own) && (i < 0 || !ids.includes(p.id)) && searchText(p).includes(text.toLowerCase()))
        .sort((a, b) => ids.includes(a.id) - ids.includes(b.id) || rank(b) - rank(a))
        .map((p) => {
          const on = ids.includes(p.id);
          const eggs = p.fields['Eggs per tray'];
          const fit = eggs === own.fields['Eggs per tray'] ? 'Same capacity' : eggs ? eggs + ' eggs · check suitability' : 'Capacity unknown';
          return `<button class="option" ${act('change', i, p.id)} ${i < 0 && ((on && ids.length === 2) || (!on && ids.length === 5)) ? 'disabled' : ''}>${pic(p, 'thumb')}<span><small>${esc(
            p.brand,
          )}</small>${esc(p.name)}<small>${fit} · ${esc(p.fields['Egg size'] ?? 'Not listed')}</small></span><em>${i === -1 ? (on ? 'Remove' : 'Add') : 'Select'}</em></button>`;
        })
        .join('') || '<p>No further matches.</p>';
  };
  register({ filterChoices: (el) => fill(el.value) });
  fill('');
}

function custom(prefill = {}) {
  if (typeof prefill !== 'object' || prefill instanceof Element) prefill = {};
  if (!requireEdit()) return;
  const inputs = FIELDS.map((f) => {
    const unit = f.label === 'Tray weight' ? ' (g)' : f.label === 'Footprint' ? ' (mm)' : '';
    const type = f.number ? `type="number" min="${f.integer ? 1 : 0.01}" step="${f.integer ? 1 : 'any'}"` : '';
    return `<label>${f.label}${unit}<input maxlength="110" id="f-${f.col}" data-label="${esc(f.label)}" ${type} ${onInput('markEdited')}></label>`;
  }).join('');
  const finder = tavilyReady()
    ? `<label>Find with web search</label><div class="flex"><input id="tq" maxlength="200" placeholder="Company, product name or product URL" value="${esc(prefill.query ?? '')}"><button type="button" class="dark" ${act('findProduct')}>Search</button></div><p class="reading" id="findmsg">Tavily finds the product page and fills in what it can. You can change every value.</p>`
    : '<p class="reading">Tip: an admin can add a Tavily key in Settings to fill this form from the web.</p>';
  openBox(
    'Add competitor',
    `<form id="newcomp">${finder}<div class="fields"><label>Brand / company<input required maxlength="45" id="cn" placeholder="Company name" value="${esc(prefill.brand ?? '')}"></label><label>Product<input required maxlength="60" id="cp" placeholder="Model name"></label></div><label>Public product URL · optional</label><input type="url" pattern="https://.+" id="cu" placeholder="https://…"><button type="button" class="btn" ${act('fetchPage')}>Read product page</button><p class="reading" id="fetchmsg">If the site blocks access, paste its specifications below.</p><label>Product specifications</label><textarea id="ct" maxlength="65000" placeholder="Paste product details or enter one attribute per line" ${onInput('fillFromText')}></textarea><label>Product photo · optional<input type="file" id="cimg" accept="image/jpeg,image/png,image/webp"></label><div class="fields">${inputs}</div><p class="error" role="alert"></p><button class="primary">Save competitor</button></form>`,
  );
  $('#newcomp').onsubmit = saveCompetitor;
  if (prefill.domain) findProduct(null, prefill);
}

/** Cleans a page title into a product name. */
function productName(title, brand) {
  let t = String(title || '').split(/\s[|·–-]\s/)[0].trim();
  if (brand) t = t.replace(new RegExp('^' + brand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*', 'i'), '');
  return t.slice(0, 60);
}

async function findProduct(button, prefill = {}) {
  const msg = $('#findmsg');
  if (!msg) return;
  const q = prefill.domain ? prefill.brand : $('#tq').value.trim();
  if (!q) {
    msg.textContent = 'Enter a company, product name or URL first.';
    return;
  }
  if (button) button.disabled = true;
  msg.textContent = prefill.domain ? `Searching ${prefill.domain} for a comparable tray…` : 'Searching the web…';
  try {
    const own = byId(state.ids[0]);
    const isUrl = /^https:\/\//.test(q);
    const page = await research('product', isUrl ? { url: q } : { query: q, domain: prefill.domain, eggs: own?.fields['Eggs per tray'] });
    if (!$('#ct')) return;
    $('#ct').value = page.text;
    if (page.url && !$('#cu').value) $('#cu').value = page.url;
    if (!$('#cn').value) $('#cn').value = (prefill.brand || '').slice(0, 45);
    if (!$('#cp').value) $('#cp').value = productName(page.title, $('#cn').value);
    fillFromText();
    let filled = FIELDS.filter((f) => $('#f-' + f.col).value).length;
    if (aiReady()) {
      const empty = FIELDS.filter((f) => !$('#f-' + f.col).value && !$('#f-' + f.col).dataset.edited).map((f) => f.label);
      if (empty.length) {
        msg.textContent = 'Page found. AI is reading the specifications…';
        const values = await aiFields(page.text, empty).catch(() => ({}));
        for (const f of FIELDS) {
          const el = $('#f-' + f.col);
          const v = values[f.label];
          if (!el || !v || el.value || el.dataset.edited) continue;
          el.value = f.number ? parseFloat(String(v).replace(',', '.')) || '' : v;
          if (el.value) filled++;
        }
      }
    }
    msg.textContent = `Found ${page.url ? new URL(page.url).hostname.replace(/^www\./, '') : 'a page'}. ${filled} of ${FIELDS.length} fields filled. Check the values and add your own where needed.`;
  } catch (err) {
    msg.textContent = err.message;
  } finally {
    if (button) button.disabled = false;
  }
}

let companyCache = null;
async function loadCompanies() {
  const box = $('#companies');
  if (!box) return;
  if (!tavilyReady()) {
    box.innerHTML = '<p class="reading">An admin can add a Tavily key in Settings to get competitor companies from the web.</p>';
    return;
  }
  const own = byId(state.ids[0]);
  const known = [...new Set(state.products.map((p) => p.url && new URL(p.url).hostname.replace(/^www\./, '')).filter(Boolean))];
  box.innerHTML = '<p class="reading">Searching the web for competitor companies…</p>';
  try {
    companyCache ??= (await research('competitors', { eggs: own?.fields['Eggs per tray'], intended_use: own?.fields['Intended use'], known_domains: known })).companies ?? [];
    if (!box.isConnected) return;
    box.innerHTML =
      companyCache
        .map(
          (c, n) =>
            `<button class="option" ${act('companyProduct', n)}><span class="swatch">${esc(c.name.slice(0, 2))}</span><span><small>${esc(c.domain)}${c.country ? ' · ' + esc(c.country) : ''}</small>${esc(c.name)}<small>${esc(c.note || '')}</small></span><em>Find product</em></button>`,
        )
        .join('') || '<p class="reading">No new competitor companies found.</p>';
  } catch (err) {
    if (box.isConnected) box.innerHTML = `<p class="reading">${esc(err.message)}</p>`;
  }
}

function fillFromText() {
  const text = $('#ct').value;
  for (const f of FIELDS) {
    const el = $('#f-' + f.col);
    if (el.dataset.edited) continue;
    const v = extract(text, f.label);
    el.value = f.label === 'Tray weight' ? parseFloat(v) || '' : f.label === 'Footprint' ? v.replace(/ mm$/, '') : f.label === 'Eggs per tray' ? parseInt(v) || '' : v;
  }
}

async function fetchPage(button) {
  const msg = $('#fetchmsg');
  button.disabled = true;
  msg.textContent = 'Reading public page…';
  try {
    const text = await readPage($('#cu').value);
    if (!$('#ct')) return;
    $('#ct').value = text;
    fillFromText();
    msg.textContent = 'Page read. Review the extracted values below.';
  } catch {
    msg.textContent = 'Could not read this URL. Paste the product details or enter values manually.';
  } finally {
    button.disabled = false;
  }
}

async function saveCompetitor(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const error = form.querySelector('.error');
  const button = form.querySelector('.primary');
  const p = {
    brand: $('#cn').value.trim(),
    name: $('#cp').value.trim(),
    url: safeUrl($('#cu').value) || null,
    raw: $('#ct').value.slice(0, 65000),
    fields: {},
    extras: {},
    origin: 'User supplied',
  };
  if (!p.brand || !p.name) return;
  for (const f of FIELDS) {
    const v = $('#f-' + f.col).value.trim();
    p.fields[f.label] = v ? (f.number ? Number(v) : v) : null;
  }
  button.disabled = true;
  error.textContent = '';
  try {
    const file = $('#cimg').files[0];
    if (file) p.image = await uploadProductImage(file);
    const created = await createProduct(p);
    state.products.push(created);
    snapshot();
    const full = state.ids.length >= 5;
    if (!full) state.ids.push(created.id);
    closeModal();
    go(0);
    notice(full ? 'Saved to Products. Switch a column to add it.' : 'Competitor added');
    $('.sheet').scrollLeft = $('.sheet').scrollWidth;
  } catch (err) {
    error.textContent = err?.message?.startsWith('Use a') || err?.message?.startsWith('Images') ? err.message : errorText(err, 'Could not save this competitor.');
    button.disabled = false;
  }
}

export function initProducts() {
  register({
    library: (el) => library(el.value),
    change,
    choose,
    chooseFromInspect: (i) => {
      closeModal();
      choose(i);
    },
    custom,
    findProduct,
    companyProduct: (n) => {
      const c = companyCache?.[n];
      if (c) custom({ brand: c.name, domain: c.domain, query: c.name });
    },
    fillFromText,
    fetchPage,
    markEdited: (el) => (el.dataset.edited = '1'),
  });
}
