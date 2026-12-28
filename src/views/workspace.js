import { $, esc, act, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { state, canEdit, isAdmin } from '../state.js';
import { modal, notice } from '../ui/modal.js';
import { queueSave, markSaved, reloadWorkspace } from '../data/api.js';
import { brandMark } from './common.js';
import { renderCompare } from './compare.js';
import { renderLibrary } from './products.js';
import { renderInbox } from './questions.js';
import { renderBrief } from './brief.js';
import { renderProjects } from './projects.js';
import { renderSettings, onLeaveSettings } from './settings.js';

const PAGES = ['Compare', 'Products', 'Questions', 'Sales brief', 'Projects', 'Settings'];
const PAGE_ICONS = ['compare', 'box', 'chat', 'note', 'sheet', 'gear'];

/** Opens comparison i. */
export function load(i, reset = true) {
  window.scrollTo(0, 0);
  state.current = Math.max(0, Math.min(i, state.comparisons.length - 1));
  const d = (state.d = state.comparisons[state.current]);
  if (!d) return;
  d.rows ??= [];
  d.over ??= {};
  d.hide ??= [];
  // Drop products that were deleted from the library.
  d.list = d.list.filter((id) => state.products.some((p) => p.id === id));
  state.ids = d.list;
  state.pins = d.pins || [];
  state.diff = !!d.diff;
  state.imperial = !!d.us;
  if (reset) {
    state.undo = [];
    markSaved(d);
  }
  state.query = '';
  state.tab = 0;
  state.page = 0;
}

/** Copies view state into the comparison and saves it (editors only). */
export function persist() {
  const d = state.d;
  if (!d) return;
  d.list = state.ids;
  d.pins = state.pins;
  d.diff = state.diff;
  d.us = state.imperial;
  queueSave(d);
}

export function snapshot() {
  persist();
  state.undo.push(JSON.stringify(state.d));
  if (state.undo.length > 24) state.undo.shift();
}

export function restore() {
  if (!state.undo.length) return;
  state.comparisons[state.current] = JSON.parse(state.undo.pop());
  load(state.current, false);
  persist();
  render();
}

export function go(n) {
  if (state.page === 5 && n !== 5) onLeaveSettings();
  if (modal().open) modal().close();
  state.page = n;
  state.query = '';
  window.scrollTo(0, 0);
  render();
}

function titleActions(page) {
  const edit = canEdit();
  const list = [
    edit
      ? `<button class="btn" ${act('choose', -1)}>${icon('plus')} Competitor</button><button class="btn" ${act('attribute')}>${icon('plus')} Attribute</button><button class="primary" ${act('openWizard')}>${icon('search')} Find competitors</button>`
      : '',
    edit ? `<button class="primary" ${act('openWizard', 'web')}>${icon('plus')} Product from a website</button>` : '',
    edit ? `<button class="primary" ${act('addQuestion')}>${icon('plus')} Add question</button>` : '',
    `<button class="dark" ${act('copyText', 2)}>${icon('copy')} Copy all</button>`,
    edit ? `<button class="btn" ${act('editComparison', 1)}>${icon('plus')} Empty comparison</button><button class="primary" ${act('openWizard')}>${icon('search')} New comparison with competitors</button>` : '',
    '',
  ];
  return list[page];
}

export function render() {
  if (!state.logged) return;
  const root = $('#root');
  if (!state.d && state.page !== 5) {
    root.innerHTML = `<div class="workspace"><div class="identity between">${brandMark()}<button class="btn" ${act('go', 5)}>${icon('gear')} Settings</button></div><div class="single"><div class="title"><h1>No comparisons yet</h1></div>${
      canEdit() ? `<button class="primary" ${act('editComparison', 1)}>${icon('plus')} New comparison</button>` : '<p class="muted">Ask an editor to create the first comparison.</p>'
    }</div></div>`;
    return;
  }
  persist();
  const page = state.page;
  const d = state.d;
  const title = [d?.name, 'Product library', 'Visitor questions', 'Sales brief', 'My comparisons', 'Settings'][page];
  const initials = (state.profile.full_name || state.profile.email).slice(0, 2).toUpperCase();
  const open = state.questions.filter((o) => !o.done).length;

  root.innerHTML = `<div class="workspace"><div class="identity between"><div class="flex"><button aria-label="Open navigation" class="circle mobileMenu" ${act('toggleNav')}>${icon('menu')}</button>${brandMark()}</div><div class="actions"><span class="account muted">${canEdit() ? 'Saved to workspace' : 'View only'}</span><button class="circle" aria-label="Quick actions" title="Quick actions" ${act('quick')}>${icon('search')}</button>${
    page === 5 ? '' : `<button class="circle" aria-label="Export" title="Export" ${act('exportMenu')}>${icon('export')}</button>`
  }<button class="profile" aria-label="Profile" ${act('account')}>${esc(initials)}</button></div></div><div class="${page ? 'single' : ''}"><div class="title between"><div><div class="mono">${
    page === 5 ? 'Preferences' : page ? esc(d.name) : 'Egg handling　 /　Comparison ' + String(state.current + 1).padStart(2, '0')
  }</div><div class="flex"><h1>${esc(title)}</h1>${
    page || !canEdit() ? '' : `<button class="circle" aria-label="Edit comparison" title="Edit comparison" ${act('manage')}>${icon('pencil')}</button>`
  }</div></div><div class="actions">${titleActions(page)}</div></div><div id="view"></div></div></div>
<nav aria-label="Workspace" class="dock">${
    canEdit() ? `<button class="plus" aria-label="Create" title="Create" ${act('createMenu')}>${icon('plus')}</button>` : ''
  }${[4, 0, 1, 2, 3, 5]
    .map(
      (i) =>
        `<div class="navitem"><button aria-label="${PAGES[i]}" title="${PAGES[i]}" class="${page === i ? 'on' : ''}" ${act('go', i)}>${icon(PAGE_ICONS[i])}${
          i === 2 ? '<sup>' + open + '</sup>' : ''
        }</button><span ${act('go', i)}>${PAGES[i]}</span></div>`,
    )
    .join('')}</nav>`;

  const v = $('#view');
  if (page === 0) renderCompare(v);
  if (page === 1) renderLibrary(v);
  if (page === 2) renderInbox(v);
  if (page === 3) renderBrief(v);
  if (page === 4) renderProjects(v);
  if (page === 5) renderSettings(v);
}

// Coming back to this tab shows what colleagues or an AI changed in the meantime.
let refreshing = false;
async function refresh() {
  const busy = () => !state.logged || modal().open || state.page === 5 || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '');
  if (refreshing || document.hidden || busy()) return;
  refreshing = true;
  try {
    const { page, tab, query } = state;
    const openId = state.d?.id;
    const scroll = window.scrollY;
    if (!(await reloadWorkspace(() => !busy() && state.page === page && state.d?.id === openId))) return;
    const i = state.comparisons.findIndex((d) => d.id === openId);
    load(Math.max(0, i));
    Object.assign(state, { page, tab: i < 0 ? 0 : tab, query: i < 0 ? '' : query });
    render();
    window.scrollTo(0, scroll);
  } catch {
    // Offline or signed out: keep what is on screen.
  } finally {
    refreshing = false;
  }
}

function toggleNav() {
  document.body.classList.toggle('navopen');
  $('.mobileMenu')?.setAttribute('aria-expanded', document.body.classList.contains('navopen'));
}

export function initWorkspace() {
  register({ go, toggleNav, restore });
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
  document.addEventListener(
    'click',
    (e) => {
      if (document.body.classList.contains('navopen') && !e.target.closest('.mobileMenu')) {
        if (!e.target.closest('.dock')) {
          e.preventDefault();
          e.stopPropagation();
        }
        toggleNav();
      }
    },
    true,
  );
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('navopen')) toggleNav();
    if (!state.logged || modal().open) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      document.querySelector('[data-action="quick"]')?.click();
    }
  });
}

export const adminOnly = () => isAdmin();
export { notice };
