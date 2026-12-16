import { $, esc, act, onInput, onChange, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { fmt } from '../lib/format.js';
import { state, byId, products, canEdit } from '../state.js';
import { openBox, closeModal } from '../ui/modal.js';
import { keys, get, display, isReviewed, allRows, uspFields } from '../domain/attributes.js';
import { render, persist, snapshot, go, restore } from './workspace.js';
import { pic, mark, source } from './common.js';

export function renderCompare(v) {
  const { ids, tab, diff, query, imperial, dense } = state;
  const tabs = ['All rows', 'USPs', 'Sources']
    .map((t, i) => `<button class="${tab === i ? 'on' : ''}" ${act('setTab', i)}>${t}</button>`)
    .join('');
  v.innerHTML = `<div class="controls">${tabs}<label class="end"><input type="checkbox" ${diff ? 'checked' : ''} ${onChange('toggleDiff')}>Differences</label><button class="mobile" aria-label="Find row" title="Find row" ${act('toggleFind')}>${icon('search')}</button><div class="find flex">${icon('search')}<input type="search" value="${esc(query)}" placeholder="Find a row" aria-label="Find a row" ${onInput('findRow')}></div><button class="wide" ${act('toggleUnits')}>${icon('swap')}${imperial ? 'US' : 'Metric'}</button><button class="wide miniCircle" aria-label="View options" title="View options" ${act('options')}>${icon('sliders')}</button></div><div class="sheet ${dense ? 'dense' : ''}"><table style="--w:${205 + ids.length * 198}px;--mw:${25 + 34.5 * ids.length}vw"><thead><tr><th><div class="stack">${icon('stack')}</div><h3>Egg trays</h3><small>${ids.length} products</small><button class="briefjump" ${act('go', 3)}>Sales brief ${icon('right')}</button></th>${ids
    .map((n) => {
      const p = byId(n);
      return `<th><button class="photo" aria-label="Inspect ${esc(p.name)}" ${act('inspect', n)}>${pic(p)}${icon('expand')}</button></th>`;
    })
    .join('')}</tr><tr><th><button class="mono" ${act('options')}><span class='deskonly'>Attributes</span><span class='mobile'>Rows</span> ${icon('sliders')}</button></th>${ids
    .map((n, j) => {
      const p = byId(n);
      return `<th>${mark(p)}<button class="prod" ${act('choose', j)}>${esc(p.name)}${icon('down')}</button></th>`;
    })
    .join('')}</tr></thead><tbody id="rows"></tbody>${
    canEdit() ? `<tfoot><tr><td colspan="${ids.length + 1}"><button class="attribute" ${act('attribute')}>${icon('plus')} Add attribute</button></td></tr></tfoot>` : ''
  }</table></div><div class="hint between"><small>Tap a row name to pin it. Select a value to review its source.</small><button ${act('calculate')}>${icon('calc')} Calculator</button></div>`;
  matrix();
}

export function matrix() {
  persist();
  const { ids, tab, diff, query, pins, d } = state;
  const list = keys();
  const rows = list.filter(
    (k) =>
      (tab !== 1 || [...uspFields, ...d.rows].includes(k)) &&
      (!diff || new Set(ids.map((n) => get(n, k))).size > 1) &&
      [k, ...ids.map((n) => get(n, k))].join(' ').toLowerCase().includes(query.toLowerCase()),
  );
  const body = $('#rows');
  if (!body) return;
  if (tab === 2) {
    body.innerHTML =
      '<tr><th>Product pages</th>' +
      products().map((p) => '<td>' + source(p) + '</td>').join('') +
      '</tr><tr><th>Data origin</th>' +
      products().map((p) => '<td>' + esc(p.origin || 'User supplied') + '</td>').join('') +
      '</tr>';
    return;
  }
  body.innerHTML =
    rows
      .map((k) => {
        const i = list.indexOf(k);
        const cells = ids
          .map((n, j) => {
            const v = display(n, k);
            const delta = parseFloat(get(n, k)) - parseFloat(get(ids[0], k));
            let tag = '';
            if (j && k === 'Tray weight' && Number.isFinite(delta))
              tag = `<span class="tag ${delta < 0 ? '' : 'dim'}">${delta > 0 ? '+' : ''}${fmt(delta / (state.imperial ? 28.3495 : 1))}${state.imperial ? ' oz' : ' g'}</span>`;
            return `<td><button class="val" ${act('cell', n, i)}>${v ? esc(v) : '<small>Not found</small>'}</button>${tag}${
              isReviewed(n, k) ? '<span class="cellnote">Reviewed</span>' : ''
            }</td>`;
          })
          .join('');
        return `<tr><th><button class="pin ${pins.includes(k) ? 'on' : ''}" ${act('pin', i)}>${esc(k)}${icon('pin')}</button></th>${cells}</tr>`;
      })
      .join('') ||
    `<tr><td colspan="${ids.length + 1}">No matching attributes. <button ${act('clearFilters')}>Clear filters</button></td></tr>`;
}

function pin(i) {
  const k = keys()[i];
  state.pins = state.pins.includes(k) ? state.pins.filter((x) => x !== k) : [...state.pins, k];
  matrix();
  $('.sheet').scrollTop = 0;
}

function cell(n, i) {
  const k = keys()[i];
  const p = byId(n);
  const manual = isReviewed(n, k);
  const note = manual
    ? 'Reviewed in this comparison.'
    : !p.slug
      ? 'User supplied product.'
      : p.notes?.[k] || 'Saved product data. Missing information does not mean a feature is absent.';
  openBox(
    esc(k),
    `<p><b>${esc(p.brand + ' · ' + p.name)}</b></p><p class="bigtext">${esc(get(n, k) || 'No verified value found.')}</p><p class="muted">${esc(note)}</p>${source(p)}${
      canEdit() ? `<p><button class="btn" ${act('attribute', k)}>Review row ${icon('right')}</button></p>` : ''
    }`,
  );
}

function options() {
  const d = state.d;
  openBox(
    'View options',
    `<div class="flex wrap"><button class="btn" ${act('toggleDense')}>${state.dense ? 'Regular' : 'Compact'} rows</button><button class="btn" ${act('toggleUnits', true)}>Use ${
      state.imperial ? 'metric' : 'US'
    } units</button>${canEdit() ? `<button class="btn" ${act('undoEdit')} ${state.undo.length ? '' : 'disabled'}>Undo edit</button>` : ''}</div><p>Choose visible attributes</p>${allRows()
      .map((k, i) => `<button class="option" ${act('hideField', i)}>${icon(d.hide.includes(k) ? 'plus' : 'check')}${esc(k)}</button>`)
      .join('')}`,
  );
}

function hideField(i) {
  const d = state.d;
  const k = allRows()[i];
  snapshot();
  d.hide = d.hide.includes(k) ? d.hide.filter((x) => x !== k) : [...d.hide, k];
  render();
  options();
}

function inspect(n) {
  const p = byId(n);
  openBox(
    esc(p.name),
    mark(p) +
      pic(p, 'big') +
      `<p>${esc(p.fields['Key benefit'] ?? '')}</p><p>${source(p)}</p>${
        canEdit() ? `<button class="btn" ${act('chooseFromInspect', state.ids.indexOf(n))}>${icon('swap')} Switch product</button>` : ''
      }`,
  );
}

export function initCompare() {
  register({
    setTab: (i) => {
      state.tab = i;
      render();
    },
    toggleDiff: (el) => {
      state.diff = el.checked;
      matrix();
    },
    toggleFind: () => {
      $('.find').classList.toggle('open');
      $('.find input').focus();
    },
    findRow: (el) => {
      state.query = el.value;
      matrix();
    },
    toggleUnits: (fromDialog) => {
      state.imperial = !state.imperial;
      if (fromDialog === true) {
        closeModal();
        render();
      } else matrix();
    },
    toggleDense: () => {
      state.dense = !state.dense;
      closeModal();
      render();
    },
    undoEdit: () => {
      closeModal();
      restore();
    },
    clearFilters: () => {
      state.query = '';
      state.diff = false;
      state.tab = 0;
      render();
    },
    options,
    hideField,
    pin,
    cell,
    inspect,
    calculate,
    goBrief: () => go(3),
  });
}

function calculate() {
  const d = state.d;
  openBox(
    'Tray calculator',
    `<label>Number of eggs</label><input type="number" value="${d.qty || 3600}" min="1" max="10000000" ${onInput('calcQty')}><div id="total"></div><p class="muted">Weights exclude eggs and packaging. Check species and size separately.</p>`,
  );
  register({
    calcQty: (el) => {
      const x = Number(el.value);
      if (!Number.isInteger(x) || x <= 0 || x > 10000000) {
        $('#total').textContent = 'Enter 1 to 10,000,000 eggs.';
        return;
      }
      d.qty = x;
      persist();
      $('#total').innerHTML = products()
        .map((p) => {
          const per = p.fields['Eggs per tray'];
          const w = p.fields['Tray weight'];
          const n = per ? Math.ceil(x / per) : 0;
          return `<div class="box"><b>${esc(p.name)}</b><p>${
            n ? fmt(n) + ' trays · ' + (typeof w === 'number' ? fmt((n * w) / 1000) + ' kg empty' : 'Weight unknown') : 'Capacity unknown'
          }</p></div>`;
        })
        .join('');
    },
  });
  const input = document.querySelector('#modal input');
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
