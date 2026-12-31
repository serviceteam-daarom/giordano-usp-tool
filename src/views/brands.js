// One brand: name, logo, website and country.   #/brand/<id>
import { $, esc, act, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { safeUrl, assetUrl } from '../lib/format.js';
import { state, canEdit, isAdmin } from '../state.js';
import { notice } from '../ui/modal.js';
import { saveBrand, uploadLogo, research } from '../data/api.js';
import { count } from '../domain/compare.js';
import { ALL_COUNTRIES } from '../domain/countries.js';
import { view, href, render, run } from './shell.js';
import { back, errorText, problem } from './common.js';

let D = null;
const home = (b) => (b.own ? '#/' : href('company', b.name));

view('brand', (id) => {
  const b = state.brands.find((x) => x.id === Number(id));
  if (!b || !(isAdmin() || (canEdit() && !b.own))) return null;
  if (D?.id !== b.id) D = { ...b };
  const n = state.products.filter((p) => p.brandId === b.id).length;
  return `<div class="page step">${back(home(b), b.own ? 'Our products' : b.name)}<h1 style="margin-top:8px">${b.own ? 'Our brand' : esc(b.name)}</h1><p class="muted" style="margin:12px 0 24px">Used for ${count(n, 'product')}. Changes are for the whole team.</p>
<form id="brand" data-form class="stack"><div><h3>Logo</h3><div class="logobox">${D.logo ? `<img alt="Logo of ${esc(D.name)}" src="${esc(assetUrl(D.logo))}">` : `<span class="muted">No logo yet. We show the name.</span>`}</div>
<div class="row"><label class="btn" style="cursor:pointer">${icon('plus')} Upload<input type="file" id="logofile" accept="image/png,image/webp,image/svg+xml,.svg" hidden></label>${D.logo ? `<button type="button" class="txt" ${act('logoDrop')}>Remove logo</button>` : ''}</div>
<label style="display:block;margin-top:16px">Or paste the address of the logo<div class="ask"><input class="in" id="logourl" maxlength="1000" placeholder="https://"><button type="button" class="btn" ${act('logoUrl')}>Get logo</button></div></label><p class="muted small" style="margin-top:8px">PNG, WebP or SVG, up to 512 kB. We keep our own copy.</p></div>
<div class="b3" style="margin-top:8px;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:16px 20px"><label>Name<input class="in" name="name" maxlength="45" required value="${esc(D.name)}"></label><label>Website<input class="in" name="website" maxlength="500" placeholder="https://" value="${esc(D.website)}"></label><label>Country<input class="in" name="country" maxlength="60" list="lands" placeholder="Not known" value="${esc(D.country)}"></label></div><datalist id="lands">${ALL_COUNTRIES.map((c) => `<option value="${c}">`).join('')}</datalist>
<div class="row"><button class="primary">Save changes</button><a class="txt" href="${href('history', 'brands', b.id)}">History</a></div></form></div>`;
});

function keep() {
  const f = $('#brand').elements;
  Object.assign(D, { name: f.name.value.trim(), website: f.website.value.trim(), country: f.country.value.trim() });
}
async function use(button, get) {
  keep();
  const job = D;
  await run(button, async () => {
    const url = await get().catch((err) => {
      throw problem(err.message);
    });
    job.logo = url;
    if (D !== job || !$('#brand')) return;
    keep();
    render(true);
    state.dirty = true;
    notice('This is the new logo. Save to use it.');
  }, errorText);
}

export function initBrands() {
  register({
    logoUrl: (button) => {
      const url = $('#logourl').value.trim();
      if (!safeUrl(url)) return notice('Paste the full address, starting with https://');
      return use(button, async () => (await research('logo', { url })).url);
    },
    logoDrop: () => {
      keep();
      D.logo = null;
      render(true);
      state.dirty = true;
    },
  });
  document.addEventListener('change', (e) => {
    if (e.target.id !== 'logofile' || !e.target.files[0]) return;
    notice('Uploading logo');
    use(null, () => uploadLogo(e.target.files[0]));
  });
  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'brand') return;
    e.preventDefault();
    keep();
    await run(e.target.querySelector('.primary'), async () => {
      if (!D.name) throw problem('Fill in the name');
      if (D.website && !safeUrl(D.website)) throw problem('The website must start with https://');
      const other = state.brands.find((b) => b.id !== D.id && b.name.trim().toLowerCase() === D.name.toLowerCase());
      if (other) throw problem(`There is already a brand called ${other.name}`);
      const b = await saveBrand(D.id, { name: D.name, logo_path: D.logo, website: D.website ? safeUrl(D.website) : null, country: D.country || null });
      D = null;
      state.dirty = false;
      location.hash = home(b);
      notice('Saved for the whole team');
    }, errorText);
  });
}
