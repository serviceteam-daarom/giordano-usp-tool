// Start: our products, and per product its competitors, USPs and specifications.
import { $, esc, act, register, onInput, onChange } from '../lib/dom.js';
import { fmt, safeUrl } from '../lib/format.js';
import { state, byId, ownProducts, canEdit, isAdmin } from '../state.js';
import { openBox, closeModal, notice, confirmBox } from '../ui/modal.js';
import { updateProduct, deleteProduct } from '../data/api.js';
import { FIELDS, base, searchText } from '../domain/attributes.js';
import { gaps, KINDS } from '../domain/gaps.js';
import { orderLoad, contents, canCalculate } from '../domain/load.js';
import { sourceOf, setSource, STATUS, today } from '../domain/sources.js';
import * as C from '../domain/compare.js';
import { view, href, render, run, nav } from './shell.js';
import { brandMark, hasLogo, chosen, sourceButton, pic, sourceLink, claimText, knownText, back, specFields, readSpecs, claimChecks, readClaims, lines, errorText, adminNote, problem } from './common.js';
import { savedItem } from './comparisons.js';

// The library: groups on the left, search on top. Without a choice every group shows
// its first products, so a hundred products stay easy to scan.
const find = { q: '', gap: '' };
const PER_GROUP = 4;
const ours = () => ownProducts().filter((p) => (find.gap === 'discontinued' ? p.status !== 'active' : p.status === 'active'));

function card(p) {
  const n = C.companies(C.rivals(p)).length;
  const lands = C.countries(C.rivals(p)).length;
  return `<a class="pc" href="${href('product', p.id, n ? 'competitors' : 'details')}"><span class="ph">${pic(p)}</span><span class="tx"><span class="between"><b>${esc(p.name)}</b>${brandMark(p, 'small')}</span><span class="muted small two">${esc((p.description || 'No description yet.').split(/(?<=\.) /)[0])}</span><span class="n ${n ? '' : 'muted'}">${n ? `${C.count(n, 'competitor')}${lands ? ` in ${C.count(lands, 'country')}` : ''}` : 'No competitors yet'}</span></span></a>`;
}

function shelf(groupId) {
  const q = find.q.trim().toLowerCase();
  const list = ours().filter((p) => (!q || `${searchText(p)} ${p.description} ${p.keywords.join(' ')} ${p.variants.map((v) => `${v.name} ${v.code}`).join(' ')}`.toLowerCase().includes(q)) && (!KINDS[find.gap] || KINDS[find.gap][1](gaps(p))));
  const filtered = q || find.gap;
  const groups = state.groups.map((g) => [g, list.filter((p) => p.groupId === g.id)]).filter(([g, l]) => l.length && (!groupId || g.id === groupId));
  const total = groups.reduce((n, [, l]) => n + l.length, 0);
  if (!total) return `<p style="padding:30px 0">${filtered ? 'Nothing found. Change the search or the filter.' : 'No products in this group yet.'}</p>`;
  return `<p class="muted small" role="status">${C.count(total, 'product')}${groupId || groups.length < 2 ? '' : ` in ${groups.length} groups`}</p>${groups
    .map(([g, l]) => {
      const some = groupId || filtered || l.length <= PER_GROUP + 1 ? l : l.slice(0, PER_GROUP);
      return `<section class="shelf">${groupId ? '' : `<h2><a href="${href('products', g.id)}">${esc(g.name)}</a></h2>`}<div class="pgrid">${some.map(card).join('')}</div>${some.length < l.length ? `<a class="txt" href="${href('products', g.id)}">Show all ${l.length} in ${esc(g.name.toLowerCase())}</a>` : ''}</section>`;
    })
    .join('')}`;
}

function library(id) {
  const groupId = Number(id) || 0;
  const group = state.groups.find((g) => g.id === groupId);
  if (groupId && !group) return null;
  const count = (g) => ours().filter((p) => !g || p.groupId === g).length;
  const waiting = state.suggestions.filter((x) => x.status === 'new').length;
  const recent = state.comparisons.slice(0, 2);
  const ownBrand = state.brands.find((b) => b.own);
  const links = [{ id: 0, name: 'All products' }, ...state.groups];
  return `<div class="page"><div class="head"><div><h1>${group ? esc(group.name) : 'Start with our product'}</h1>${group ? '' : '<p class="muted" style="margin-top:12px;font-size:17px;max-width:40em">Choose a product. You see every competitor, what they claim and where we are stronger.</p>'}</div>${isAdmin() ? '<a class="btn" href="#/add/product">Add our product</a>' : ''}</div>
${waiting ? `<div class="note" style="margin:0 0 26px"><span><b>${C.count(waiting, 'company')} found by AI.</b> Decide who is a real competitor.</span><a class="txt" href="#/found">Review</a></div>` : ''}
<div class="lib"><div class="side1"><nav class="cats" aria-label="Product groups">${links.map((g) => `<a href="${g.id ? href('products', g.id) : '#/'}" class="${g.id === groupId ? 'on' : ''}" ${g.id === groupId ? 'aria-current="page"' : ''}><span>${esc(g.name)}</span><span class="num">${count(g.id)}</span></a>`).join('')}</nav>
<label class="catsel">Product group<select class="in" ${onChange('goGroup')}>${links.map((g) => `<option value="${g.id}" ${g.id === groupId ? 'selected' : ''}>${esc(g.name)} (${count(g.id)})</option>`).join('')}</select></label>
<div class="tools"><a class="txt small" href="#/gaps">What is missing</a>${isAdmin() ? `<a class="txt small" href="#/website">Compare with our website</a>${ownBrand ? `<a class="txt small" href="${href('brand', ownBrand.id)}">Our logo and brand</a>` : ''}` : ''}<a class="txt small" href="#/history">History of changes</a><a class="txt small" href="#/groups">Product groups</a>${!groupId || groupId === 1 ? '<a class="txt small" href="#/need">Which egg tray fits?</a>' : ''}</div></div>
<div><div class="filt two1"><input class="in" type="search" value="${esc(find.q)}" aria-label="Search our products" placeholder="Search a name, code or material" ${onInput('findOwn', groupId)}><select class="in" aria-label="Show" ${onChange('gapOwn', groupId)}><option value="">All products</option>${Object.entries({ ...Object.fromEntries(Object.entries(KINDS).map(([k, [t]]) => [k, t])), discontinued: 'No longer available' })
    .map(([k, t]) => `<option value="${k}" ${find.gap === k ? 'selected' : ''}>${t}</option>`)
    .join('')}</select></div><div id="shelf" style="margin-top:18px">${shelf(groupId)}</div></div></div>
${canEdit() && !group ? `<form class="miss" id="ask" style="margin-top:54px"><div><h3>Does your customer name a competitor?</h3><p class="muted">Type the company or paste a link. We look it up and compare it with our product.</p></div><div class="ask"><input class="in" name="q" maxlength="300" aria-label="Company name or link" placeholder="Company name or link"><button class="btn">Look it up</button></div></form>` : ''}
${recent.length && !group ? `<div style="margin-top:54px"><div class="row sp" style="margin-bottom:12px"><h2>Continue where you left off</h2><a class="txt" href="#/comparisons">All comparisons</a></div>${recent.map((d) => savedItem(d, true)).join('')}</div>` : ''}</div>`;
}
view('', () => library(0));
view('products', library);

// ---------------------------------------------------------------------------
// One product
// ---------------------------------------------------------------------------

const TABS = { details: 'Our product', competitors: 'Competitors', usps: 'USPs', compare: 'Compare all' };

view('product', (id, tab = 'competitors') => {
  const p = byId(id);
  if (!p?.own) return null;
  const list = C.rivals(p);
  const body = { details, competitors, usps, compare }[tab] ?? competitors;
  return `<div class="hero"><div class="page">${back(href('products', p.groupId), C.groupOf(p).name)}<div class="top2"><div><h1>${esc(p.name)}</h1><p>${p.status === 'active' ? '' : '<b>No longer available.</b> '}${esc(C.headline(p))}</p></div>${canEdit() ? `<div class="row"><a class="primary" href="${href('search', p.id)}">Find competitors with AI</a></div>` : ''}</div>
<div class="tabs">${Object.entries(TABS)
    .map(([k, t]) => `<a href="${href('product', p.id, k)}" class="${k === tab ? 'on' : ''}" ${k === tab ? 'aria-current="page"' : ''}>${t}${k === 'competitors' ? ` (${C.companies(list).length})` : ''}</a>`)
    .join('')}</div></div></div><div class="page">${body(p, list)}</div>`;
});

const none = (p) =>
  `<section class="s"><h2>No competitors yet</h2><p class="muted" style="margin:8px 0 18px;max-width:38em">Let AI look for companies that sell a product like the ${esc(p.name)}, also in countries you do not know.</p>${canEdit() ? `<div class="row"><a class="primary" href="${href('search', p.id)}">Find competitors with AI</a><a class="txt" href="${href('add', 'competitor', p.id)}">Add one myself</a></div>` : ''}</section>`;

function details(p) {
  const edit = isAdmin();
  const g = C.groupOf(p);
  const missing = C.missingSpecs(p).map((a) => a.name.toLowerCase());
  return `<form id="own" data-form data-id="${p.id}"><div class="trio"><div><h2>Description</h2><textarea class="in" name="description" rows="8" maxlength="2000" aria-label="Description" ${edit ? '' : 'readonly'}>${esc(p.description)}</textarea>
<h3 style="margin:22px 0 6px">What we claim</h3><p>${esc(p.usps.length ? claimText(p) + '.' : 'Nothing filled in yet.')}</p>${edit ? `<button type="button" class="txt" ${act('editClaims', p.id)}>Change our USPs</button>` : ''}<p class="muted small" style="margin-top:10px">Source: ${sourceLink(p)}</p></div>
<div><h2>Specifications</h2><p class="muted small" style="margin:8px 0 10px">${missing.length ? `${C.count(missing.length, 'detail')} missing: ${esc(missing.join(', '))}.` : 'Complete.'}${edit ? ' Click a source to change it or to mark the value as checked.' : ''}</p>${specFields(p, g, edit)}</div>
<div><h2>Picture</h2><div class="ph">${pic(p)}</div>${edit ? `<a class="txt" href="${href('add', 'edit', p.id)}">Change photo, name or group</a>` : ''}</div></div>
<div class="base"><h2>What AI searches with</h2><p class="muted" style="margin-top:6px">The better this is, the better the competitors we find.</p><div class="b3" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))">${searchFields(p, edit)}</div></div>
${edit ? '<div class="row" style="margin-top:24px"><button class="primary">Save changes</button></div>' : adminNote()}</form>
${versions(p, edit)}${orderBox(p)}${other(p)}
<div class="row" style="margin-top:40px;gap:8px 28px"><a class="txt" href="${href('history', 'products', p.id)}">History of this product</a>${edit ? `<button class="txt" ${act('available', p.id)}>${p.status === 'active' ? 'We no longer sell this' : 'We sell this again'}</button>` : ''}</div>`;
}

/** Versions side by side: only the details in which they differ. */
export function versions(p, edit) {
  if (!p.variants.length) return edit ? `<section class="s"><h2>Versions</h2><p class="muted" style="margin:6px 0 8px">Is there more than one version, such as 1 door and 2 doors? Give each its own code, weight and size.</p><a class="txt" href="${href('versions', p.id)}">Add versions</a></section>` : '';
  const attrs = C.variantAttrs(p);
  const label = (k) => C.groupOf(p).attributes.find((a) => a.attr === k)?.name ?? k;
  return `<section class="s"><div class="row sp"><h2>Versions</h2>${edit ? `<a class="txt" href="${href('versions', p.id)}">Change versions</a>` : ''}</div><div class="tw" tabindex="0" role="region" aria-label="Versions, scroll sideways"><table style="min-width:${Math.max(420, 200 + attrs.length * 150)}px"><thead><tr><th>Version</th><th>Code</th>${attrs.map((k) => `<th>${esc(label(k))}</th>`).join('')}</tr></thead><tbody>${p.variants
    .map((v) => `<tr><th scope="row">${esc(v.name)}</th><td class="${v.code ? '' : 'un'}">${esc(v.code || 'Not known')}</td>${attrs.map((k) => `<td class="${v.specs?.[k] ? '' : 'un'}">${esc(v.specs?.[k] || base(p, k) || 'Not known')}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div></section>`;
}

const order = { amount: 1000, unit: 'pieces' };
function orderBox(p) {
  if (!canCalculate(p)) return '';
  const holds = contents(p);
  if (!holds) order.unit = 'pieces';
  return `<section class="s"><div class="calc" style="margin-top:0"><div><h2>How much is an order?</h2><label style="display:block;margin-top:16px">Number of ${holds ? '' : 'pieces'}<div class="ask" style="flex-direction:row"><input class="in" type="number" inputmode="numeric" min="1" max="100000000" value="${order.amount}" aria-label="Number" ${onInput('orderAmount', p.id)}>${holds ? `<select class="in" style="flex:0 0 118px;width:118px" aria-label="Unit" ${onChange('orderUnit', p.id)}><option value="pieces" ${order.unit === 'pieces' ? 'selected' : ''}>pieces</option><option value="${holds.what}" ${order.unit === holds.what ? 'selected' : ''}>${holds.what}</option></select>` : ''}</div></label>${p.variants.length ? `<label style="display:block;margin-top:14px">Version${versionSelect(p, 'orderVersion')}</label>` : ''}</div><output id="order">${orderText(p)}</output></div></section>`;
}
export const versionSelect = (p, action) => `<select class="in" aria-label="Version of ${esc(p.name)}" ${onChange(action, p.id)}><option value="">${esc(p.name)}, standard</option>${p.variants.map((v, i) => `<option value="${i}" ${state.versions[p.id] === i ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>`;
function orderText(product) {
  const p = chosen(product);
  const r = order.amount > 0 ? orderLoad(p, order.unit === 'pieces' ? { pieces: Math.ceil(order.amount) } : { amount: order.amount }) : null;
  if (!r) return '<p>Fill in a number.</p>';
  const facts = [r.emptyKg !== null ? `${fmt(r.emptyKg)} kg empty` : '', r.packs ? C.count(r.packs.number, r.packs.unit).replace(/^\d+/, fmt) : ''].filter(Boolean).join(', ');
  return `<strong>${fmt(r.pieces)} ${r.pieces === 1 ? 'piece' : 'pieces'}</strong>${facts ? `<p>${esc(facts)}</p>` : ''}${
    r.containers.length ? `<ul style="margin-top:10px">${r.containers.map((c) => `<li class="between small" style="border-top:1px solid #c4d0dc;padding:8px 0"><span>${esc(c.name)}</span><b>${fmt(c.number)}${c.number > 1 || c.lastFilled < 100 ? `<span class="muted" style="font-weight:400">, ${c.number > 1 ? 'last one ' : ''}${c.lastFilled}% full</span>` : ''}</b></li>`).join('')}</ul>` : '<p class="muted small" style="margin-top:8px">We do not know how many fit in a container.</p>'
  }${order.unit !== 'pieces' ? `<p class="muted small" style="margin-top:8px">One piece holds ${esc(r.holds.text)} ${/[a-z]/i.test(r.holds.text) ? '' : r.holds.what}. We count with the lowest number.</p>` : ''}`;
}

/** Everything we know that is not compared, such as packing and containers. */
function other(p) {
  const compared = C.groupOf(p).attributes.map((a) => a.attr);
  const list = [...FIELDS.map((f) => f.label), ...Object.keys(p.extras).sort()].filter((k) => !compared.includes(k) && base(p, k));
  return list.length ? `<section class="s"><h2>Packing and other details</h2><dl class="facts">${list.map((k) => `<div><dt>${esc(k)}</dt><dd>${esc(base(p, k))}</dd></div>`).join('')}</dl></section>` : '';
}

export const searchFields = (p, edit) =>
  `<label>How is the product applied?<small>One per line</small><textarea class="in" name="applications" rows="5" ${edit ? '' : 'readonly'}>${esc(p.applications.join('\n'))}</textarea></label><label>Search words<small>One per line. We translate them per country</small><textarea class="in" name="keywords" rows="5" ${edit ? '' : 'readonly'}>${esc(p.keywords.join('\n'))}</textarea></label>`;

export const rivalRow = (r) =>
  `<div class="rv"><span>${pic(r)}</span><div>${hasLogo(r) ? brandMark(r, 'small') : ''}<h4><a href="${href('competitor', r.id)}">${esc(r.brand)}</a></h4><p class="muted small">${esc(r.name)}</p></div><p class="small cl"><b style="font-weight:600">Claims:</b> ${esc(claimText(r))}<br><span class="muted">${knownText(r)}. Source: ${sourceLink(r)}</span></p><button class="txt ac" ${act('against', r.id)}>Selling points</button></div>`;

export const countryList = (list) =>
  C.byCountry(list)
    .map(([c, items]) => `<div class="cty"><h3>${esc(c || 'Country not stated')}<span>${C.count(items.length, 'product')}</span></h3>${items.map(rivalRow).join('')}</div>`)
    .join('');

function competitors(p, list) {
  const done = C.searchesOf(p);
  const empty = done.filter((s) => !s.found);
  const out = done.flatMap((s) => s.leftOut.map((x) => ({ ...x, country: s.country })));
  const waiting = state.suggestions.filter((x) => x.productId === p.id && x.status === 'new').length;
  return `${waiting ? `<div class="note"><span><b>${C.count(waiting, 'company')} found by AI.</b> Decide who is a real competitor.</span><a class="txt" href="${href('found', p.id)}">Review</a></div>` : ''}${list.length ? `<section class="s" style="padding-top:36px"><h2>Every competitor we know</h2>${countryList(list)}</section>` : none(p)}
<div class="none"><div><h3>Searched with AI</h3><p class="muted" style="margin:6px 0">${done.length ? esc(done.map((s) => s.country).join(', ')) + '.' : 'No countries yet.'}</p>${canEdit() ? `<a class="txt" href="${href('search', p.id)}">Search more countries</a>` : ''}</div>
<div><h3>Searched, nobody found</h3><p class="muted" style="margin-top:6px">${empty.length ? esc(empty.map((s) => s.country).join(', ')) + '. That does not prove there is none.' : 'No countries.'}</p></div></div>
${out.length ? `<section class="s"><h2>Seen, but not a competitor</h2><p class="muted" style="margin:6px 0 10px">We always show what we leave out and why.</p>${out.map((x) => `<div class="line"><div><h3>${esc(x.name)}</h3><p>${esc(x.reason)}</p><p class="muted small">Source: ${sourceLink({ url: x.url })}</p></div>${canEdit() ? `<a class="txt small" href="${href('add', 'competitor', p.id, x.url)}">Add anyway</a>` : ''}</div>`).join('')}</section>` : ''}`;
}

const names = (list) => list.slice(0, 3).map((r) => r.brand).join(', ') + (list.length > 3 ? ` and ${list.length - 3} more` : '');

function usps(p, list) {
  if (!list.length) return none(p);
  const total = C.companies(list).length;
  const missing = C.missingUsps(p);
  return `<section class="s" style="padding-top:36px"><div class="row sp"><h2>Our USPs against ${C.count(total, 'competitor')}</h2>${isAdmin() ? `<button class="txt" ${act('editClaims', p.id)}>Change our USPs</button>` : ''}</div><p class="muted" style="margin:6px 0 12px">Strongest first. Not mentioned is not the same as a no, so do not say that we are the only one.</p>${C.rankedUsps(p)
    .map(
      ({ usp, by }) =>
        `<div class="us"><h3>${esc(usp)}</h3><span class="dots" role="img" aria-label="${by.length} of ${total} competitors claim this">${Array.from({ length: Math.min(total, 40) }, (_, i) => `<i class="${i < by.length ? 'y' : ''}"></i>`).join('')}</span><p>${
          by.length ? `<b style="font-weight:600">${by.length} of ${total} also claim this.</b> <span class="muted">${esc(names(by))}</span>` : '<b style="font-weight:600;color:var(--good)">Not mentioned by the others. Lead with it.</b>'
        }</p></div>`,
    )
    .join('')}</section>
<section class="s"><h2>What they claim and we do not</h2><p class="muted" style="margin:6px 0 12px">Do we have it too? Then we should say so.${isAdmin() ? '' : ' An admin can add it to our USPs.'}</p>${
    missing
      .map(
        ({ usp, by, answered }) =>
          `<div class="gap"><h3>${esc(usp)}</h3><p class="muted">${esc(names(by))}</p><div class="row">${
            !isAdmin() ? (answered ? '<span>We do not have this</span>' : '') : answered ? `<span>We do not have this</span><button class="txt small" ${act('uspAnswer', p.id, usp, 'open')}>Change</button>` : `<button class="btn" ${act('uspAnswer', p.id, usp, 'yes')}>We have this too</button><button class="txt" ${act('uspAnswer', p.id, usp, 'no')}>We do not</button>`
          }</div></div>`,
      )
      .join('') || '<p>Nothing. We already claim everything they claim.</p>'
  }</section>`;
}

const doubt = (p, attr) => {
  const s = sourceOf(p, attr).status;
  return s === 'unsure' || s === 'conflicting' ? `<span class="w warn">${STATUS[s]}</span>` : '';
};

function compare(p, list) {
  if (!list.length) return none(p);
  const attrs = C.groupOf(p).attributes;
  return `<section class="s" style="padding-top:36px"><div class="row sp"><h2>All specifications in one table</h2><div class="row"><button class="txt" ${act('csvAll', p.id)}>Download for Excel</button>${canEdit() ? `<a class="txt" href="${href('group', p.groupId)}">Change what we compare</a>` : ''}</div></div>
<div class="tw" tabindex="0" role="region" aria-label="Comparison table, scroll sideways"><table><thead><tr><th>Product</th>${attrs.map((a) => `<th>${esc(a.name)}</th>`).join('')}</tr></thead><tbody>${(p.variants.length ? p.variants.map((_, i) => C.asVariant(p, i)) : [p]).map((x, i) => `<tr class="us0"><th scope="row">${esc(x.name)}<small>Giordano</small></th>${attrs.map((a) => `<td>${esc(C.value(x, a) || 'Not known')}${i ? '' : doubt(p, a.attr)}</td>`).join('')}</tr>`).join('')}${list
    .map(
      (r) =>
        `<tr><th scope="row">${hasLogo(r) ? brandMark(r, 'small') : ''}<a class="txt" style="min-height:0" href="${href('compare', p.id, r.id)}">${esc(r.brand)}</a><small>${esc(r.name)}<br>${esc(r.country || 'Country not stated')}</small></th>${attrs
          .map((a) => {
            const j = C.judge(a, p, r);
            const v = C.value(r, a);
            return `<td class="${v ? '' : 'un'}">${esc(v || 'Not known')}${j === 'win' || j === 'lose' ? `<span class="w ${j}">${C.WORD[j]}</span>` : ''}${v ? doubt(r, a.attr) : ''}</td>`;
          })
          .join('')}</tr>`,
    )
    .join('')}</tbody></table></div><p class="muted small" style="margin-top:12px">${p.variants.length ? 'Wins are counted against the standard version. ' : ''}Click a company to see your selling points.</p></section>`;
}

// ---------------------------------------------------------------------------
// Which tray fits?
// ---------------------------------------------------------------------------

const need = { other: false, grams: 60 };
function bestFit() {
  const trays = ownProducts()
    .map((p) => ({ p, max: C.numberIn(p.fields['Egg size'], 'higher'), other: /duck|goose|turkey/i.test(p.fields['Intended use'] ?? '') }))
    .filter((x) => x.max)
    .sort((a, b) => a.max - b.max);
  return (trays.find((x) => x.other === need.other && x.max >= need.grams) ?? trays.find((x) => x.max >= need.grams) ?? trays.at(-1))?.p;
}
const fit = () => {
  const p = bestFit();
  return p
    ? `<p class="muted">This tray fits</p><h2>${esc(p.name)}</h2>${pic(p)}<p style="margin-bottom:16px">${esc(p.fields['Intended use'] ?? '')}. ${p.fields['Eggs per tray']} eggs per tray, eggs ${esc(String(p.fields['Egg size']).replace(/^U/, 'u'))}.</p><a class="primary" href="${href('product', p.id)}">See its competitors</a>`
    : '<p>No tray in the library has an egg size yet.</p>';
};
view('need', () => `<div class="page">${back('#/products/1', 'Egg trays')}<h1 style="margin-top:8px">What does your customer pack?</h1><div class="need" style="margin-top:28px"><div><fieldset><legend>Kind of eggs</legend><div class="opt">${[
  [false, 'Chicken'],
  [true, 'Duck, goose or turkey'],
]
  .map(([k, t]) => `<button class="${need.other === k ? 'on' : ''}" aria-pressed="${need.other === k}" ${act('needKind', k)}>${t}</button>`)
  .join('')}</div></fieldset><fieldset><legend>Heaviest egg: <output id="grams">${need.grams} g</output></legend><input type="range" min="40" max="160" value="${need.grams}" aria-label="Heaviest egg in grams" ${onInput('needGrams')}></fieldset></div><div class="fit" id="fit">${fit()}</div></div></div>`);

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

async function saveOwn(form) {
  const p = byId(form.dataset.id);
  await run(form.querySelector('.primary'), async () => {
    const { fields, extras } = readSpecs(form, p.extras);
    const patch = {
      description: form.elements.description.value.trim() || null,
      applications: lines(form.elements.applications.value, 120),
      keywords: lines(form.elements.keywords.value, 80),
      extras,
      field_sources: typedSources(p, fields, extras),
    };
    for (const f of FIELDS) if (f.label in fields) patch[f.col] = fields[f.label];
    await updateProduct(p.id, patch);
    render(true);
    notice('Saved for the whole team');
  }, errorText);
}

export function pickVersion(id, value) {
  if (value === '') delete state.versions[id];
  else state.versions[id] = Number(value);
}

/** Sources after someone typed: a changed value no longer has its old source. */
export function typedSources(p, fields, extras) {
  const now = { ...fields, ...extras };
  const before = (k) => (k in p.fields ? p.fields[k] : p.extras[k]) ?? '';
  const moved = [...new Set([...Object.keys(now), ...Object.keys(p.extras)])].filter((k) => String(now[k] ?? (k in p.fields ? p.fields[k] : '') ?? '') !== String(before(k)));
  const filled = moved.filter((k) => now[k] !== null && now[k] !== undefined && now[k] !== '');
  return { ...setSource(p.sources, moved, null), ...setSource({}, filled, { note: '' }) };
}

function editSource(id, attr) {
  const p = byId(id);
  const s = sourceOf(p, attr);
  const label = C.groupOf(p).attributes.find((a) => a.attr === attr)?.name ?? attr;
  openBox(`Source of: ${esc(label)}`, `<p><b>${esc(base(p, attr))}</b></p><form><label>Link to the page<input type="url" name="url" maxlength="500" placeholder="https://" value="${esc(s.url ?? '')}"></label><label>Read on<input type="date" name="date" max="${today()}" value="${esc(s.date)}"></label><label>How sure are we?<select name="status"><option value="">Not checked yet</option>${Object.entries(STATUS).map(([k, t]) => `<option value="${k}" ${s.status === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label>Note, optional<textarea name="note" rows="2" maxlength="300">${esc(s.note)}</textarea></label><p class="error" role="alert"></p><button class="primary">Save</button></form>`);
  const form = $('#modal form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const f = form.elements;
    const url = f.url.value.trim();
    if (url && !safeUrl(url)) return (form.querySelector('.error').textContent = 'The link must start with https://');
    try {
      const now = byId(id);
      const saved = await updateProduct(id, { field_sources: setSource(now.sources, [attr], { url, date: f.date.value, status: f.status.value, note: f.note.value.trim() }) });
      closeModal();
      // Only this line changes: what someone is typing in the form stays.
      for (const el of document.querySelectorAll('[data-action=editSource]')) if (el.dataset.args === JSON.stringify([id, attr])) el.outerHTML = sourceButton(saved, attr);
      notice('Source saved');
    } catch (err) {
      form.querySelector('.error').textContent = errorText(err);
    }
  };
}

function editClaims(id) {
  const p = byId(id);
  openBox(`USPs of ${esc(p.own ? p.name : `${p.brand} ${p.name}`)}`, `<p class="muted">Use the same wording for the same claim. Then we can count who claims it too.</p><form>${claimChecks(p, C.groupOf(p))}<p class="error" role="alert"></p><button class="primary">Save</button></form>`);
  const form = $('#modal form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await updateProduct(p.id, { usps: readClaims(form) });
      closeModal();
      render(true);
      notice('Saved for the whole team');
    } catch (err) {
      form.querySelector('.error').textContent = errorText(err);
    }
  };
}

async function uspAnswer(id, usp, answer, button) {
  const p = byId(id);
  const before = { usps: p.usps, usps_not: p.uspsNot };
  const rest = p.uspsNot.filter((k) => k.toLowerCase() !== usp.toLowerCase());
  await run(button, async () => {
    await updateProduct(id, answer === 'yes' ? { usps: [...p.usps, usp], usps_not: rest } : { usps_not: answer === 'no' ? [...rest, usp] : rest });
    render(true);
    if (answer === 'yes') notice('Added to our USPs. Put it in the description too.', () => updateProduct(id, before).then(() => render(true)));
  }, errorText);
}

function csvAll(id) {
  const p = byId(id);
  const attrs = C.groupOf(p).attributes;
  const rows = [
    ['Company', 'Product', 'Country', ...attrs.map((a) => a.name), 'USPs', 'Source'],
    ...[p, ...C.rivals(p)].map((x) => [x.brand, x.name, x.country, ...attrs.map((a) => C.value(x, a)), x.usps.join(', '), x.url ?? '']),
  ];
  download(`${p.name} competitors.csv`, rows);
}

/** Cells that start with = + @ - get a quote, so a spreadsheet does not run them as a formula. */
export function download(name, rows) {
  const body = rows.map((r) => r.map((x) => `"${(/^[=+@\-]/.test(String(x)) ? "'" : '') + String(x ?? '').replaceAll('"', '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + body], { type: 'text/csv' }));
  a.download = name.replace(/[^\w .-]+/g, '');
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}

export function removeProduct(id, then) {
  const p = byId(id);
  const used = state.comparisons.filter((d) => d.list.includes(p.id));
  if (used.length) return notice(`Still used in: ${used.slice(0, 3).map((d) => d.name).join(', ')}. Change that comparison first.`);
  confirmBox(`Delete ${C.fullName(p)}?`, 'It is removed for the whole team, with the customer questions about it. You can bring the product back under History of changes, but not the questions.', 'Delete', async () => {
    await deleteProduct(p.id).catch((err) => {
      throw problem(errorText(err));
    });
    nav(...then);
    notice('Deleted');
  });
}

export function initProducts() {
  register({
    goGroup: (el) => nav(...(Number(el.value) ? ['products', el.value] : [''])),
    findOwn: (el, id) => {
      find.q = el.value;
      $('#shelf').innerHTML = shelf(id);
    },
    gapOwn: (el, id) => {
      find.gap = el.value;
      $('#shelf').innerHTML = shelf(id);
    },
    orderAmount: (el, id) => {
      order.amount = Math.min(Number(el.value) || 0, 1e8);
      $('#order').innerHTML = orderText(byId(id));
    },
    orderUnit: (el, id) => {
      order.unit = el.value;
      $('#order').innerHTML = orderText(byId(id));
    },
    orderVersion: (el, id) => {
      pickVersion(id, el.value);
      $('#order').innerHTML = orderText(byId(id));
    },
    available: (id, button) => {
      const p = byId(id);
      const status = p.status === 'active' ? 'discontinued' : 'active';
      return run(button, async () => {
        await updateProduct(id, { status });
        render(true);
        notice(status === 'active' ? 'Back in the list' : 'Moved to No longer available', () => updateProduct(id, { status: p.status }).then(() => render(true)));
      }, errorText);
    },
    editSource,
    against: (id) => {
      const [name, own] = [location.hash.split('/')[1], Number(location.hash.split('/')[2])];
      const rival = byId(id);
      const p = name === 'product' && byId(own)?.own ? byId(own) : C.ownFor(rival)[0];
      if (!p) return notice('Choose first which of our products this competes with.');
      nav('compare', p.id, id);
    },
    editClaims,
    uspAnswer,
    csvAll,
    addClaim: () => {
      const input = $('#newclaim');
      const text = input.value.trim().replace(/\s+/g, ' ');
      if (!text) return;
      const known = [...document.querySelectorAll('[data-claim]')].find((el) => el.value.toLowerCase() === text.toLowerCase());
      if (known) known.checked = true;
      else input.closest('form').querySelector('.claims').insertAdjacentHTML('beforeend', `<label class="chk"><input type="checkbox" data-claim value="${esc(text)}" checked>${esc(text)}</label>`);
      input.value = '';
    },
    needKind: (k) => {
      need.other = k;
      render(true);
    },
    needGrams: (el) => {
      need.grams = Number(el.value);
      $('#grams').textContent = `${el.value} g`;
      $('#fit').innerHTML = fit();
    },
  });
  document.addEventListener('submit', (e) => {
    if (e.target.id === 'own') {
      e.preventDefault();
      saveOwn(e.target);
    }
    if (e.target.id === 'ask') {
      e.preventDefault();
      const q = e.target.elements.q.value.trim();
      if (q) nav('add', 'competitor', '', q);
    }
  });
}
