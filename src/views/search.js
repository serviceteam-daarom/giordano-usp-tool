// "Find competitors with AI": check the product, choose countries, review what was found.
import { $, esc, act, register, onChange } from '../lib/dom.js';
import { state, byId, canEdit, isAdmin, webReady, aiReady, ownProducts } from '../state.js';
import { notice } from '../ui/modal.js';
import { research, createProduct, updateProduct, logSearch } from '../data/api.js';
import * as C from '../domain/compare.js';
import { REGIONS, ALL_COUNTRIES, WORLDWIDE } from '../domain/countries.js';
import { view, href, render, nav, run } from './shell.js';
import { claimText, back, lines, sourceLink, errorText } from './common.js';
import { searchFields } from './products.js';
import { readingFor, pageSpecs, readPages } from './reading.js';

const MAX_PLACES = 10;
const STEPS = ['Check the product', 'Choose countries', 'Review results'];
let S = null;

function begin(p) {
  const done = C.searchesOf(p).map((s) => s.country);
  S = {
    id: p.id, step: 0, base: { description: p.description, applications: p.applications, keywords: p.keywords },
    places: done.includes(WORLDWIDE) ? [] : [WORLDWIDE], extra: [], found: [], picked: new Set(), searched: [], failed: [], also: new Set(C.siblings(p).map((x) => x.id)), busy: false,
  };
}

const steps = (n) => `<div class="steps">${STEPS.map((t, i) => (i === n ? `<b>${i + 1}. ${t}</b>` : `<span>${i + 1}. ${t}</span>`)).join('')}</div>`;

view('search', (id) => {
  const p = byId(id);
  if (!p?.own || !canEdit()) return null;
  if (S?.id !== p.id) begin(p);
  return [stepProduct, stepCountries, stepBusy, stepReview][S.step](p);
});

function stepProduct(p) {
  const missing = [!webReady() && 'web search (Tavily)', !aiReady() && 'an AI provider'].filter(Boolean).join(' and ');
  return `<div class="page">${back(href('product', p.id), p.name)}<div style="height:8px"></div>${steps(0)}<h1>What should AI look for?</h1><p class="muted" style="margin-top:12px;max-width:40em">Correct it where needed. AI uses it to tell real competitors from look-alikes.</p>
${missing ? `<div class="note"><span><b>The search is not set up yet.</b> It needs ${missing}. ${isAdmin() ? '' : 'Ask an admin to add the keys.'}</span>${isAdmin() ? '<a class="txt" href="#/settings/keys">Set it up</a>' : ''}</div>` : ''}
<form id="searchbase"><div class="b3">${searchFields({ ...p, ...S.base }, true)}<label>Product description<small>Used to recognise similar products</small><textarea class="in" name="description" rows="5" maxlength="2000">${esc(S.base.description)}</textarea></label></div>
${isAdmin() ? '<label class="chk" style="margin-top:18px;border:0"><input type="checkbox" name="keep" checked>Also save this with our product</label>' : ''}<div class="row" style="margin-top:20px"><button class="primary" ${missing ? 'disabled' : ''}>Choose countries</button></div></form></div>`;
}

function stepCountries(p) {
  const done = C.searchesOf(p);
  const seen = new Set(done.map((s) => s.country));
  const box = (c, sub) => `<label class="chk"><input type="checkbox" value="${esc(c)}" ${S.places.includes(c) ? 'checked' : ''} ${onChange('searchPlace')}><span>${esc(c)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></label>`;
  const when = (c) => {
    const s = done.find((x) => x.country === c);
    return s ? `Searched ${new Date(s.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}, ${s.found ? `${s.found} found` : 'nobody found'}` : '';
  };
  return `<div class="page" style="max-width:980px">${steps(1)}<h1>Where should we look?</h1><p class="muted" style="margin:12px 0 0;max-width:40em">You do not need to know the market or the language. We search with the words that local buyers use. Choose up to ${MAX_PLACES} places at a time.</p>
<div class="reg"><div class="ck">${box(WORLDWIDE, when(WORLDWIDE) || 'Websites in English, without a country')}${S.extra.map((c) => box(c, when(c))).join('')}</div></div>
${Object.entries(REGIONS)
    .map(([region, list]) => {
      const open = list.filter((c) => !seen.has(c));
      return open.length ? `<div class="reg"><h3>${region}</h3><div class="claims">${open.map((c) => box(c)).join('')}</div></div>` : '';
    })
    .join('')}
<form id="addplace" class="ask" style="margin-top:26px;max-width:520px"><input class="in" name="c" maxlength="60" aria-label="Another country" placeholder="Another country"><button class="btn">Add</button></form>
${done.length ? `<details style="margin-top:26px"><summary class="txt" style="cursor:pointer">Search a country again</summary><div class="claims">${done.filter((s) => s.country !== WORLDWIDE && !S.extra.includes(s.country)).map((s) => box(s.country, when(s.country))).join('')}</div></details>` : ''}
<div class="foot row"><button class="primary" id="go" ${act('runSearch')}>${goLabel()}</button><button class="txt" ${act('searchStep', 0)}>Back</button></div></div>`;
}
const goLabel = () => (S.places.length ? `Search ${C.count(S.places.length, 'place')}` : 'Choose a country');

const stepBusy = (p) => `<div class="page step"><h1>Looking for competitors of the ${esc(p.name)}</h1><div class="load"><i id="bar" style="width:${progress()}%"></i></div><p id="now" class="muted" role="status">${esc(nowText())}</p><p class="muted small" style="margin-top:18px">This takes about half a minute per place. Keep this page open.</p><button class="txt" ${act('stopSearch')}>Stop and show what we have</button></div>`;
const progress = () => Math.max(4, Math.round(((S.searched.length + S.failed.length) / S.places.length) * 100));
const nowText = () => `Searching ${S.now?.join(' and ') || 'the web'}. ${S.found.length ? `${C.count(S.found.length, 'company')} found so far.` : ''}`;

function stepReview(p) {
  const lands = [...new Set(S.found.map((f) => f.country))].sort((a, b) => (a || '\uffff').localeCompare(b || '\uffff'));
  const nobody = S.searched.filter((s) => !s.count).map((s) => s.country);
  const out = S.searched.flatMap((s) => s.leftOut.map((x) => ({ ...x, country: s.country })));
  const total = C.groupOf(p).attributes.length;
  const others = ownProducts().filter((x) => x.id !== p.id && x.groupId === p.groupId);
  const n = S.picked.size;
  return `<div class="page">${steps(2)}<h1>${S.found.length ? `${C.count(S.found.length, 'new competitor')} found` : 'No new competitors found'}</h1><p class="muted" style="margin-top:12px;max-width:42em">${S.found.length ? 'Check the list and remove what does not belong. After you add them, we read their pages for more details.' : 'Try other countries or change the search words.'}${S.knownHits ? ` ${C.count(S.knownHits, 'company')} we already know also turned up.` : ''}</p>
${S.failed.length ? `<div class="note"><span><b>Not searched:</b> ${esc(S.failed.map((f) => f.country).join(', '))}. ${esc(S.failed[0].reason)}</span><button class="txt" ${act('retrySearch')}>Try these again</button></div>` : ''}
${lands
    .map(
      (c) =>
        `<div class="cty"><h3>${esc(c || 'Country not stated')}</h3>${S.found
          .map((f, i) => ({ f, i }))
          .filter(({ f }) => f.country === c)
          .map(
            ({ f, i }) =>
              `<label class="fd"><input type="checkbox" ${S.picked.has(i) ? 'checked' : ''} ${onChange('searchPick', i)}><span><h4>${esc(f.company)}</h4><span class="muted small" style="font-weight:400">${esc(f.product)}<br>Source: ${sourceLink({ url: f.url })}</span></span><span style="font-weight:400">${esc(f.description)}<br><span class="muted small">Claims: ${esc(claimText({ usps: f.claims }))}. ${Object.keys(f.specs).length} of ${total} details found so far.</span></span></label>`,
          )
          .join('')}</div>`,
    )
    .join('')}
${S.found.length && others.length ? `<section class="s"><h2>Do they also compete with</h2><div style="margin-top:8px">${others.map((x) => `<label class="chk"><input type="checkbox" value="${x.id}" ${S.also.has(x.id) ? 'checked' : ''} ${onChange('searchAlso')}>${esc(x.name)}</label>`).join('')}</div></section>` : ''}
${nobody.length ? `<section class="s"><h2>Nobody found here</h2><p style="margin-top:8px">${esc(nobody.join(', '))}. <span class="muted">That does not prove there is none.</span></p></section>` : ''}
${out.length ? `<section class="s"><h2>Seen, but not a competitor</h2><p class="muted" style="margin:6px 0 10px">We always show what we leave out and why.</p>${out.map((x, i) => `<div class="line"><div><h3>${esc(x.name)}</h3><p>${esc(x.reason)}</p><p class="muted small">Source: ${sourceLink({ url: x.url })}</p></div><button class="txt" ${act('searchAnyway', i)}>Add anyway</button></div>`).join('')}</section>` : ''}
<div class="foot row"><button class="primary" ${act('searchAdd')}>${n ? `Add ${C.count(n, 'competitor')}` : 'Done'}</button><button class="txt" ${act('searchStep', 1)}>Search other countries</button></div></div>`;
}

// ---------------------------------------------------------------------------

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The library product this company already has for the same page or name. */
const libraryHit = (p, f) => state.products.find((x) => !x.own && x.groupId === p.groupId && (x.url === f.url || same(x.brand, f.company)));

async function runSearch(places = S.places) {
  const job = S;
  const p = byId(job.id);
  if (!places.length) return notice('Choose at least one country');
  Object.assign(job, { step: 2, places, stop: false, busy: true, now: [], failed: [], searched: job.searched.filter((s) => !places.includes(s.country)), knownHits: 0 });
  render();
  const todo = [...places];
  const g = C.groupOf(p);
  const worker = async () => {
    while (todo.length && !job.stop) {
      const country = todo.shift();
      job.now.push(country);
      update();
      try {
        const r = await research('market', { country: country === WORLDWIDE ? '' : country, product: { name: p.name, ...job.base }, ...readingFor(g) });
        let hits = 0;
        for (const f of r.competitors) {
          hits++;
          if (!f.country && country !== WORLDWIDE) f.country = country;
          const known = libraryHit(p, f);
          if (known && C.rivals(p).includes(known)) {
            job.knownHits++;
            continue;
          }
          if (job.found.some((x) => same(x.company, f.company))) continue;
          job.found.push({ ...f, libraryId: known?.id });
          job.picked.add(job.found.length - 1);
        }
        job.searched.push({ country, words: r.words, count: hits, leftOut: r.left_out });
      } catch (err) {
        job.failed.push({ country, reason: err.message });
        // A refused key or a used-up limit fails everywhere: do not keep trying.
        if (/key|limit|set up/i.test(err.message)) {
          job.failed.push(...todo.splice(0).map((c) => ({ country: c, reason: err.message })));
        }
      }
      job.now = job.now.filter((c) => c !== country);
      update();
    }
  };
  const update = () => {
    if (S !== job || !$('#bar')) return;
    $('#bar').style.width = progress() + '%';
    $('#now').textContent = nowText();
  };
  await Promise.all([worker(), worker()]);
  job.busy = false;
  if (!state.logged) return;
  // What was searched is worth keeping, also when nobody gets added.
  await Promise.all(job.searched.filter((s) => !s.logged).map((s) => logSearch({ productId: p.id, country: s.country, words: (s.words ?? []).map((w) => w.slice(0, 200)).slice(0, 6), found: s.count, leftOut: s.leftOut.slice(0, 15) }).then(() => (s.logged = true)))).catch(() => {});
  job.step = 3;
  if (S === job && location.hash.startsWith(href('search', p.id))) render();
  else notice(`The search for the ${p.name} is ready`);
}

async function addPicked(button) {
  const p = byId(S.id);
  const g = C.groupOf(p);
  const competes = [p.id, ...S.also];
  const added = [];
  await run(
    button,
    async () => {
      for (const i of [...S.picked]) {
        const f = S.found[i];
        if (f.libraryId) {
          const old = byId(f.libraryId);
          await updateProduct(old.id, { competes_with: [...new Set([...old.competesWith, ...competes])] });
        } else {
          const { fields, extras } = pageSpecs({ specs: f.specs }, g);
          const saved = await createProduct({
            brand: f.company, name: f.product.slice(0, 60), url: f.url, country: f.country, description: f.description, usps: f.claims, groupId: p.groupId, competesWith: competes, fields, extras,
            origin: new URL(f.url).hostname.replace(/^www\./, '').slice(0, 80),
          });
          f.libraryId = saved.id;
          added.push(saved.id);
        }
        S.picked.delete(i);
      }
      S = null;
      nav('product', p.id, 'competitors');
      if (added.length) notice(`${C.count(added.length, 'competitor')} added`);
    },
    (err) => errorText(err, 'Could not add everyone. The rest is still in the list.'),
  );
  if (S) render(true);
  if (added.length) readPages(added);
}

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
    runSearch: () => runSearch(),
    retrySearch: () => runSearch(S.failed.map((f) => f.country)),
    stopSearch: (button) => {
      S.stop = true;
      button.disabled = true;
      button.textContent = 'Finishing what is running';
    },
    searchPick: (el, i) => {
      S.picked[el.checked ? 'add' : 'delete'](i);
      render(true);
    },
    searchAlso: (el) => S.also[el.checked ? 'add' : 'delete'](Number(el.value)),
    searchAnyway: (i) => {
      const out = S.searched.flatMap((s) => s.leftOut.map((x) => ({ x, s })));
      const { x, s } = out[i];
      s.leftOut = s.leftOut.filter((y) => y !== x);
      const [company, ...rest] = x.name.split(/,\s*/);
      S.found.push({ company: company.slice(0, 45), product: rest.join(', ') || byId(S.id).name, country: s.country === WORLDWIDE ? '' : s.country, url: x.url, description: '', claims: [], specs: {} });
      S.picked.add(S.found.length - 1);
      render(true);
      notice(`${company} is now on the list`);
    },
    searchAdd: addPicked,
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
