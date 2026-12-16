import { $, esc, act, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { state, byId, ownProducts } from '../state.js';
import { openBox, closeModal, panel, notice } from '../ui/modal.js';
import { createComparison, deleteComparison } from '../data/api.js';
import { load, go, persist } from './workspace.js';
import { pic, requireEdit, errorText } from './common.js';

export function renderProjects(v) {
  v.innerHTML =
    state.comparisons
      .map(
        (o, i) =>
          `<div class="line"><button ${act('openComparison', i)}>${pic(byId(o.list[0]), 'thumb')}</button><div><h3><button ${act('openComparison', i)}>${esc(
            o.name,
          )}</button></h3><small>${o.list.length} products · ${o.rows?.length || 0} added attributes</small></div><button class="end btn" ${act('openComparison', i)}>Open ${icon(
            'right',
          )}</button></div>`,
      )
      .join('') || '<p class="empty">No comparisons yet.</p>';
}

function manage() {
  panel('Comparison', [
    ['pencil', 'Rename', 'editComparison', 0],
    ['copy', 'Duplicate', 'editComparison', 2],
    ['undo', 'Undo last edit', 'restore'],
    ['trash', 'Delete comparison', 'removeDoc'],
  ]);
}

/** 0 = rename, 1 = create, 2 = duplicate */
function editComparison(i) {
  if (!requireEdit()) return;
  const d = state.d;
  openBox(
    ['Rename', 'Create comparison', 'Duplicate'][i],
    `<form><input required maxlength="48" placeholder="Comparison name" value="${i === 1 || !d ? '' : esc(d.name + (i ? ' copy' : ''))}"><p class="error" role="alert"></p><button class="primary">${
      i ? 'Create' : 'Save'
    }</button></form>`,
  );
  const form = $('#modal form');
  form.querySelector('input').select();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = form.querySelector('input').value.trim();
    if (!name) return;
    if (!i) {
      d.name = name;
      persist();
      closeModal();
      go(0);
      return;
    }
    form.querySelector('.primary').disabled = true;
    try {
      const own = ownProducts()[0];
      const rival = state.products.find((p) => p.slug === 'kuhl-stk-30') ?? state.products.find((p) => !p.own);
      const template =
        i === 1
          ? { name, list: [own?.id, rival?.id].filter(Boolean), pins: [], rows: [], hide: [], over: {} }
          : { ...structuredClone(d), name };
      template.position = state.comparisons.length;
      const created = await createComparison(template);
      state.comparisons.push(created);
      load(state.comparisons.length - 1);
      closeModal();
      go(0);
      if (i === 1) document.querySelector('[data-action="choose"]')?.click();
    } catch (err) {
      form.querySelector('.error').textContent = errorText(err, 'Could not create the comparison.');
      form.querySelector('.primary').disabled = false;
    }
  };
}

function removeDoc() {
  if (!requireEdit()) return;
  if (state.comparisons.length < 2) return notice('Keep at least one comparison.');
  openBox(
    'Delete comparison?',
    `<p>${esc(state.d.name)} and its notes will be deleted for the whole team.</p><button class="primary" ${act('confirmRemoveDoc')}>Delete</button>`,
  );
}

async function confirmRemoveDoc(button) {
  button.disabled = true;
  try {
    await deleteComparison(state.d.id);
    state.comparisons.splice(state.current, 1);
    load(0);
    closeModal();
    go(4);
  } catch (err) {
    notice(errorText(err));
    button.disabled = false;
  }
}

export function initProjects() {
  register({
    manage,
    editComparison,
    removeDoc,
    confirmRemoveDoc,
    openComparison: (i) => {
      load(i);
      go(0);
    },
  });
}
