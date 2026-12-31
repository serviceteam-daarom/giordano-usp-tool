// "Find competitors with AI": check the product, choose countries, follow the search.
// The search runs on the server. What it finds waits under #/found for a decision.
import { $, esc, act, register, onChange } from '../lib/dom.js';
import { state, byId, canEdit, isAdmin, webReady, aiReady } from '../state.js';
import { notice } from '../ui/modal.js';
import { research, updateProduct, stopSearch, reloadSearches } from '../data/api.js';
import * as C from '../domain/compare.js';
import { readingFor } from '../domain/specs.js';
import { REGIONS, ALL_COUNTRIES, WORLDWIDE } from '../domain/countries.js';
import { view, href, render, run } from './shell.js';
import { back, lines, errorText, problem } from './common.js';
import { searchFields } from './products.js';
import { watchJobs, running } from './jobs.js';

const MAX_PLACES = 60;
const STEPS = ['Check the product', 'Choose countries', 'Search'];
let S = null;

function begin(p) {
  const done = C.searchesOf(p).map((s) => s.country);
  S = { id: p.id, step: 0, base: { description: p.description, applications: p.applications, keywords: p.keywords }, places: done.includes(WORLDWIDE) ? [] : [WORLDWIDE], extra: [], job: null };
}

const steps = (n) => `<div class="steps">${STEPS.map((t, i) => (i === n ? `<b>${i + 1}. ${t}</b>` : `<span>${i + 1}. ${t}</span>`)).join('')}</div>`;

view('search', (id) => {
  const p = byId(id);
  if (!p?.own || !canEdit()) return null;
  if (S?.id !== p.id) begin(p);
  const active = running().find((j) => j.productId === p.id);
  if (active && S.job !== active.id) Object.assign(S, { step: 2, job: active.id });
  return [stepProduct, stepCountries, stepSearch][S.step](p);
});

function stepProduct(p) {
  const missing = [!webReady() && 'web search (Tavily)', !aiReady() && 'an AI provider'].filter(Boolean).join(' and ');
  return `<div class="page">${back(href('product', p.id), p.name)}<div style="height:8px"></div>${steps(0)}<h1>What should AI look for?</h1><p class="muted" style="margin-top:12px;max-width:40em">Correct it where needed. AI uses it to tell real competitors from look-alikes.</p>
${missing ? `<div class="note"><span><b>The search is not set up yet.</b> It needs ${missing}. ${isAdmin() ? '' : 'Ask an admin to add the keys.'}</span>${isAdmin() ? '<a class="txt" href="#/settings/keys">Set it up</a>' : ''}</div>` : ''}
<form id="searchbase"><div class="b3">${searchFields({ ...p, ...S.base }, true)}<label>Product description<small>Used to recognise similar products</small><textarea class="in" name="description" rows="5" maxlength="2000">${esc(S.base.description)}</textarea></label></div>
${isAdmin() ? '<label class="chk" style="margin-top:18px;border:0"><input type="checkbox" name="keep" checked>Also save this with our product</label>' : ''}<div class="row" style="margin-top:20px"><button class="primary" ${missing ? 'disabled' : ''}>Choose countries</button></div></form></div>`;
}

function stepCountries(p) {
  const every = ALL_COUNTRIES.filter((c) => !C.searchesOf(p).some((s) => s.country === c));
  const done = C.searchesOf(p);
  const seen = new Set(done.map((s) => s.country));
  const box = (c, sub) => `<label class="chk"><input type="checkbox" value="${esc(c)}" ${S.places.includes(c) ? 'checked' : ''} ${onChange('searchPlace')}><span>${esc(c)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></label>`;
  const when = (c) => {
    const s = done.find((x) => x.country === c);
    return s ? `Searched ${new Date(s.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}, ${s.found ? `${s.found} found` : 'nobody found'}` : '';
  };
  return `<div class="page" style="max-width:980px">${steps(1)}<h1>Where should we look?</h1><p class="muted" style="margin:12px 0 0;max-width:40em">You do not need to know the market or the language. We search with the words that local buyers use. It runs in the background, so you can close this page.</p>
${every.length > 5 ? '' : '<p class="muted" style="margin-top:14px">You searched almost everywhere. Search a country again below.</p>'}<div class="reg"><div class="ck">${box(WORLDWIDE, when(WORLDWIDE) || 'Websites in English, without a country')}${S.extra.map((c) => box(c, when(c))).join('')}</div></div>
${Object.entries(REGIONS)
    .map(([region, list]) => {
      const open = list.filter((c) => !seen.has(c));
      return open.length ? `<div class="reg"><div class="between reghead"><h3>${region}</h3><button type="button" class="txt small" ${act('searchRegion', region)}>${open.every((c) => S.places.includes(c)) ? 'Choose none' : 'Choose all'}</button></div><div class="claims">${open.map((c) => box(c)).join('')}</div></div>` : '';
    })
    .join('')}
<form id="addplace" class="ask" style="margin-top:26px;max-width:520px"><input class="in" name="c" maxlength="60" aria-label="Another country" placeholder="Another country"><button class="btn">Add</button></form>
${done.length ? `<details style="margin-top:26px"><summary class="txt" style="cursor:pointer">Search a country again</summary><div class="claims">${done.filter((s) => s.country !== WORLDWIDE && !S.extra.includes(s.country)).map((s) => box(s.country, when(s.country))).join('')}</div></details>` : ''}
<div class="foot row"><button class="primary" id="go" ${act('runSearch')}>${goLabel()}</button><button class="txt" ${act('searchStep', 0)}>Back</button></div></div>`;
}
const goLabel = () => (S.places.length ? `Search ${C.count(S.places.length, 'place')}` : 'Choose a country');

/** Progress while it runs, and the result per country afterwards. */
function stepSearch(p) {
  const j = state.jobs.find((x) => x.id === S.job);
  if (!j) return stepCountries(p);
  const busy = j.status === 'running';
  const failed = j.results.filter((r) => r.error);
  const left = j.countries.filter((c) => !j.results.some((r) => r.country === c));
  const added = j.results.reduce((n, r) => n + (r.added ?? 0), 0);
  const waiting = state.suggestions.filter((x) => x.productId === p.id && x.status === 'new').length;
  const word = (r) => r.error ?? (r.found ? `${C.count(r.found, 'company')} found${r.added ? `, ${r.added} new` : ', none of them new'}` : 'Nobody found');
  return `<div class="page step">${steps(2)}<h1>${busy ? `Looking for competitors of the ${esc(p.name)}` : added ? `${C.count(added, 'new company')} found` : 'No new companies found'}</h1>
${busy ? `<div class="load"><i style="width:${Math.max(4, Math.round((j.results.length / j.countries.length) * 100))}%"></i></div><p class="muted" role="status">${j.current ? `Searching ${esc(j.current)}. ` : ''}${j.results.length} of ${C.count(j.countries.length, 'place')} done. This takes about half a minute per place. You can close this page.</p>` : ''}
<div class="row" style="margin-top:20px">${waiting ? `<a class="primary" href="${href('found', p.id)}">Review ${C.count(waiting, 'company')}</a>` : ''}${busy ? `<button class="txt" ${act('stopSearch', j.id)}>Stop the search</button>` : `<button class="${waiting ? 'txt' : 'primary'}" ${act('searchStep', 1)}>Search other countries</button>${failed.length || left.length ? `<button class="txt" ${act('retrySearch')}>Try the ${failed.length + left.length} that failed again</button>` : ''}`}</div>
<div style="margin-top:30px">${j.results.map((r) => `<div class="line" style="padding:11px 0"><div><b style="font-weight:600">${esc(r.country)}</b></div><span class="${r.error ? 'error' : r.added ? '' : 'muted'}">${esc(word(r))}</span></div>`).join('')}${left.map((c) => `<div class="line" style="padding:11px 0"><div><b style="font-weight:600">${esc(c)}</b></div><span class="muted">${busy ? (c === j.current ? 'Searching now' : 'Waiting') : 'Not searched'}</span></div>`).join('')}</div>
${busy ? '' : '<p class="muted small" style="margin-top:16px">Nobody found does not prove there is none.</p>'}</div>`;
}

async function start(places, button) {
  const p = byId(S.id);
  if (!places.length) return notice('Choose at least one country');
  await run(
    button,
    async () => {
      const { job } = await research('search_start', { product_id: p.id, group_id: p.groupId, countries: places, product: { name: p.name, ...S.base }, ...readingFor(C.groupOf(p)) }).catch((err) => {
        throw problem(err.message);
      });
      Object.assign(S, { step: 2, job: job.id });
      await reloadSearches();
      render();
      watchJobs();
    },
    errorText,
  );
}

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function initSearch() {
  register({
    searchStep: (n) => {
      S.step = n;
      if (n === 1) S.places = [];
      render();
    },
    searchPlace: (el) => {
      if (el.checked && S.places.length >= MAX_PLACES) {
        el.checked = false;
        return notice(`Choose up to ${MAX_PLACES} places at a time`);
      }
      S.places = el.checked ? [...S.places, el.value] : S.places.filter((c) => c !== el.value);
      $('#go').textContent = goLabel();
    },
    searchRegion: (region) => {
      const open = REGIONS[region].filter((c) => !C.searchesOf(byId(S.id)).some((s) => s.country === c));
      const all = open.every((c) => S.places.includes(c));
      S.places = all ? S.places.filter((c) => !open.includes(c)) : [...new Set([...S.places, ...open])].slice(0, MAX_PLACES);
      render(true);
    },
    runSearch: (button) => start(S.places, button),
    retrySearch: (button) => {
      const j = state.jobs.find((x) => x.id === S.job);
      return start(j.countries.filter((c) => !j.results.some((r) => r.country === c && !r.error)), button);
    },
    stopSearch: (id, button) =>
      run(button, async () => {
        await stopSearch(id);
        render(true);
      }, errorText),
  });
  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (form.id === 'searchbase') {
      e.preventDefault();
      const base = { description: form.elements.description.value.trim(), applications: lines(form.elements.applications.value, 120), keywords: lines(form.elements.keywords.value, 80) };
      if (!base.keywords.length) return notice('Fill in at least one search word');
      await run(form.querySelector('.primary'), async () => {
        if (form.elements.keep?.checked && JSON.stringify(base) !== JSON.stringify(S.base)) await updateProduct(S.id, { ...base, description: base.description || null });
        S.base = base;
        S.step = 1;
        render();
      }, errorText);
    }
    if (form.id === 'addplace') {
      e.preventDefault();
      const typed = form.elements.c.value.trim().slice(0, 60);
      const c = ALL_COUNTRIES.find((x) => same(x, typed)) ?? typed;
      if (!c) return;
      if (S.places.length >= MAX_PLACES) return notice(`Choose up to ${MAX_PLACES} places at a time`);
      if (!ALL_COUNTRIES.includes(c) && !S.extra.includes(c)) S.extra.push(c);
      if (!S.places.includes(c)) S.places.push(c);
      render(true);
    }
  });
}
