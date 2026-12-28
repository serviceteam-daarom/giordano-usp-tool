import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { state } from '../state.js';
import { productFromRow, groupFromRow, searchFromRow } from './rows.js';
import * as C from './compare.js';

const mock = JSON.parse(readFileSync(new URL('../../dev/mock-data.json', import.meta.url)));
const reset = () => Object.assign(state, { products: mock.products.map(productFromRow), groups: mock.product_groups.map(groupFromRow), searches: mock.market_searches.map(searchFromRow) });
reset();
const by = (text) => state.products.find((p) => `${p.brand} ${p.name}`.includes(text));
const attr = (own, name) => C.groupOf(own).attributes.find((a) => a.attr === name);

test('every competitor is visible, and only for the products it competes with', () => {
  const standard = by('Standard Tray');
  assert.equal(C.companies(C.rivals(standard)).length, 12);
  assert.deepEqual(C.rivals(by('XL Tray')).map((p) => p.brand), ['Hatching Time']);
  assert.equal(C.rivals(by('Piedmont')).length, 0);
  assert.equal(C.byCountry(C.rivals(standard)).at(-1)[0], '', 'unknown country goes last');
  assert.deepEqual(C.siblings(standard).map((p) => p.name), ['Jumbo 2.0 Tray']);
});

test('USPs: unique, common and missing', () => {
  const p = by('Standard Tray');
  assert.deepEqual(C.uniqueUsps(p).sort(), ['Hygiene treatment', 'Reinforced edges', 'Warranty']);
  assert.deepEqual(C.alsoClaimedBy(p, 'virgin PLASTIC').map((r) => r.brand), ['ADILAID']);
  const wash = C.missingUsps(p).find((m) => m.usp === 'Easy to wash');
  assert.deepEqual(wash.by.map((r) => r.brand).sort(), ['Kuhl', 'Medion', 'VE Plastics']);
  assert.ok(!C.missingUsps(p).some((m) => p.usps.includes(m.usp)));
});

test('who wins: numbers, features and unknown values', () => {
  const p = by('Standard Tray');
  assert.equal(C.judge(attr(p, 'Tray weight'), p, by('ECO')), 'lose');
  assert.equal(C.judge(attr(p, 'Egg size'), p, by('ECO')), 'win');
  assert.equal(C.judge(attr(p, 'Tray weight'), p, by('Medion')), 'check', 'unknown is never a win');
  assert.equal(C.judge(attr(p, 'Tray weight'), p, by('AYTAV')), 'same');
  assert.equal(C.judge(attr(p, 'Customisation'), p, by('STK-30')), 'win');
  assert.equal(C.judge(attr(p, 'UV protection'), p, by('STK-30')), 'ours');
  assert.equal(C.judge(attr(p, 'UV protection'), by('XL Tray'), by('VE Plastics')), 'theirs');
  assert.equal(C.numberIn('43–57 g', 'higher'), 57);
  assert.equal(C.numberIn('5,000 trays', 'higher'), 5000);
});

test('a value reviewed in a saved comparison goes first', () => {
  const p = by('Standard Tray');
  const eco = by('ECO');
  const d = { over: { [JSON.stringify([eco.id, 'Tray weight'])]: '200 g' } };
  assert.equal(C.judge(attr(p, 'Tray weight'), p, eco, d), 'win');
});

test('at most three selling points, honest replies, and nothing internal for customers', () => {
  for (const own of state.products.filter((p) => p.own))
    for (const rival of state.products.filter((p) => !p.own)) {
      const points = C.sellingPoints(own, rival);
      assert.ok(points.length <= 3);
      const all = JSON.stringify([points, C.objections(own, rival), C.verdict(own, rival), C.headline(own)]);
      assert.doesNotMatch(all, /undefined|null|NaN|—| - |\[object/);
      const shared = JSON.stringify(C.shareContent(own, rival, null, { showName: false }));
      assert.ok(!shared.includes(rival.brand) && !shared.includes('not the same as a no'), `${own.name} / ${rival.brand}: ${shared}`);
    }
  assert.match(C.objections(by('Standard Tray'), by('ECO'))[0].answer, /90\.7 g against our 145 g/);
});

test('a group someone made up works without code', () => {
  state.groups.push({ id: 99, name: 'Drinkers', attributes: [{ attr: 'Capacity', name: 'Capacity', unit: 'l', better: 'higher' }], claims: [] });
  const make = (id, own, v) => ({ ...structuredClone(by('Piedmont')), id, own, groupId: 99, brand: own ? 'Giordano Global' : 'Rival', name: 'D' + id, usps: own ? ['Quick to fill'] : [], extras: { Capacity: v }, competesWith: [] });
  const [a, b] = [make(901, true, '5'), make(902, false, '4 l')];
  state.products.push(a, b);
  assert.equal(C.value(a, C.groupOf(a).attributes[0]), '5 l');
  assert.match(C.verdict(a, b), /You win on 1 point/);
  assert.deepEqual(C.sellingPoints(a, b).map((p) => p.title), ['Capacity: 5 l', 'Quick to fill']);
  assert.equal(C.trayDifference(a, b, 100), null);
  reset();
});
