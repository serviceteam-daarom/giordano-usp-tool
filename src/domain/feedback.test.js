import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { state } from '../state.js';
import { productFromRow, groupFromRow, searchFromRow } from './rows.js';
import * as C from './compare.js';
import { normalize, grams } from './normalize.js';
import { extract } from './attributes.js';
import { readSpecs } from './specs.js';
import { orderLoad, contents } from './load.js';
import { gaps } from './gaps.js';
import { companyProfiles, companyByName } from './companies.js';
import { compareWithSite } from './sync.js';
import { sourceOf, setSource, sourceText } from './sources.js';
import { textsOf, fixedTerms, translateContent, translationProblem } from './translate.js';

const mock = JSON.parse(readFileSync(new URL('../../dev/mock-data.json', import.meta.url)));
Object.assign(state, { products: mock.products.map(productFromRow), groups: mock.product_groups.map(groupFromRow), searches: mock.market_searches.map(searchFromRow) });
const by = (text) => state.products.find((p) => `${p.brand} ${p.name}`.includes(text));
const crates = state.groups.find((g) => g.name === 'Poultry crates');

test('kilos stay kilos', () => {
  const page = 'Piedmont Coop\nWeight\n7,82 Kg ± 3%\nSize 970 x 580 x 270 mm';
  assert.deepEqual([grams('7,82 kg'), grams('7.820 kg'), grams('7,820 g'), grams('145 g'), grams('0.145 kg'), grams('90,7 g')], [7820, 7820, 7820, 145, 145, 90.7]);
  assert.equal(normalize('Tray weight', extract('Weight: 7,82 kg', 'Tray weight')), '7820');
  assert.equal(readSpecs(page, crates)['Crate weight'], '7.82 kg');
  assert.equal(readSpecs(page, crates)['Tray weight'], undefined);
  assert.equal(readSpecs(page).Weight, '7.82 kg');
  assert.equal(readSpecs('Tray weight: 145 g', state.groups[0])['Tray weight'], '145 g');
  assert.equal(normalize('Crate weight', '7.82 kg'), '7.82 kg', 'a decimal point does not end the text');
});

test('versions have their own values and fall back to the product', () => {
  const p = { ...by('Piedmont'), variants: [{ name: '2 doors', code: 'X', specs: { 'Crate weight': '7.88 kg', Doors: '2' } }] };
  const v = C.asVariant(p, 0);
  assert.deepEqual([v.name, v.extras['Crate weight'], v.extras['Product code'], v.extras.Warranty], ['Piedmont Coop, 2 doors', '7.88 kg', 'X', p.extras.Warranty]);
  assert.equal(p.extras['Crate weight'], '7.82 kg');
  const tray = C.asVariant({ ...by('Standard Tray'), variants: [{ name: 'Light', specs: { 'Tray weight': '120 g', Footprint: '290 × 290 mm' } }] }, 0);
  assert.deepEqual([tray.fields['Tray weight'], tray.fields.Footprint], [120, '290 × 290']);
});

test('order calculator for trays and crates', () => {
  const tray = { ...by('Standard Tray') };
  const r = orderLoad(tray, { amount: 1_650_030 });
  assert.equal(r.pieces, 55001);
  assert.deepEqual(r.containers[0], { name: '20 ft container', per: 55000, number: 2, lastFilled: 1 });
  const coop = { ...by('Piedmont'), extras: { ...by('Piedmont').extras, '20 ft container': '700 pcs', 'Standard packing': '50 per pallet 1200 × 1000 × 2150 mm' } };
  const c = orderLoad(coop, { pieces: 1400 });
  assert.deepEqual([c.emptyKg, c.packs, c.containers[0].number, c.containers[0].lastFilled], [10948, { unit: 'pallet', per: 50, number: 28 }, 2, 100]);
  assert.equal(contents(coop).per, 18, 'lowest number of a range');
  assert.equal(contents({ ...coop, extras: { 'Birds per container': '16 rotisserie or 6 adult chickens' } }), null);
  assert.equal(orderLoad({ ...coop, extras: {} }, { amount: 100 }), null);
});

test('sources: fallback, change and status', () => {
  const p = { ...by('Standard Tray'), sources: { Warranty: { url: 'https://a.example/x', date: '2026-12-01', status: 'checked' } } };
  assert.equal(sourceText(p, 'Warranty'), 'a.example, 1 Dec 2026. Checked');
  assert.match(sourceText(p, 'Tray weight'), /giordanoglobal\.com.*Not checked yet/);
  assert.equal(sourceOf(p, 'Eggs per tray').note, 'Counted from the product image.');
  assert.deepEqual(setSource(p.sources, ['Warranty'], null), {});
});

test('gaps, companies and the website', () => {
  assert.deepEqual([gaps(by('Piedmont')).competitors, gaps(by('Piedmont')).photo], [true, false]);
  const kuhl = companyByName(state.products, 'KUHL');
  assert.deepEqual([kuhl.products.length, kuhl.countries], [2, ['United States']]);
  assert.equal(companyProfiles(state.products).flatMap((c) => c.products).length, state.products.filter((p) => !p.own).length);
  const own = [
    { id: 1, url: 'https://giordanoglobal.com/products/a/one/', status: 'active', createdAt: '2026-06-01', image: null },
    { id: 2, url: 'https://giordanoglobal.com/products/a/two/', status: 'active', createdAt: '2026-06-01', image: 'x' },
    { id: 3, url: 'https://giordanoglobal.com/products/old/three/', status: 'active', createdAt: '2026-06-01', image: 'x' },
    { id: 4, url: 'https://giordanoglobal.com/systems/four/', status: 'active', createdAt: '2026-06-01', image: 'x' },
    { id: 5, url: 'https://giordanoglobal.com/products/a/five', status: 'active', createdAt: '2026-06-01', checkedAt: '2026-09-01', image: 'x' },
  ];
  const e = (path, lastmod) => ({ url: `https://giordanoglobal.com/products/${path}/`, lastmod, image: 'https://i.example/p.webp' });
  const r = compareWithSite(own, [e('a/one', '2026-07-01'), e('new/three', '2026-01-01'), e('a/five', '2026-08-01'), e('a/six-pack', '2026-01-01')], [{ url: 'https://giordanoglobal.com/systems/four/' }]);
  assert.deepEqual([r.changed, r.gone, r.moved, r.without_photo].map((l) => l.map((x) => x.product.id)), [[1], [2], [3], [1]]);
  assert.deepEqual(r.new.map((x) => x.name), ['Six Pack']);
});

test('customer page: several competitors, anonymous, translated', () => {
  const own = by('Standard Tray');
  const rivals = [by('ECO'), by('STK-30')];
  const c = C.shareSet(own, rivals, null, { skip: [`${rivals[0].id}:Egg size`] });
  assert.equal(c.rivals.length, 2);
  assert.ok(!c.rivals[0].points.some((p) => /Fits eggs/.test(p.title)) && c.rivals[1].points.some((p) => /Fits eggs/.test(p.title)));
  const hidden = JSON.stringify(C.shareSet(own, rivals, null, { showNames: false }));
  assert.ok(!/EggCartons|Kuhl|current supplier/i.test(hidden) && hidden.includes('Supplier B lists'));
  assert.doesNotMatch(hidden, /undefined|NaN|nobody else|only we/i);
  const fixed = fixedTerms(state.groups[0], c);
  assert.equal(translationProblem('Fits eggs up to 64 g', 'Past eieren tot 64 g', fixed), '');
  assert.match(translationProblem('Fits eggs up to 64 g', 'Past eieren tot 46 g', fixed), /numbers/);
  assert.match(translationProblem('UV protection', 'UV-bescherming', fixed), /must keep/);
  const nl = translateContent(c, 'nl', Object.fromEntries(textsOf(c).map((t) => [t, `NL ${t}`])));
  assert.ok(nl.labels.detail === 'NL Detail' && nl.rivals[1].points[0].title.startsWith('NL ') && nl.rivals[1].name === 'Kuhl STK-30');
});

test('logos of competitors: hidden by default, and never without a name', () => {
  const own = by('Standard Tray');
  const rival = { ...by('STK-30'), brandId: 7 };
  state.brands = [{ id: 7, name: 'Kuhl', logo: 'img/kuhl.png' }];
  const logo = (options) => C.shareSet(own, [rival], null, options).rivals[0].logo;
  assert.deepEqual([logo({}), logo({ showLogos: true }), logo({ showLogos: true, showNames: false })], [null, 'img/kuhl.png', null]);
  assert.equal(C.brandOf(own), null);
  state.brands = [];
});
