// Suggested answers to customer questions, from saved product data only.
import { val } from './attributes.js';
import { verdict } from './compare.js';

const weight = (p) => p.fields['Tray weight'];
const hasWeight = (p) => typeof weight(p) === 'number' && Number.isFinite(weight(p));

export function response(question, ps) {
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
  if (g && a?.slug === 'jumbo-2-0-tray')
    return +g[1] <= 90 ? 'Yes. The Jumbo 2.0 fits eggs up to 90 g.' : 'No. The Jumbo 2.0 fits eggs up to 90 g. For heavier duck, goose or turkey eggs, look at the XL Tray. It holds eggs up to 160 g.';
  if (/differ|compare$|overview|best/.test(s) && ps.length >= 2) return ps.slice(1).map((r) => `${a.name} or ${r.brand} ${r.name}: ${verdict(a, r)}`).join('\n');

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
  if (!label) return 'The saved product data does not answer this. Check with the product team.';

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
