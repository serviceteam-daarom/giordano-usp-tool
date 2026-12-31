// Companies that AI found. Someone decides who is a real competitor.
//   #/found   #/found/<our product id>
import { $, esc, act, register } from '../lib/dom.js';
import { state, byId, canEdit } from '../state.js';
import { openBox, closeModal, notice } from '../ui/modal.js';
import { reviewSuggestion, createProduct, updateProduct } from '../data/api.js';
import * as C from '../domain/compare.js';
import { libraryHit, suggestionToProduct } from '../domain/suggestions.js';
import { view, href, render, run } from './shell.js';
import { back, claimText, sourceLink, errorText, day } from './common.js';
import { readPages } from './reading.js';
import { aiReady } from '../state.js';

const REASONS = ['Other kind of product', 'Other material', 'For use at home', 'Reseller without its own product', 'Part of the Giordano group', 'Does not exist anymore'];
const MANY = 12;

view('found', (id) => {
  const own = id ? byId(id) : null;
  if (id && !own?.own) return null;
  const mine = state.suggestions.filter((s) => (!own || s.productId === own.id) && byId(s.productId));
  const open = mine.filter((s) => s.status === 'new');
  const out = mine.filter((s) => s.status === 'rejected');
  const products = [...new Set(open.map((s) => s.productId))].map(byId);
  const edit = canEdit();
  const item = (s) => {
    const p = byId(s.productId);
    const known = libraryHit(state.products, p.groupId, s);
    return `<div class="fnd"><div><h4>${esc(s.company)}</h4><p class="muted small">${esc(s.product)}</p><p class="muted small">Source: ${sourceLink({ url: s.url })}</p></div><div><p>${esc(s.description || 'No description found.')}</p><p class="muted small">Claims: ${esc(claimText({ usps: s.claims }))}. ${Object.keys(s.specs).length} of ${C.groupOf(p).attributes.length} details found so far.${known ? ` We already know ${esc(known.brand)}.` : ''}</p></div>${edit ? `<div class="acts"><button class="btn" ${act('approve', [s.id])}>Competitor</button><button class="txt" ${act('reject', s.id)}>Not a competitor</button></div>` : ''}</div>`;
  };
  return `<div class="page">${own ? back(href('product', own.id), own.name) : back('#/', 'Our products')}<h1 style="margin-top:8px">${open.length ? `Is this a competitor?` : 'Nothing to review'}</h1><p class="muted" style="margin-top:12px;max-width:42em">${open.length ? 'AI found these companies. Open the source when you are not sure. Someone you turn down does not come back in a next search.' : 'Every company that AI found has been judged.'}</p>
${products
    .map((p) => {
      const list = open.filter((s) => s.productId === p.id);
      return `<section class="s"><div class="row sp"><h2>${own ? C.count(list.length, 'company') : `For the ${esc(p.name)}`}</h2>${edit && list.length > 1 && list.length <= MANY ? `<button class="txt" ${act('approve', list.map((s) => s.id))}>All ${list.length} are competitors</button>` : ''}</div>${C.byCountry(list)
        .map(([c, items]) => `<div class="cty" style="margin-top:20px"><h3>${esc(c || 'Country not stated')}<span>${C.count(items.length, 'company')}</span></h3>${items.map(item).join('')}</div>`)
        .join('')}</section>`;
    })
    .join('')}
${own ? `<div class="row" style="margin-top:28px"><a class="${open.length ? 'txt' : 'primary'}" href="${href('product', own.id, 'competitors')}">See all competitors</a>${edit ? `<a class="txt" href="${href('search', own.id)}">Search more countries</a>` : ''}</div>` : ''}
${out.length ? `<section class="s"><h2>Turned down before</h2>${out.map((s) => `<div class="line"><div><h3>${esc(s.company)}</h3><p>${esc(s.reason)}</p><p class="muted small">For the ${esc(byId(s.productId).name)}, found ${day(s.found)}. Source: ${sourceLink({ url: s.url })}</p></div>${edit ? `<button class="txt small" ${act('reopen', s.id)}>Judge again</button>` : ''}</div>`).join('')}</section>` : ''}</div>`;
});

async function approve(ids, button) {
  const added = [];
  await run(
    button,
    async () => {
      for (const id of ids) {
        const s = state.suggestions.find((x) => x.id === id);
        if (s.status === 'approved') continue;
        const own = byId(s.productId);
        const also = C.siblings(own).map((x) => x.id);
        const known = libraryHit(state.products, own.groupId, s);
        let product = known;
        // An empty list already means: every product in the group.
        if (known?.competesWith.length) product = await updateProduct(known.id, { competes_with: [...new Set([...known.competesWith, own.id])] });
        else if (!known) {
          product = await createProduct(suggestionToProduct(s, own, C.groupOf(own), [own.id, ...also]));
          added.push(product.id);
        }
        await reviewSuggestion(id, { status: 'approved', reason: null, library_product_id: product.id });
      }
      notice(ids.length === 1 ? 'Added as a competitor' : `${C.count(ids.length, 'competitor')} added`);
    },
    (err) => errorText(err, 'Not everyone could be added. The rest is still in the list.'),
  );
  render(true);
  if (added.length && aiReady()) readPages(added);
}

function reject(id) {
  const s = state.suggestions.find((x) => x.id === id);
  openBox(
    `Why is ${esc(s.company)} not a competitor?`,
    `<form><div>${REASONS.map((r, i) => `<label class="chk"><input type="radio" name="why" value="${esc(r)}" ${i ? '' : 'checked'}>${esc(r)}</label>`).join('')}</div><label>Something else<input name="other" maxlength="300"></label><p class="error" role="alert"></p><button class="primary">Not a competitor</button></form>`,
  );
  const form = $('#modal form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await reviewSuggestion(id, { status: 'rejected', reason: form.elements.other.value.trim() || form.elements.why.value });
      closeModal();
      render(true);
      notice(`${s.company} is left out`, () => reviewSuggestion(id, { status: 'new', reason: null }).then(() => render(true)));
    } catch (err) {
      form.querySelector('.error').textContent = errorText(err);
    }
  };
}

export function initFound() {
  register({
    approve,
    reject,
    reopen: (id, button) =>
      run(button, async () => {
        await reviewSuggestion(id, { status: 'new', reason: null });
        render(true);
      }, errorText),
  });
}
