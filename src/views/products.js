import { $, esc, act, onInput, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { safeUrl } from '../lib/format.js';
import { state, byId, canEdit } from '../state.js';
import { openBox, closeModal, notice } from '../ui/modal.js';
import { FIELDS, extract, get, searchText } from '../domain/attributes.js';
import { createProduct, readPage, uploadProductImage } from '../data/api.js';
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
    }<div id="choices"></div>`,
  );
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

function custom() {
  if (!requireEdit()) return;
  const inputs = FIELDS.map((f) => {
    const unit = f.label === 'Tray weight' ? ' (g)' : f.label === 'Footprint' ? ' (mm)' : '';
    const type = f.number ? `type="number" min="${f.integer ? 1 : 0.01}" step="${f.integer ? 1 : 'any'}"` : '';
    return `<label>${f.label}${unit}<input maxlength="110" id="f-${f.col}" data-label="${esc(f.label)}" ${type} ${onInput('markEdited')}></label>`;
  }).join('');
  openBox(
    'Add competitor',
    `<form id="newcomp"><div class="fields"><label>Brand<input required maxlength="45" id="cn" placeholder="Brand name"></label><label>Product<input required maxlength="60" id="cp" placeholder="Model name"></label></div><label>Public product URL · optional</label><input type="url" pattern="https://.+" id="cu" placeholder="https://…"><button type="button" class="btn" ${act('fetchPage')}>Read product page</button><p class="reading" id="fetchmsg">If the site blocks access, paste its specifications below.</p><label>Product specifications</label><textarea id="ct" maxlength="65000" placeholder="Paste product details or enter one attribute per line" ${onInput('fillFromText')}></textarea><label>Product photo · optional<input type="file" id="cimg" accept="image/jpeg,image/png,image/webp"></label><div class="fields">${inputs}</div><p class="error" role="alert"></p><button class="primary">Save competitor</button></form>`,
  );
  $('#newcomp').onsubmit = saveCompetitor;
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
    fillFromText,
    fetchPage,
    markEdited: (el) => (el.dataset.edited = '1'),
  });
}
