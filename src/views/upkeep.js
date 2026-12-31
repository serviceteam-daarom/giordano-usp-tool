// Keeping the library complete: what is missing, what changed on our website, versions
// of a product, and the history to go back in.
import { esc, act, register, onChange } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { state, byId, ownProducts, isAdmin, canEdit } from '../state.js';
import { confirmBox, notice } from '../ui/modal.js';
import { updateProduct, research, readSitemap, loadHistory, restoreVersion } from '../data/api.js';
import * as C from '../domain/compare.js';
import { FIELDS, base } from '../domain/attributes.js';
import { gaps, KINDS } from '../domain/gaps.js';
import { compareWithSite, SITE, SITEMAPS } from '../domain/sync.js';
import { view, href, render, run, nav } from './shell.js';
import { back, errorText, pic, problem, day } from './common.js';

// ---------------------------------------------------------------------------
// What is missing   #/gaps
// ---------------------------------------------------------------------------

const G = { kind: '', group: 0 };
view('gaps', () => {
  const all = ownProducts().filter((p) => p.status === 'active' && (!G.group || p.groupId === G.group)).map((p) => ({ p, g: gaps(p) }));
  const list = all.filter(({ g }) => (G.kind ? KINDS[G.kind][1](g) : Object.values(KINDS).some(([, test]) => test(g))));
  const say = (p, g) =>
    [
      g.photo && `<a class="txt small" href="${href(...(isAdmin() ? ['add', 'edit', p.id] : ['product', p.id, 'details']))}">No photo</a>`,
      g.competitors && `<a class="txt small" href="${href(...(canEdit() ? ['search', p.id] : ['product', p.id]))}">No competitors</a>`,
      g.important.length && `<a class="txt small" href="${href('product', p.id, 'details')}">${esc(g.important.join(', '))}</a>`,
      g.doubt.length && `<a class="txt small" href="${href('product', p.id, 'details')}">To check: ${esc(g.doubt.join(', '))}</a>`,
    ].filter(Boolean);
  return `<div class="page">${back('#/', 'Our products')}<h1 style="margin-top:8px">What is missing</h1><p class="muted" style="margin:12px 0 24px;max-width:42em">Products without a photo, competitors or an important detail. Click what is missing to fill it in.</p>
<div class="filt two2"><select class="in" aria-label="What is missing" ${onChange('gapKind')}><option value="">Everything that is missing</option>${Object.entries(KINDS).map(([k, [t, test]]) => `<option value="${k}" ${G.kind === k ? 'selected' : ''}>${t} (${all.filter(({ g }) => test(g)).length})</option>`).join('')}</select><select class="in" aria-label="Product group" ${onChange('gapGroup')}><option value="0">All product groups</option>${state.groups.map((g) => `<option value="${g.id}" ${G.group === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></div>
<p class="muted small" role="status" style="margin:18px 0 6px">${list.length} of ${C.count(all.length, 'product')}</p>
${list.map(({ p, g }) => `<div class="mis"><span class="thumb">${pic(p)}</span><div><h3><a href="${href('product', p.id, 'details')}">${esc(p.name)}</a></h3><p class="muted small">${esc(C.groupOf(p).name)}</p></div><div class="row" style="gap:2px 22px">${say(p, g).join('')}</div></div>`).join('') || '<p style="padding:20px 0">Nothing is missing here.</p>'}</div>`;
});

// ---------------------------------------------------------------------------
// Compare with our website   #/website
// ---------------------------------------------------------------------------

let W = null;
view('website', () => {
  if (!isAdmin()) return null;
  if (!W) {
    W = { busy: true };
    queueMicrotask(lookAtSite);
  }
  const top = `<div class="page">${back('#/', 'Our products')}<h1 style="margin-top:8px">Compare with our website</h1>`;
  if (W.busy) return `${top}<div class="load" style="max-width:760px"><i style="width:60%"></i></div><p class="muted" role="status">Reading the product pages on giordanoglobal.com. This takes a few seconds.</p></div>`;
  if (W.error) return `${top}<p class="error" style="margin:16px 0">${esc(W.error)}</p><button class="btn" ${act('siteAgain')}>Try again</button></div>`;
  const r = compareWithSite(ownProducts(), W.entries, W.pages);
  const part = (title, text, list, row, extra = '') => (list.length ? `<section class="s"><div class="row sp"><h2>${title} (${list.length})</h2>${extra}</div><p class="muted" style="margin:6px 0 10px">${text}</p>${list.map(row).join('')}</section>` : '');
  const line = (title, sub, buttons) => `<div class="line"><div><h3>${title}</h3><p class="muted small">${sub}</p></div><div class="row">${buttons}</div></div>`;
  const page = (url, text = 'Open the page') => `<a class="txt small" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>`;
  const name = (p) => `<a href="${href('product', p.id, 'details')}">${esc(p.name)}</a>`;
  const work = r.new.length + r.changed.length + r.moved.length + r.gone.length + r.without_photo.length + r.no_link.length;
  return `${top}<p class="muted" style="margin-top:12px;max-width:42em">${W.entries.length} product pages on giordanoglobal.com, ${C.count(ownProducts().length, 'product')} here. ${work ? 'Nothing changes until you choose it.' : 'Everything is up to date.'}</p>
${part('Photo on the website, not here', 'We copy the photo, so it stays available.', r.without_photo, ({ product: p, image }) => `<div class="mis"><span class="thumb"><img alt="" loading="lazy" referrerpolicy="no-referrer" src="${esc(image)}"></span><div><h3>${name(p)}</h3><p class="muted small">${esc(C.groupOf(p).name)}</p></div><button class="txt small" ${act('sitePhoto', p.id, image)}>Use this photo</button></div>`, `<button class="btn" ${act('sitePhotos')}>Use all ${r.without_photo.length} photos</button>`)}
${part('New on the website', 'These pages are not in Tray Studio yet.', r.new, (e) => line(esc(e.name), esc(e.url.replace(SITE, '')), `${page(e.url)}<button class="txt small" ${act('siteAdd', e.url)}>Add</button>`))}
${part('Changed on the website', 'The page was changed after we last compared it. Check if our details are still right.', r.changed, ({ product: p, on }) => line(name(p), `Changed ${day(on)}`, `${page(p.url)}<button class="txt small" ${act('siteSeen', p.id)}>Details are right</button>`))}
${part('Moved', 'The page has another address now.', r.moved, ({ product: p, url }) => line(name(p), esc(url.replace(SITE, '')), `<button class="txt small" ${act('siteMove', p.id, url)}>Use the new address</button>`))}
${part('No longer on the website', 'Do we still sell it? If not, it stays in the library but we no longer compare it.', r.gone, ({ product: p }) => line(name(p), esc(p.url.replace(SITE, '')), `${page(p.url)}<button class="txt small" ${act('siteGone', p.id)}>We no longer sell this</button>`))}
${part('Without a link', 'Add the link of the product page, so we can compare it.', r.no_link, ({ product: p }) => line(name(p), esc(C.groupOf(p).name), `<a class="txt small" href="${href('add', 'edit', p.id)}">Add the link</a>`))}</div>`;
});

async function lookAtSite() {
  try {
    const [entries, pages] = await Promise.all([readSitemap(SITEMAPS.products, `${SITE}products/`), readSitemap(SITEMAPS.pages, SITE)]);
    // An empty answer would make every product look gone.
    if (!entries.length || !pages.length) throw new Error('empty');
    W = { entries, pages };
  } catch {
    W = { error: 'The website could not be read. Try again in a minute.' };
  }
  if (location.hash.startsWith('#/website')) render();
}

const copyPhoto = async (id, url) => updateProduct(id, { image_path: (await research('image', { url })).url });

async function sitePhotos(button) {
  const list = compareWithSite(ownProducts(), W.entries, W.pages).without_photo;
  let done = 0;
  let failed = 0;
  button.disabled = true;
  const todo = [...list];
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (todo.length) {
        const { product, image } = todo.shift();
        await copyPhoto(product.id, image).then(() => done++, () => failed++);
        if (button.isConnected) button.textContent = `${done + failed} of ${list.length} done`;
      }
    }),
  );
  if (location.hash.startsWith('#/website')) render(true);
  notice(`${C.count(done, 'photo')} added${failed ? `. ${failed} could not be copied.` : ''}`);
}

// ---------------------------------------------------------------------------
// Versions of a product   #/versions/<id>
// ---------------------------------------------------------------------------

let V = null;
view('versions', (id) => {
  const p = byId(id);
  if (!p || !(isAdmin() || (canEdit() && !p.own))) return null;
  if (V?.id !== p.id) {
    const attrs = C.variantAttrs(p);
    V = { id: p.id, attrs: attrs.length ? attrs : C.groupOf(p).attributes.filter((a) => /weight|size$/i.test(a.attr)).map((a) => a.attr), rows: p.variants.length ? structuredClone(p.variants) : [{ name: '', code: '', specs: {} }, { name: '', code: '', specs: {} }] };
  }
  const label = (k) => C.groupOf(p).attributes.find((a) => a.attr === k)?.name ?? k;
  const more = [...new Set([...C.groupOf(p).attributes.map((a) => a.attr), ...Object.keys(p.extras)])].filter((k) => !V.attrs.includes(k) && k !== 'Product code');
  return `<div class="page">${back(home(p), p.name)}<h1 style="margin-top:8px">Versions of the ${esc(p.name)}</h1><p class="muted" style="margin:12px 0 24px;max-width:42em">Only fill in what is different. An empty field uses the value of the product, shown in grey.</p>
<form id="versions" data-form>${V.rows
    .map(
      (v, i) => `<fieldset class="ver" data-row="${i}"><legend>${esc(v.name || `Version ${i + 1}`)}</legend><div class="b3" style="margin-top:0;grid-template-columns:repeat(auto-fill,minmax(min(100%,210px),1fr));gap:14px 18px"><label>Name<input class="in" data-k="name" maxlength="60" value="${esc(v.name)}" placeholder="For example: 2 doors"></label><label>Product code<input class="in" data-k="code" maxlength="40" value="${esc(v.code ?? '')}"></label>${V.attrs.map((k) => `<label>${esc(label(k))}<input class="in" data-spec="${esc(k)}" maxlength="160" value="${esc(v.specs?.[k] ?? '')}" placeholder="${esc(base(p, k) || 'Not known')}"></label>`).join('')}</div><button type="button" class="txt small" ${act('versionDrop', i)}>Remove this version</button></fieldset>`,
    )
    .join('')}
<div class="row" style="margin-top:8px"><button type="button" class="txt" ${act('versionMore')}>${icon('plus')} Add a version</button><select class="in" style="width:auto" aria-label="Add a detail that differs" ${onChange('versionAttr')}><option value="">Add a detail that differs</option>${more.map((k) => `<option value="${esc(k)}">${esc(label(k))}</option>`).join('')}</select></div>
<div class="row" style="margin-top:28px"><button class="primary">Save versions</button></div></form></div>`;
});
const home = (p) => (p.own ? href('product', p.id, 'details') : href('competitor', p.id));

function keepVersions() {
  for (const el of document.querySelectorAll('#versions [data-row]')) {
    const v = V.rows[el.dataset.row];
    for (const f of el.querySelectorAll('[data-k]')) v[f.dataset.k] = f.value.trim();
    v.specs = { ...v.specs };
    for (const f of el.querySelectorAll('[data-spec]')) {
      if (f.value.trim()) v.specs[f.dataset.spec] = f.value.trim();
      else delete v.specs[f.dataset.spec];
    }
  }
}
const redraw = () => {
  render(true);
  state.dirty = true;
};

// ---------------------------------------------------------------------------
// History   #/history   #/history/products/<id>
// ---------------------------------------------------------------------------

let H = { key: null, list: null };
const COLUMNS = { image_path: 'photo', logo_path: 'logo', brand_id: 'link to the brand', source_url: 'link', usps: 'USPs', usps_not: 'USPs we do not have', extras: 'details', field_sources: 'sources', variants: 'versions', keywords: 'search words', group_id: 'product group', competes_with: 'competes with', raw_text: 'page text', field_notes: 'notes', data_origin: 'origin', source_checked_at: 'compared with website', product_ids: 'products', overrides: 'values', status: 'availability', ...Object.fromEntries(FIELDS.map((f) => [f.col, f.label.toLowerCase()])) };
const short = (v) => {
  const t = v === null || v === undefined || v === '' ? 'empty' : Array.isArray(v) ? (typeof v[0] === 'object' ? C.count(v.length, 'item') : v.join(', ') || 'empty') : String(v);
  return t.length > 90 ? `${t.slice(0, 90)}…` : t;
};

/** What changed, in words: [name, before, after]. */
export function differences(c) {
  return c.columns.flatMap((k) => {
    const a = c.before?.[k];
    const b = c.after?.[k];
    if (['raw_text', 'field_sources', 'image_path', 'logo_path', 'brand_id', 'variants', 'attributes'].includes(k)) return [[COLUMNS[k], null, null]];
    if (k === 'extras' || k === 'field_notes')
      return [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].filter((x) => JSON.stringify(a?.[x]) !== JSON.stringify(b?.[x])).map((x) => [k === 'extras' ? x : `Note on ${x}`, short(a?.[x]), short(b?.[x])]);
    if (typeof a === 'object' && a && !Array.isArray(a)) return [[COLUMNS[k] ?? k, null, null]];
    return [[COLUMNS[k] ?? k.replaceAll('_', ' '), short(a), short(b)]];
  });
}

view('history', (table, id) => {
  const key = `${table ?? ''}/${id ?? ''}`;
  if (H.key !== key) {
    H = { key, list: null };
    loadHistory(table, id).then(
      (list) => H.key === key && ((H.list = list), location.hash.startsWith('#/history') && render(true)),
      () => H.key === key && ((H.error = true), render(true)),
    );
  }
  const p = table === 'products' ? byId(id) : null;
  const verb = { insert: 'Added', update: 'Changed', delete: 'Deleted' };
  const kind = { products: 'product', product_groups: 'product group', comparisons: 'comparison', brands: 'brand' };
  return {
    html: `<div class="page step" style="margin:0 auto">${p ? back(home(p), p.name) : back('#/', 'Our products')}<h1 style="margin-top:8px">${p ? `History of the ${esc(p.name)}` : 'History of changes'}</h1><p class="muted" style="margin:12px 0 22px">Changes are for the whole team right away. Here you can go back to how it was.</p>
${H.error ? '<p class="error">The history could not be loaded.</p>' : !H.list ? '<p role="status">Loading</p>' : H.list.map((c) => {
      const diff = c.action === 'update' ? differences(c) : [];
      return `<div class="line" style="align-items:flex-start"><div><h3>${verb[c.action]}: ${esc(c.label)}</h3><p class="muted small">${esc(c.by || 'The system')}, ${new Date(c.at).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}${p ? '' : `, ${kind[c.table]}`}</p>${diff.length ? `<ul class="small" style="margin-top:6px">${diff.slice(0, 6).map(([k, a, b]) => `<li><b style="font-weight:600">${esc(k[0].toUpperCase() + k.slice(1))}</b>${a === null ? ' changed' : `: ${esc(a)} became ${esc(b)}`}</li>`).join('')}${diff.length > 6 ? `<li class="muted">And ${diff.length - 6} more</li>` : ''}</ul>` : ''}</div>${c.before && canEdit() ? `<button class="txt small" ${act('restore', c.id)}>${c.action === 'delete' ? 'Bring back' : 'Go back to before this'}</button>` : ''}</div>`;
    }).join('') || '<p>Nothing has changed since we keep the history.</p>'}</div>`,
  };
});

export function initUpkeep() {
  const own = (fn) => (id, ...rest) => {
    const button = rest.find((x) => x instanceof HTMLElement);
    return run(button, async () => {
      await fn(id, ...rest);
      render(true);
    }, errorText);
  };
  register({
    gapKind: (el) => {
      G.kind = el.value;
      render(true);
    },
    gapGroup: (el) => {
      G.group = Number(el.value);
      render(true);
    },
    siteAgain: () => {
      W = null;
      render();
    },
    sitePhotos,
    sitePhoto: (id, url, button) =>
      run(button, async () => {
        await copyPhoto(id, url).catch((err) => {
          throw problem(err.message);
        });
        render(true);
        notice('Photo added');
      }, errorText),
    siteAdd: (url) => nav('add', 'product', '', url),
    siteSeen: own((id) => updateProduct(id, { source_checked_at: new Date().toISOString() })),
    siteMove: own((id, url) => updateProduct(id, { source_url: url })),
    siteGone: own((id) => updateProduct(id, { status: 'discontinued' })),
    versionMore: () => {
      keepVersions();
      V.rows.push({ name: '', code: '', specs: {} });
      redraw();
      [...document.querySelectorAll('#versions [data-k=name]')].at(-1).focus();
    },
    versionDrop: (i) => {
      keepVersions();
      V.rows.splice(i, 1);
      redraw();
    },
    versionAttr: (el) => {
      if (!el.value) return;
      keepVersions();
      V.attrs.push(el.value);
      redraw();
    },
    restore: (id) => {
      const c = H.list.find((x) => x.id === id);
      const later = H.list.filter((x) => x.table === c.table && x.rowId === c.rowId && x.id > c.id).length;
      confirmBox(c.action === 'delete' ? `Bring back ${c.label}?` : `Go back to how ${c.label} was?`, `${later ? `The ${C.count(later, 'change')} after this one ${later === 1 ? 'is' : 'are'} undone too. ` : ''}This is for the whole team. You can undo it here in the same way.`, c.action === 'delete' ? 'Bring back' : 'Go back', async () => {
        await restoreVersion(id).catch((err) => {
          throw problem(/first version|Only an admin/.test(err.message) ? err.message : errorText(err));
        });
        H.key = null;
        render(true);
        notice('Done. The whole team sees this version now.');
      });
    },
  });
  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'versions') return;
    e.preventDefault();
    keepVersions();
    await run(e.target.querySelector('.primary'), async () => {
      const rows = V.rows.filter((v) => v.name || v.code || Object.keys(v.specs).length).map((v) => ({ name: v.name, ...(v.code ? { code: v.code } : {}), specs: v.specs }));
      if (rows.some((v) => !v.name)) throw problem('Give every version a name');
      if (new Set(rows.map((v) => v.name.toLowerCase())).size !== rows.length) throw problem('Two versions have the same name');
      if (rows.length > 20) throw problem('A product can have up to 20 versions');
      const p = await updateProduct(V.id, { variants: rows });
      delete state.versions[p.id];
      V = null;
      state.dirty = false;
      location.hash = home(p);
      notice('Versions saved');
    }, errorText);
  });
}
