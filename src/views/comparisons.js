// Selling points of one of our products against one or more competitors, and the
// comparisons the team saved.
//   #/compare/<our id>/<competitor ids, comma>/<which is active>   #/comparison/<id>/<active>
import { $, esc, act, register, onChange, onInput } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { fmt } from '../lib/format.js';
import { state, byId, canEdit } from '../state.js';
import { openBox, closeModal, notice, copyText, confirmBox } from '../ui/modal.js';
import { createComparison, updateComparison, deleteComparison, deleteShare, shareUrl } from '../data/api.js';
import * as C from '../domain/compare.js';
import { view, href, render, swap, route, run } from './shell.js';
import { brandMark, hasLogo, pic, sourceLink, errorText, problem, chosen, day } from './common.js';
import { sourceText } from '../domain/sources.js';
import { versionSelect, pickVersion } from './products.js';
import { shareOptions } from './share.js';

const ui = { all: false, eggs: 30000 };

/** The comparison on screen, saved or not: { own, rivals, rival, d, active }. */
export function current() {
  const [name, a, b, c] = route();
  let d;
  let active;
  if (name === 'comparison') {
    d = state.comparisons.find((x) => x.id === a);
    active = Number(b) || 0;
  } else {
    d = { id: null, name: '', list: [Number(a), ...String(b ?? '').split(',').map(Number)], over: {}, note: '', qty: null };
    active = Number(c) || 0;
  }
  if (!d) return null;
  const list = d.list.map(byId).filter(Boolean);
  const own = list.find((p) => p.own) ?? list[0];
  const rivals = list.filter((p) => p !== own);
  if (!own || !rivals.length) return null;
  active = Math.min(active, rivals.length - 1);
  const rival = rivals[active];
  // `own` and `rival` are the products, `us` and `them` the versions chosen on screen.
  return { own, rivals, rival, d, active, us: chosen(own), them: chosen(rival) };
}
const at = (x, active, rivals = x.rivals, own = x.own) => (x.d.id ? ['comparison', x.d.id, active] : ['compare', own.id, rivals.map((r) => r.id).join(','), active]);

const version = (p) => (p.variants.length ? `<div class="vers">${versionSelect(p, 'compareVersion')}</div>` : '');
/** Both sources below a selling point, so sales can name the number with confidence. */
const proof = (own, rival, key) => (C.groupOf(own).attributes.some((a) => a.attr === key) ? `<p class="muted small" style="margin-top:8px">Ours: ${esc(sourceText(own, key))}.${C.value(rival, { attr: key }) ? `<br>Theirs: ${esc(sourceText(rival, key))}.` : ''}</p>` : '');

function result() {
  const x = current();
  if (!x) return null;
  const { own, rivals, rival, d, us, them } = x;
  const attrs = C.groupOf(own).attributes;
  const points = C.sellingPoints(us, them, d);
  const rows = attrs.map((a) => ({ a, j: C.judge(a, us, them, d) })).filter((r) => ui.all || !['same', 'check'].includes(r.j));
  const cell = (a, p) => {
    const v = C.value(chosen(p), a, d);
    const measured = a.better === 'higher' || a.better === 'lower';
    const n = measured ? C.numberIn(v, a.better) : null;
    const max = measured ? Math.max(...[own, ...rivals].map((q) => C.numberIn(C.value(chosen(q), a, d), a.better) ?? 0)) : 0;
    return `<div class="val ${p === own ? 'me1' : 'oth'} ${p === rival ? 'act' : ''}"><span class="lab">${p === own ? 'Us' : esc(p.brand)}</span>${v ? esc(v) : `<a class="txt small" href="${p.own ? href('product', p.id, 'details') : href('competitor', p.id)}">Not known, fill in</a>`}${n !== null ? `<div class="bar"><i style="width:${(n / max) * 100}%"></i></div>` : ''}</div>`;
  };
  const other = !C.rivals(own).includes(rival) && C.ownFor(rival)[0];
  const swapButton = (mode, label) => (canEdit() || !d.id ? `<button class="txt small" ${act('swapProduct', mode)}>${label}</button>` : '');
  return `<div class="vs"><div class="page"><a class="txt" href="${href('product', own.id)}">${icon('left')} All competitors of the ${esc(own.name)}</a>${rivals.length > 1 ? `<div class="tabs">${rivals.map((r, i) => `<a href="${href(...at(x, i))}" class="${r === rival ? 'on' : ''}">Against ${esc(C.fullName(r))}</a>`).join('')}</div>` : ''}
<div class="vsg"><div class="side"><span class="ph">${pic(own)}</span><div>${hasLogo(own) ? brandMark(own) : ''}<b>${esc(own.name)}</b>${swapButton('own', 'Change')}${version(own)}</div></div><span class="v">or</span><div class="side r"><span class="ph">${pic(rival)}</span><div>${hasLogo(rival) ? brandMark(rival) : ''}<b>${esc(C.fullName(rival))}</b>${swapButton('rival', 'Change')}${version(rival)}</div></div></div>
<div class="verd"><h1>${esc(C.verdict(us, them, d))}</h1><div class="row"><a class="primary" href="${href('share', own.id, rivals.map((r) => r.id).join(','), ...(d.id ? [d.id] : []))}">Share with customer</a><button class="btn" ${act('talk')}>Conversation mode</button></div></div></div></div>
<div class="page">${other ? `<div class="note"><span><b>These products do different jobs.</b> Ours: ${esc(own.fields['Intended use'] || own.name)}. Theirs: ${esc(rival.fields['Intended use'] || 'not stated')}.</span><a class="txt" href="${href('compare', other.id, rival.id)}">Use the ${esc(other.name)}</a></div>` : ''}
<section class="s"><h2>Say this first</h2>${
    points.length
      ? `<div class="args">${points.map((p, i) => `<div class="arg"><div><h3>${esc(p.title)}</h3><p class="muted">${esc(p.why)}</p>${proof(own, rival, p.key)}</div><div class="say"><p>“${esc(p.say)}”</p><div class="row sp"><button class="txt small" ${act('copyLine', 'point', i)}>${icon('copy')} Copy</button><button class="txt small" ${act('whereFrom', p.key)}>Where is this from?</button></div></div></div>`).join('')}</div>`
      : `<p class="muted" style="margin:10px 0 14px">Fill in more details of both products to get selling points.</p><a class="btn" href="${href('competitor', rival.id)}">Fill in ${esc(rival.brand)}</a>`
  }</section>
<section class="s obj"><h2>If the customer says</h2><p class="muted" style="margin:6px 0 16px">Only visible to your team. Never in the version you share.</p>${C.objections(us, them, d)
    .map((o, i) => `<details ${i ? '' : 'open'}><summary>“${esc(o.question)}”${icon('down')}</summary><div class="a"><p>${esc(o.answer)}</p><button class="txt small" ${act('copyLine', 'reply', i)}>${icon('copy')} Copy</button></div></details>`)
    .join('')}</section>
<section class="s"><div class="row sp"><h2>Side by side</h2><label class="row" style="font-weight:500;min-height:44px;cursor:pointer"><input type="checkbox" style="width:20px;height:20px;accent-color:var(--navy)" ${ui.all ? 'checked' : ''} ${onChange('showAll')}> Also show what is equal or unknown</label></div>
<div class="cmp" style="--n:${rivals.length + 1}"><div class="cr h"><span></span><span>${hasLogo(own) ? brandMark(own, 'small') : ''}${esc(own.name)}</span>${rivals.map((r) => `<span>${hasLogo(r) ? brandMark(r, 'small') : ''}${esc(C.fullName(r))}</span>`).join('')}<span>${rivals.length > 1 ? `Against ${esc(rival.brand)}` : ''}</span></div>
${rows.map(({ a, j }) => `<div class="cr"><div>${esc(a.name)}</div>${cell(a, own)}${rivals.map((r) => cell(a, r)).join('')}<div class="st ${j}">${j === 'win' || j === 'ours' ? icon('check') : ''}${C.WORD[j]}</div></div>`).join('') || '<p style="padding:18px 0">No known differences yet.</p>'}</div>
<div class="row" style="margin-top:14px">${rivals.length < 4 && (canEdit() || !d.id) ? `<button class="txt" ${act('swapProduct', 'more')}>Add another competitor</button>` : ''}${rivals.length > 1 && (canEdit() || !d.id) ? `<button class="txt" ${act('dropRival')}>Remove ${esc(rival.brand)}</button>` : ''}${canEdit() ? `<a class="txt" href="${href('group', own.groupId)}">Change what we compare</a>` : ''}</div>
${own.fields['Eggs per tray'] && rival.fields['Eggs per tray'] ? `<div class="calc"><label>How many eggs does the customer pack?<input class="in" type="number" inputmode="numeric" min="1" max="10000000" value="${d.qty ?? ui.eggs}" ${onInput('countEggs')}></label><output id="calc">${calc(us, them, d.qty ?? ui.eggs)}</output></div>` : ''}</section>
${d.id ? `<section class="s"><h2>Note for the team</h2><p class="muted" style="margin:6px 0 12px">Never in the version you share.</p><textarea class="in" rows="3" maxlength="10000" aria-label="Note for the team" ${canEdit() ? onChange('saveNote', d.id) : 'readonly'}>${esc(d.note)}</textarea></section>` : ''}
<section class="s row">${canEdit() ? `<button class="btn" ${act('saveComparison')}>${d.id ? 'Rename comparison' : 'Save for the team'}</button>` : ''}<button class="txt" ${act('copyMail')}>Copy as email</button></section></div>`;
}
view('compare', result);
view('comparison', result);

function calc(own, rival, eggs) {
  const t = eggs > 0 ? C.trayDifference(own, rival, eggs) : null;
  if (!t) return '<p>Fill in a number to see the trays you need.</p>';
  const kg = (n) => (n === null ? 'weight not known' : `${fmt(Math.round(n * 10) / 10)} kg empty`);
  const diff = t.kg === null ? '' : t.kg > 0 ? `Ours is ${fmt(Math.round(t.kg * 10) / 10)} kg lighter in total.` : t.kg < 0 ? `Ours is ${fmt(Math.round(-t.kg * 10) / 10)} kg heavier in total.` : '';
  return `<strong>${fmt(t.own.trays)} trays, ${kg(t.own.emptyKg)}</strong><p class="muted">With ${esc(rival.brand)}: ${fmt(t.rival.trays)} trays, ${kg(t.rival.emptyKg)}. ${diff}</p>`;
}

// ---------------------------------------------------------------------------
// Saved comparisons and links for customers
// ---------------------------------------------------------------------------

export function savedItem(d, short) {
  const list = d.list.map(byId).filter(Boolean);
  const own = list.find((p) => p.own) ?? list[0];
  const others = list.filter((p) => p !== own);
  const to = href('comparison', d.id);
  return `<div class="li ${short ? 'one' : ''}"><span class="duo">${own ? pic(own) : ''}${others[0] ? pic(others[0]) : ''}</span><div><h3><a href="${to}">${esc(d.name)}</a></h3><p class="muted small">${esc(own?.name ?? 'Deleted product')} against ${esc(C.companies(others).map((p) => p.brand).join(' and ') || 'nobody yet')}</p></div><div class="row">${
    short || !canEdit() ? `<a class="txt" href="${to}" aria-label="Open ${esc(d.name)}"><span class="go">Open</span> ${icon('right')}</a>` : `<button class="txt" ${act('copyComparison', d.id)}>Duplicate</button><button class="txt" ${act('removeComparison', d.id)}>Delete</button>`
  }</div></div>`;
}

/** How often a customer opened a link. Colleagues who are signed in do not count. */
function opened(id) {
  const list = state.opens.filter((o) => o.share_id === id);
  if (!list.length) return 'Not opened yet';
  const last = new Date(list[0].opened_at);
  return `<b style="font-weight:600">Opened ${list.length === 1 ? 'once' : `${list.length} times`}</b>, ${list.length === 1 ? 'on' : 'last on'} ${last.toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`;
}

view('comparisons', () => {
  const links = state.shares.filter((s) => new Date(s.expires) > new Date());
  return `<div class="page"><div class="head"><div><h1>Comparisons</h1><p class="muted" style="margin-top:8px">Saved for the whole team.</p></div><a class="primary" href="#/">New comparison</a></div>${state.comparisons.map((d) => savedItem(d)).join('') || '<p>No comparisons yet. Start with one of our products.</p>'}
${links.length ? `<section class="s"><h2>Links you shared with customers</h2><p class="muted" style="margin:6px 0 10px">Anyone with the link can open it. A link stops by itself after 90 days. ${C.count(state.shares.filter((s) => s.created.slice(0, 7) === new Date().toISOString().slice(0, 7)).length, 'link')} made this month.</p>${links
    .map((s) => `<div class="line"><div><h3>${esc(s.title)}</h3><p class="small">${opened(s.id)}</p><p class="muted small">Made ${day(s.created)}, works until ${day(s.expires)}</p></div><div class="row"><button class="txt" ${act('copyShare', s.id)}>Copy link</button>${canEdit() ? `<button class="txt" ${act('stopShare', s.id)}>Stop link</button>` : ''}</div></div>`)
    .join('')}</section>` : ''}</div>`;
});

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function swapProduct(mode) {
  const { own, rivals } = current();
  const list = state.products.filter((p) => p.groupId === own.groupId && p.own === (mode === 'own') && p !== own && !rivals.includes(p));
  const fits = C.rivals(own);
  if (mode !== 'own') list.sort((a, b) => fits.includes(b) - fits.includes(a));
  openBox(
    { own: 'Choose another product', rival: 'Choose another competitor', more: 'Add a competitor' }[mode],
    `<div class="picks" style="grid-template-columns:repeat(2,minmax(0,1fr))">${list.map((p) => `<button class="pick" ${act('swapTo', mode, p.id)}><span class="ph">${pic(p)}</span><span class="tx">${hasLogo(p) ? brandMark(p, 'small') : ''}<b>${esc(p.own ? p.name : p.brand)}</b><span class="muted small">${esc(p.own ? (p.fields['Intended use'] ?? '') : p.name)}</span></span></button>`).join('') || '<p>No others in the library.</p>'}</div>${mode !== 'own' && canEdit() ? `<a class="txt" style="margin-top:14px" href="${href('add', 'competitor', own.id)}">Not in the list? Look it up</a>` : ''}`,
  );
}

async function change(x, own, rivals, active) {
  closeModal();
  if (!x.d.id) return swap(...at(x, active, rivals, own));
  try {
    await updateComparison(x.d.id, { product_ids: [own.id, ...rivals.map((r) => r.id)] });
    swap(...at(x, active));
  } catch (err) {
    notice(errorText(err));
  }
}

function swapTo(mode, id) {
  const x = current();
  const p = byId(id);
  if (mode === 'own') return change(x, p, x.rivals, x.active);
  const rivals = [...x.rivals];
  if (mode === 'rival') rivals[x.active] = p;
  else rivals.push(p);
  change(x, x.own, rivals, mode === 'rival' ? x.active : rivals.length - 1);
}

function whereFrom(key) {
  const { own, rival, d } = current();
  const a = C.groupOf(own).attributes.find((y) => y.attr === key);
  openBox(
    esc(a?.name ?? key),
    [own, rival]
      .map((p) => {
        const text = a ? C.value(chosen(p), a, d) || 'Not mentioned' : p.usps.includes(key) ? 'Claimed on the product page' : 'Not mentioned';
        return `<div class="line"><div><h3>${esc(C.fullName(p))}</h3><p>${esc(text)}</p><p class="muted small">Source: ${sourceLink(p)}</p>${a ? `<p class="muted small">${esc(sourceText(p, key))}</p>` : ''}${p.sources?.[key]?.note || p.notes?.[key] ? `<p class="muted small">${esc(p.sources?.[key]?.note || p.notes[key])}</p>` : ''}</div><a class="txt" href="${p.own ? href('product', p.id, 'details') : href('competitor', p.id)}">View</a></div>`;
      })
      .join(''),
  );
}

function saveComparison() {
  const { own, rivals, d } = current();
  openBox(
    d.id ? 'Rename comparison' : 'Save for the team',
    `<form><label>Name<input maxlength="48" required value="${esc(d.name || `${own.name} against ${rivals[0].brand}`.slice(0, 48))}"></label><p class="error" role="alert"></p><button class="primary">Save</button></form>`,
  );
  const form = $('#modal form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = form.querySelector('input').value.trim();
    if (!name) return;
    form.querySelector('.primary').disabled = true;
    try {
      const saved = d.id ? await updateComparison(d.id, { name }) : await createComparison(name, [own.id, ...rivals.map((r) => r.id)], { qty: ui.eggs === 30000 ? null : ui.eggs });
      closeModal();
      if (d.id) render(true);
      else swap('comparison', saved.id, current().active);
      notice('Saved for the team');
    } catch (err) {
      form.querySelector('.error').textContent = errorText(err);
      form.querySelector('.primary').disabled = false;
    }
  };
}

function talk() {
  const { us: own, them: rival, d } = current();
  const points = C.sellingPoints(own, rival, d);
  const cards = [...points.map((p) => [p.title, p.say]), ...C.objections(own, rival, d).slice(0, 3).map((o) => [`“${o.question}”`, o.answer])];
  const box = document.createElement('dialog');
  box.id = 'talk';
  box.setAttribute('aria-label', 'Conversation mode');
  box.innerHTML = `<header><span>${esc(own.name)} or ${esc(rival.brand)}</span><button class="btn" data-close-talk>Close</button></header><div class="deck" tabindex="0">${cards.map(([h, p]) => `<article><h2>${esc(h)}</h2><p>${esc(p)}</p></article>`).join('')}</div><footer><button class="sq" data-step="-1" aria-label="Previous">${icon('left')}</button><span aria-live="polite"></span><button class="sq" data-step="1" aria-label="Next">${icon('right')}</button></footer>`;
  document.body.append(box);
  const deck = box.querySelector('.deck');
  const index = () => Math.round(deck.scrollLeft / deck.clientWidth);
  const move = (n) => deck.scrollTo({ left: (index() + n) * deck.clientWidth, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  const update = () => {
    const i = index();
    box.querySelector('footer span').textContent = i < points.length ? `Selling point ${i + 1} of ${points.length}` : 'If they say';
    box.querySelector('[data-step="-1"]').disabled = i === 0;
    box.querySelector('[data-step="1"]').disabled = i === cards.length - 1;
  };
  deck.onscroll = update;
  box.onkeydown = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      move(e.key === 'ArrowRight' ? 1 : -1);
    }
  };
  box.onclick = (e) => {
    const step = e.target.closest('[data-step]');
    if (step) move(Number(step.dataset.step));
    if (e.target.closest('[data-close-talk]')) box.close();
  };
  box.onclose = () => box.remove();
  box.showModal();
  update();
  deck.focus({ preventScroll: true });
}

export function initComparisons() {
  register({
    compareVersion: (el, id) => {
      pickVersion(id, el.value);
      render(true);
    },
    showAll: (el) => {
      ui.all = el.checked;
      render(true);
    },
    countEggs: (el) => {
      ui.eggs = Math.min(Number(el.value) || 0, 1e7);
      const { us: own, them: rival } = current();
      $('#calc').innerHTML = calc(own, rival, ui.eggs);
    },
    copyLine: (kind, i) => {
      const { us: own, them: rival, d } = current();
      copyText(kind === 'point' ? C.sellingPoints(own, rival, d)[i].say : C.objections(own, rival, d)[i].answer);
    },
    whereFrom,
    swapProduct,
    swapTo,
    dropRival: () => {
      const x = current();
      change(x, x.own, x.rivals.filter((r) => r !== x.rival), 0);
    },
    saveNote: async (el, id) => {
      try {
        await updateComparison(id, { note: el.value.trim() || null });
        notice('Note saved');
      } catch (err) {
        notice(errorText(err, 'The note could not be saved.'));
      }
    },
    saveComparison,
    copyMail: () => {
      const { own, rival, d } = current();
      copyText(C.emailText(own, rival, d, shareOptions(own.id, rival.id)), 'Email text copied');
    },
    talk,
    copyComparison: (id, button) =>
      run(button, async () => {
        const d = state.comparisons.find((x) => x.id === id);
        await createComparison(`${d.name.slice(0, 43)} copy`, d.list, d);
        render(true);
        notice('Duplicated');
      }, errorText),
    removeComparison: (id) => {
      const d = state.comparisons.find((x) => x.id === id);
      confirmBox(`Delete ${d.name}?`, 'It is removed for the whole team. The products stay. You can bring it back under History of changes.', 'Delete', async () => {
        await deleteComparison(id).catch((err) => {
          throw problem(errorText(err));
        });
        render(true);
      });
    },
    copyShare: (id) => copyText(shareUrl(id), 'Link copied'),
    stopShare: (id) =>
      confirmBox('Stop this link?', 'Your customer can no longer open it. This cannot be undone.', 'Stop link', async () => {
        await deleteShare(id).catch((err) => {
          throw problem(errorText(err));
        });
        render(true);
      }),
  });
}
