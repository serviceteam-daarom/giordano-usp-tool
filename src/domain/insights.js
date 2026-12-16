// Sales arguments, summary and the simple question answering of the demo.
// Everything here is derived from saved product data only.
import { state, products, byId } from '../state.js';
import { fmt } from '../lib/format.js';
import { val, get, fieldNames } from './attributes.js';

const SMALL_EGGS = '43–57 g';
const RECYCLED = 'Recycled PP';
const NO_CUSTOM = 'No customisation';

const weight = (p) => p.fields['Tray weight'];
const eggs = (p) => p.fields['Eggs per tray'];
const hasWeight = (p) => typeof weight(p) === 'number' && Number.isFinite(weight(p));
const fullName = (p) => p.brand + ' ' + p.name;

export function response(question, ps = products()) {
  const s = question.toLowerCase();
  const a = ps[0];
  const g = s.match(/(\d{1,3})\s*(g\b|grams?)/);

  if (/duck|goose|turkey/.test(s)) return 'Giordano XL holds 20 turkey, duck or goose eggs up to 160 g per egg.';
  if (/price|cost|quote|delivery|lead time/.test(s))
    return 'Ask the supplier for a quote with tray count, destination and desired delivery date. This comparison has no live pricing or stock data.';
  if (g && a?.slug === 'standard-tray' && +g[1] >= 43 && +g[1] <= 64)
    return (
      'Standard covers small and medium eggs up to 64 g.' +
      (+g[1] > 57 ? ' This exceeds the 57 g limit in the Kuhl and ECO listings.' : ' Confirm egg shape and machine fit before purchase.')
    );
  if ((/jumbo/.test(s) || a?.slug === 'jumbo-2-0-tray') && (g || /size|limit|weight|large|above|below/.test(s)))
    return 'The Jumbo 2.0 specification says up to 90 g, while the description says over 90 g. Ask Giordano to confirm the range in writing.';
  if (/differ|compare$|overview|best/.test(s) && ps.length >= 2) return summary();

  let label = [
    [/logo|custom|colo[u]?r|brand/, 'Customisation'],
    [/light|weigh|heavy|heaviest/, 'Tray weight'],
    [/size|large|small|fit|grams|\dg|egg weight/, 'Egg size'],
    [/capacity|how many|hold|cells/, 'Eggs per tray'],
    [/plastic|material|recycl|hdpe/, 'Material'],
    [/dimension|footprint|wide|width|measure/, 'Footprint'],
    [/stack|wash|clean/, 'Handling'],
    [/uv|benefit|advantage|usp|protect/, 'Key benefit'],
  ].find(([r]) => r.test(s))?.[1];

  if (ps.length === 1 && a?.own && label === 'Customisation')
    return `Yes, we can supply the ${a.name} in different RAL colours and add an optional logo tag. What colour and quantity do you need?`;
  if (g || /egg weight/.test(s)) label = 'Egg size';
  if (!label) return 'I can’t verify that from the available product fields. Try asking about tray weight, capacity, materials or customisation.';

  const list =
    label === 'Tray weight'
      ? [...ps].sort((x, y) => (hasWeight(x) ? weight(x) : Infinity) - (hasWeight(y) ? weight(y) : Infinity))
      : ps;
  return (
    label +
    '\n' +
    list.map((p) => p.name + ' · ' + val(p, label)).join('\n') +
    (label === 'Tray weight' ? '\nListed from lightest to heaviest.' : '')
  );
}

export function points() {
  const [a, ...rest] = products();
  if (!a) return [];
  const out = [];
  const heavier = rest.filter((p) => hasWeight(p) && hasWeight(a) && weight(p) > weight(a) && eggs(p) === eggs(a));
  const limit = rest.filter((p) => p.fields['Egg size'] === SMALL_EGGS);
  const fixed = rest.filter((p) => p.fields.Customisation === NO_CUSTOM);
  const names = (l) => l.map(fullName).join(' and ');

  if (a.slug === 'standard-tray' && limit.length)
    out.push(`Standard supports eggs up to 64 g, 7 g above the stated maximum for ${names(limit)}.`);
  if (a.slug === 'xl-tray')
    out.push('XL is designed for 20 turkey, duck or goose eggs up to 160 g each. The 30-cell chicken trays serve a different use.');
  if (heavier.length) {
    const other = [...heavier].sort((x, y) => weight(y) - weight(x))[0];
    out.push(
      `For every 1,000 empty trays, ${a.name} weighs ${fmt(weight(other) - weight(a))} kg less than ${fullName(other)}. Both hold ${eggs(a)} eggs per tray.`,
    );
  }
  if (fixed.length) out.push(`Giordano offers RAL colours and an optional logo tag. The listing for ${names(fixed)} excludes customisation.`);
  else
    out.push(
      'Identify your trays by RAL colour and an optional logo tag.' +
        (rest.some((p) => p.slug === 'bypc-30-cell')
          ? ' BYPC lists custom colours without specifying a logo tag.'
          : ' Confirm logo options with the other suppliers.'),
    );
  out.push(
    a.slug === 'xl-tray'
      ? 'Flexible HDPE supports larger eggs during handling and stacking.'
      : 'UV-stabilised virgin HDPE and reinforced edges are specified for repeated handling.' +
          (rest.some((p) => p.fields.Material === RECYCLED) ? ' The selected recycled PP options use a different material.' : ''),
  );
  if (a.slug !== 'xl-tray')
    out.push('An optional Bio-Security Additive treatment is available for operations with additional hygiene requirements.');
  return out.slice(0, 3);
}

export function summary() {
  const [a, ...others] = products();
  if (!a) return '';
  const lighter = others.filter((p) => hasWeight(p) && hasWeight(a) && weight(p) < weight(a));
  return (
    `Giordano’s ${a.name} holds ${eggs(a)} eggs and weighs ${weight(a)} g empty. ` +
    (a.slug === 'jumbo-2-0-tray'
      ? 'Confirm the 90 g limit with Giordano because its published specifications conflict. '
      : a.slug === 'xl-tray'
        ? 'Choose it for larger waterfowl or turkey eggs. '
        : 'It suits small and medium eggs up to 64 g. ') +
    others.map((p) => fullName(p) + (hasWeight(p) ? ' weighs ' + weight(p) + ' g' : ' has no recorded tray weight') + '.').join(' ') +
    (lighter.length ? ' A lighter option is available if empty weight is the priority.' : '') +
    ' Giordano offers custom colours and an optional logo tag.' +
    extraSummary()
  );
}

function extraSummary() {
  const { d, ids } = state;
  const k = d.rows.find((k) => !fieldNames.includes(k) && get(ids[0], k) && ids.slice(1).some((n) => get(n, k)));
  return k
    ? ' ' + k + ' for ' + ids.filter((n) => get(n, k)).map((n) => byId(n).name + ' (' + get(n, k) + ')').join(', ') + '.'
    : '';
}
