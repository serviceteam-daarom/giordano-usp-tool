// Start: our products, and per product its competitors, USPs and specifications.
import { $, esc, act, register, onInput } from '../lib/dom.js';
import { state, byId, ownProducts, canEdit, isAdmin } from '../state.js';
import { openBox, closeModal, notice, confirmBox } from '../ui/modal.js';
import { updateProduct, deleteProduct } from '../data/api.js';
import { FIELDS } from '../domain/attributes.js';
import * as C from '../domain/compare.js';
import { view, href, render, run, nav } from './shell.js';
import { pic, sourceLink, claimText, knownText, back, specFields, readSpecs, claimChecks, readClaims, lines, errorText, adminNote, problem } from './common.js';
import { savedItem } from './comparisons.js';

let group = '';

view('', () => {
  const list = ownProducts().filter((p) => !group || p.groupId === group);
  const recent = state.comparisons.slice(0, 2);
  return `<div class="page"><h1>Start with our product</h1><p class="muted" style="margin-top:12px;font-size:17px;max-width:40em">Choose a product. You see every competitor, what they claim and where we are stronger.</p>
<div class="seg" style="margin-top:26px">${[{ id: '', name: 'All products' }, ...state.groups].map((g) => `<a href="#/" class="${group === g.id ? 'on' : ''}" ${act('pickGroup', g.id)}>${esc(g.name)}</a>`).join('')}</div>
<div class="pgrid">${
    list
      .map((p) => {
        const has = C.rivals(p).length;
        return `<a class="pc" href="${href('product', p.id, has ? 'competitors' : 'details')}"><span class="ph">${pic(p)}</span><span class="tx"><b>${esc(p.name)}</b><span class="muted small">${esc((p.description || 'No description yet.').split(/(?<=\.) /)[0])}</span><span class="n">${esc(C.headline(p))}${has ? '' : ' Find them now.'}</span></span></a>`;
      })
      .join('') || '<p>No products in this group yet.</p>'
  }</div>
<div class="row" style="margin-top:20px;gap:8px 28px">${isAdmin() ? `<a class="txt" href="#/add/product">Add our product</a>` : ''}<a class="txt" href="#/groups">Product groups</a><a class="txt" href="#/need">Not sure which tray fits? Answer two questions</a></div>
${canEdit() ? `<form class="miss" id="ask"><div><h3>Does your customer name a competitor?</h3><p class="muted">Type the company or paste a link. We look it up and compare it with our product.</p></div><div class="ask"><input class="in" name="q" maxlength="300" aria-label="Company name or link" placeholder="Company name or link"><button class="btn">Look it up</button></div></form>` : ''}
${recent.length ? `<div style="margin-top:54px"><div class="row sp" style="margin-bottom:12px"><h2>Continue where you left off</h2><a class="txt" href="#/comparisons">All comparisons</a></div>${recent.map((d) => savedItem(d, true)).join('')}</div>` : ''}</div>`;
});

// ---------------------------------------------------------------------------
// One product
// ---------------------------------------------------------------------------

const TABS = { details: 'Our product', competitors: 'Competitors', usps: 'USPs', compare: 'Compare all' };

view('product', (id, tab = 'competitors') => {
  const p = byId(id);
  if (!p?.own) return null;
  const list = C.rivals(p);
  const body = { details, competitors, usps, compare }[tab] ?? competitors;
  return `<div class="hero"><div class="page">${back('#/', 'Our products')}<div class="top2"><div><h1>${esc(p.name)}</h1><p>${esc(C.headline(p))}</p></div>${canEdit() ? `<div class="row"><a class="primary" href="${href('search', p.id)}">Find competitors with AI</a></div>` : ''}</div>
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
<div><h2>Specifications</h2><p class="muted small" style="margin:8px 0 10px">${missing.length ? `${C.count(missing.length, 'detail')} missing: ${esc(missing.join(', '))}.` : 'Complete.'}</p>${specFields(p, g, edit)}</div>
<div><h2>Picture</h2><div class="ph">${pic(p)}</div>${edit ? `<a class="txt" href="${href('add', 'edit', p.id)}">Change photo, name or group</a>` : ''}</div></div>
<div class="base"><h2>What AI searches with</h2><p class="muted" style="margin-top:6px">The better this is, the better the competitors we find.</p><div class="b3" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr))">${searchFields(p, edit)}</div></div>
${edit ? '<div class="row" style="margin-top:24px"><button class="primary">Save changes</button></div>' : adminNote()}</form>`;
}

export const searchFields = (p, edit) =>
  `<label>How is the product applied?<small>One per line</small><textarea class="in" name="applications" rows="5" ${edit ? '' : 'readonly'}>${esc(p.applications.join('\n'))}</textarea></label><label>Search words<small>One per line. We translate them per country</small><textarea class="in" name="keywords" rows="5" ${edit ? '' : 'readonly'}>${esc(p.keywords.join('\n'))}</textarea></label>`;

export const rivalRow = (r) =>
  `<div class="rv"><span>${pic(r)}</span><div><h4><a href="${href('competitor', r.id)}">${esc(r.brand)}</a></h4><p class="muted small">${esc(r.name)}</p></div><p class="small cl"><b style="font-weight:600">Claims:</b> ${esc(claimText(r))}<br><span class="muted">${knownText(r)}. Source: ${sourceLink(r)}</span></p><button class="txt ac" ${act('against', r.id)}>Selling points</button></div>`;

export const countryList = (list) =>
  C.byCountry(list)
    .map(([c, items]) => `<div class="cty"><h3>${esc(c || 'Country not stated')}<span>${C.count(items.length, 'product')}</span></h3>${items.map(rivalRow).join('')}</div>`)
    .join('');

function competitors(p, list) {
  const done = C.searchesOf(p);
  const empty = done.filter((s) => !s.found);
  const out = done.flatMap((s) => s.leftOut.map((x) => ({ ...x, country: s.country })));
  return `${list.length ? `<section class="s" style="padding-top:36px"><h2>Every competitor we know</h2>${countryList(list)}</section>` : none(p)}
<div class="none"><div><h3>Searched with AI</h3><p class="muted" style="margin:6px 0">${done.length ? esc(done.map((s) => s.country).join(', ')) + '.' : 'No countries yet.'}</p>${canEdit() ? `<a class="txt" href="${href('search', p.id)}">Search more countries</a>` : ''}</div>
<div><h3>Searched, nobody found</h3><p class="muted" style="margin-top:6px">${empty.length ? esc(empty.map((s) => s.country).join(', ')) + '. That does not prove there is none.' : 'No countries.'}</p></div></div>
${out.length ? `<section class="s"><h2>Seen, but not a competitor</h2><p class="muted" style="margin:6px 0 10px">We always show what we leave out and why.</p>${out.map((x) => `<div class="line"><div><h3>${esc(x.name)}</h3><p>${esc(x.reason)}</p><p class="muted small">Source: ${sourceLink({ url: x.url })}</p></div></div>`).join('')}</section>` : ''}`;
}

const names = (list) => list.slice(0, 3).map((r) => r.brand).join(', ') + (list.length > 3 ? ` and ${list.length - 3} more` : '');

function usps(p, list) {
  if (!list.length) return none(p);
  const total = C.companies(list).length;
  const missing = C.missingUsps(p);
  return `<section class="s" style="padding-top:36px"><div class="row sp"><h2>Our USPs against ${C.count(total, 'competitor')}</h2>${isAdmin() ? `<button class="txt" ${act('editClaims', p.id)}>Change our USPs</button>` : ''}</div><p class="muted" style="margin:6px 0 12px">Strongest first. A claim they do not mention is not the same as a no.</p>${C.rankedUsps(p)
    .map(
      ({ usp, by }) =>
        `<div class="us"><h3>${esc(usp)}</h3><span class="dots" role="img" aria-label="${by.length} of ${total} competitors claim this">${Array.from({ length: Math.min(total, 40) }, (_, i) => `<i class="${i < by.length ? 'y' : ''}"></i>`).join('')}</span><p>${
          by.length ? `<b style="font-weight:600">${by.length} of ${total} also claim this.</b> <span class="muted">${esc(names(by))}</span>` : '<b style="font-weight:600;color:var(--good)">Only we claim this. Lead with it.</b>'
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

function compare(p, list) {
  if (!list.length) return none(p);
  const attrs = C.groupOf(p).attributes;
  return `<section class="s" style="padding-top:36px"><div class="row sp"><h2>All specifications in one table</h2><div class="row"><button class="txt" ${act('csvAll', p.id)}>Download for Excel</button>${canEdit() ? `<a class="txt" href="${href('group', p.groupId)}">Change what we compare</a>` : ''}</div></div>
<div class="tw" tabindex="0" role="region" aria-label="Comparison table, scroll sideways"><table><thead><tr><th>Product</th>${attrs.map((a) => `<th>${esc(a.name)}</th>`).join('')}</tr></thead><tbody><tr class="us0"><th scope="row">${esc(p.name)}<small>Giordano</small></th>${attrs.map((a) => `<td>${esc(C.value(p, a) || 'Not known')}</td>`).join('')}</tr>${list
    .map(
      (r) =>
        `<tr><th scope="row"><a class="txt" style="min-height:0" href="${href('compare', p.id, r.id)}">${esc(r.brand)}</a><small>${esc(r.name)}<br>${esc(r.country || 'Country not stated')}</small></th>${attrs
          .map((a) => {
            const j = C.judge(a, p, r);
            const v = C.value(r, a);
            return `<td class="${v ? '' : 'un'}">${esc(v || 'Not known')}${j === 'win' || j === 'lose' ? `<span class="w ${j}">${C.WORD[j]}</span>` : ''}</td>`;
          })
          .join('')}</tr>`,
    )
    .join('')}</tbody></table></div><p class="muted small" style="margin-top:12px">Click a company to see your selling points.</p></section>`;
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
view('need', () => `<div class="page">${back('#/', 'Our products')}<h1 style="margin-top:8px">What does your customer pack?</h1><div class="need" style="margin-top:28px"><div><fieldset><legend>Kind of eggs</legend><div class="opt">${[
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
    };
    for (const f of FIELDS) if (f.label in fields) patch[f.col] = fields[f.label];
    await updateProduct(p.id, patch);
    render(true);
    notice('Saved for the whole team');
  }, errorText);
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
  confirmBox(`Delete ${C.fullName(p)}?`, 'It is removed for the whole team, with the customer questions about it. This cannot be undone.', 'Delete', async () => {
    await deleteProduct(p.id).catch((err) => {
      throw problem(errorText(err));
    });
    nav(...then);
    notice('Deleted');
  });
}

export function initProducts() {
  register({
    pickGroup: (id) => {
      group = id;
      render(true);
    },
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
