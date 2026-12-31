// Frame around every screen: menu, address (#/product/1/usps) and rendering.
import { $, esc, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { assetUrl } from '../lib/format.js';
import { state } from '../state.js';
import { modal, notice } from '../ui/modal.js';
import { setTheme } from '../ui/theme.js';
import { reloadWorkspace } from '../data/api.js';
import { readingStatus } from './reading.js';
import { jobLine } from './jobs.js';

// Every view registers itself: name -> (params) => html, or { html, after }.
const views = new Map();
export const view = (name, fn) => views.set(name, fn);

const MENU = [
  ['', 'Our products', 'box', ['', 'products', 'product', 'search', 'found', 'groups', 'group', 'need', 'add', 'versions', 'gaps', 'website', 'history']],
  ['competitors', 'Competitors', 'globe', ['competitors', 'competitor', 'company', 'brand']],
  ['comparisons', 'Comparisons', 'list', ['comparisons', 'comparison', 'compare', 'share']],
  ['questions', 'Questions', 'chat', ['questions']],
];

export const href = (...parts) => '#/' + parts.map((p) => encodeURIComponent(p)).join('/');
export const route = () => (location.hash.startsWith('#/') ? location.hash.slice(2) : '').split('/').map(decodeURIComponent);

export function nav(...parts) {
  const to = href(...parts);
  if (location.hash === to) render();
  else location.hash = to;
}
/** Changes the address without a new step in the browser history. */
export function swap(...parts) {
  history.replaceState(null, '', href(...parts));
  render(true);
}

export function render(keepScroll = false) {
  if (!state.logged) return;
  current = location.hash;
  setTheme('studio');
  const [name, ...params] = route();
  const make = views.get(name) ?? views.get('');
  let out;
  try {
    out = make(...params);
  } catch (err) {
    console.error(err);
    out = null;
  }
  out ??= `<div class="page"><h1>Not found</h1><p class="muted" style="margin:12px 0 20px">This page does not exist anymore. Someone may have deleted it.</p><a class="btn" href="#/">Our products</a></div>`;
  const { html, after } = typeof out === 'string' ? { html: out } : out;
  const initials = (state.profile.full_name || state.profile.email).slice(0, 2).toUpperCase();
  const y = window.scrollY;
  state.dirty = false;
  $('#root').innerHTML = `<header class="top"><div class="page"><a class="logo" href="#/"><img src="${esc(assetUrl('img/brands/giordano.png'))}" alt="Giordano"><span>Tray Studio</span></a><nav class="nav" aria-label="Main">${MENU.map(
    ([to, label, ic, own]) => `<a href="#/${to}" class="${own.includes(name) ? 'on' : ''}" ${own.includes(name) ? 'aria-current="page"' : ''}>${icon(ic)}${label}</a>`,
  ).join('')}</nav><a class="me" href="#/settings" aria-label="Settings" title="Settings">${esc(initials)}</a></div></header><div id="reading">${readingStatus()}</div><div id="jobs">${jobLine()}</div><main>${html}</main>`;
  document.title = ($('main h1')?.textContent || 'Tray Studio') + ' • Tray Studio';
  window.scrollTo(0, keepScroll ? y : 0);
  document.querySelectorAll('.tabs').forEach((t) => {
    const on = t.querySelector('.on');
    if (on) t.scrollLeft = on.offsetLeft - t.offsetLeft - 40;
  });
  after?.($('main'));
}

/** Runs a change, shows the result and never leaves a button stuck. */
export async function run(button, task, errorText) {
  if (button) button.disabled = true;
  try {
    return await task();
  } catch (err) {
    notice(errorText(err));
  } finally {
    if (button?.isConnected) button.disabled = false;
  }
}

// Coming back to this tab shows what colleagues or an AI changed in the meantime.
let refreshing = false;
async function refresh() {
  const busy = () =>
    !state.logged || state.dirty || modal().open || $('#talk')?.open || ['search', 'add', 'group', 'settings', 'versions', 'website', 'brand'].includes(route()[0]) || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '');
  if (refreshing || document.hidden || busy()) return;
  refreshing = true;
  try {
    const at = location.hash;
    if (await reloadWorkspace(() => !busy() && location.hash === at)) render(true);
  } catch {
    // Offline or signed out: keep what is on screen.
  } finally {
    refreshing = false;
  }
}

let current = location.hash;
export function initShell() {
  // A logo that does not load becomes the name of the brand.
  document.addEventListener('error', (e) => {
    const box = e.target.closest?.('.blogo');
    if (box) box.outerHTML = `<span class="bname">${esc(e.target.alt)}</span>`;
  }, true);
  register({
    nav: (...parts) => nav(...parts.slice(0, -2)),
    print: () => window.print(),
  });
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('hashchange', () => {
    if (state.dirty && location.hash !== current && !window.confirm('Leave this page? What you typed is not saved yet.')) {
      history.replaceState(null, '', current || '#/');
      return;
    }
    if (modal().open) modal().close();
    render();
  });
  // Fields inside [data-form] are only saved with a button.
  document.addEventListener('input', (e) => {
    if (e.target.closest('[data-form]')) state.dirty = true;
  });
  window.addEventListener('beforeunload', (e) => {
    if (state.dirty) e.preventDefault();
  });
}
