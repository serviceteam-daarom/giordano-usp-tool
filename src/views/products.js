import { $, esc, act, onInput, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { state, byId, canEdit } from '../state.js';
import { openBox, closeModal, notice } from '../ui/modal.js';
import { get, searchText } from '../domain/attributes.js';
import { render, snapshot, go } from './workspace.js';
import { pic, mark, source, requireEdit } from './common.js';
import { openWizard } from './wizard.js';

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
        ? `<p class="muted">Suggested from your library by capacity and intended use. Select up to four alternatives.</p><button class="dark" ${act('openWizard')}>${icon('search')} Find competitors on the web</button>`
        : ''
    }${i < 0 ? '<div class="mono" style="margin:18px 0 6px">In your library</div>' : ''}<div id="choices"></div>`,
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

export function initProducts() {
  register({
    library: (el) => library(el.value),
    change,
    choose,
    chooseFromInspect: (i) => {
      closeModal();
      choose(i);
    },
    custom: () => openWizard({ source: 'web' }),
  });
}
