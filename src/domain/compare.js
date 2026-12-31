// Who competes with which Giordano product, which USPs are unique, who wins per
// specification and what to say about it. Pure functions on the loaded workspace,
// shared by the screens and the MCP server.
import { state } from '../state.js';
import { fmt } from '../lib/format.js';
import { base, fieldByLabel, overrideKey } from './attributes.js';
import { trayTotals } from './export.js';

export const BETTER = { higher: 'More is better', lower: 'Less is better', feature: 'Having it is better', info: 'Just show it' };
export const WORD = { win: 'You win', ours: 'They do not mention it', lose: 'They win', theirs: 'We do not mention it', same: 'The same', diff: 'Different', check: 'Not known' };

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const lower = (s) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
export const joinLower = (list) => list.map((k, i) => (i ? lower(k) : k)).join(', ');
export const count = (n, word) => `${n} ${n === 1 ? word : word.endsWith('y') ? word.slice(0, -1) + 'ies' : word + 's'}`;
export const fullName = (p) => (p.own ? p.name : `${p.brand} ${p.name}`);

export const groupOf = (p) => state.groups.find((g) => g.id === p.groupId) ?? { id: null, name: '', attributes: [], claims: [] };

// ---------------------------------------------------------------------------
// Competitors
// ---------------------------------------------------------------------------

/** Competitor products of a Giordano product. */
export const rivals = (own) => state.products.filter((p) => !p.own && p.status !== 'discontinued' && p.groupId === own.groupId && (!p.competesWith.length || p.competesWith.includes(own.id)));
/** Brand of a product: { id, name, logo, website, country }. */
export const brandOf = (p) => state.brands.find((b) => b.id === p?.brandId) ?? null;
/** One entry per company. */
export const companies = (list) => list.filter((p, i) => list.findIndex((x) => same(x.brand, p.brand)) === i);
export const countries = (list) => [...new Set(list.map((p) => p.country).filter(Boolean))].sort();
/** Giordano products a competitor product competes with. */
export const ownFor = (rival) => state.products.filter((p) => p.own && p.groupId === rival.groupId && (!rival.competesWith.length || rival.competesWith.includes(p.id)));

/** Our products that share competitors with this one, so they likely serve the same customer. */
export function siblings(own) {
  const mine = rivals(own);
  return state.products.filter((x) => x.own && x.id !== own.id && x.groupId === own.groupId && rivals(x).some((r) => mine.includes(r)));
}

/** Competitors grouped per country, unknown country last. */
export function byCountry(list) {
  const map = new Map();
  for (const p of list) map.set(p.country || '', [...(map.get(p.country || '') ?? []), p]);
  return [...map].sort(([a], [b]) => (a || '\uffff').localeCompare(b || '\uffff'));
}

export const searchesOf = (own) => state.searches.filter((s) => s.productId === own.id);

// ---------------------------------------------------------------------------
// USPs
// ---------------------------------------------------------------------------

const claims = (p, usp) => p.usps.some((k) => same(k, usp));
/** Companies that claim this USP too. */
export const alsoClaimedBy = (own, usp) => companies(rivals(own).filter((r) => claims(r, usp)));
export const uniqueUsps = (own) => (rivals(own).length ? own.usps.filter((k) => !alsoClaimedBy(own, k).length) : []);
/** Our USPs, the ones the fewest competitors claim first. */
export const rankedUsps = (own) => own.usps.map((usp) => ({ usp, by: alsoClaimedBy(own, usp) })).sort((a, b) => a.by.length - b.by.length);
/** What competitors claim and we do not, most used first. */
export function missingUsps(own) {
  const all = [...new Map(rivals(own).flatMap((r) => r.usps).map((k) => [k.toLowerCase(), k])).values()].filter((k) => !claims(own, k));
  return all.map((usp) => ({ usp, by: alsoClaimedBy(own, usp), answered: own.uspsNot.some((k) => same(k, usp)) })).sort((a, b) => b.by.length - a.by.length);
}

export function headline(own) {
  const list = rivals(own);
  if (!list.length) return 'No competitors yet.';
  const lands = countries(list).length;
  const unique = uniqueUsps(own).length;
  return `${count(companies(list).length, 'competitor')}${lands ? ` in ${count(lands, 'country')}` : ''}. ${unique ? `${count(unique, 'USP')} the others do not mention.` : 'Every USP is also claimed by others.'}`;
}

// ---------------------------------------------------------------------------
// Versions: "1 door" and "2 doors" have their own code, weight and size
// ---------------------------------------------------------------------------

/** The product as one of its versions. Everything that takes a product also takes this. */
export function asVariant(p, i) {
  const v = p.variants?.[i];
  if (!v) return p;
  const fields = { ...p.fields };
  const extras = { ...p.extras };
  for (const [attr, text] of Object.entries(v.specs ?? {})) {
    const f = fieldByLabel(attr);
    if (!f) extras[attr] = text;
    else if (f.number) fields[attr] = numberIn(text) ?? fields[attr];
    else fields[attr] = f.unit ? String(text).replace(f.unit, '') : text;
  }
  if (v.code) extras['Product code'] = v.code;
  return { ...p, name: `${p.name}, ${v.name}`, fields, extras, variant: i };
}
/** Details in which the versions of a product differ. */
export const variantAttrs = (p) => [...new Set((p.variants ?? []).flatMap((v) => Object.keys(v.specs ?? {})))];

// ---------------------------------------------------------------------------
// Specifications
// ---------------------------------------------------------------------------

/** Value on screen. A value reviewed in a saved comparison goes first. */
export function value(p, a, d) {
  const over = d?.over?.[overrideKey(p.id, a.attr)];
  const v = over !== undefined && over !== null ? over : base(p, a.attr);
  return v && a.unit && !fieldByLabel(a.attr)?.unit && /^[\d.,]+$/.test(v) ? `${v} ${a.unit}` : v;
}
export const known = (p) => groupOf(p).attributes.filter((a) => value(p, a)).length;
export const missingSpecs = (p) => groupOf(p).attributes.filter((a) => !value(p, a));

const NO = /^(no|none|not)\b/i;

export function numberIn(v, better) {
  const all = [...String(v ?? '').replace(/(\d),(?=\d{3}\b)/g, '$1').matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(',', '.')));
  return all.length ? (better === 'higher' ? Math.max(...all) : all[0]) : null;
}

/** Result for us on one specification: win, ours, lose, theirs, same, diff or check. */
export function judge(a, own, rival, d) {
  const x = value(own, a, d);
  const y = value(rival, a, d);
  if (a.better === 'higher' || a.better === 'lower') {
    const m = numberIn(x, a.better);
    const n = numberIn(y, a.better);
    if (m === null || n === null) return 'check';
    if (m === n) return 'same';
    return m > n === (a.better === 'higher') ? 'win' : 'lose';
  }
  if (!x && !y) return 'check';
  if (a.better === 'feature') {
    const has = (v) => !!v && !NO.test(v);
    if (has(x) && y && !has(y)) return 'win';
    if (has(y) && x && !has(x)) return 'lose';
    if (has(x) && !y) return 'ours';
    if (has(y) && !x) return 'theirs';
  }
  if (!x || !y) return 'check';
  return same(x, y) ? 'same' : 'diff';
}

export function score(own, rival, d) {
  const n = { win: 0, ours: 0, lose: 0 };
  for (const a of groupOf(own).attributes) {
    const j = judge(a, own, rival, d);
    if (j in n) n[j]++;
  }
  return n;
}

export function verdict(own, rival, d) {
  const { win, ours, lose } = score(own, rival, d);
  const they = lose ? `${rival.brand} wins on ${lose}.` : '';
  if (win) return `You win on ${count(win, 'point')}${ours ? `. ${ours} more they do not mention` : ''}. ${they || `${rival.brand} wins on none.`}`;
  if (ours) return `They do not mention ${ours} of our points. ${they || 'The rest is equal or unknown.'}`;
  if (lose) return `${rival.brand} wins on ${count(lose, 'point')}. Prepare your reply below.`;
  return 'Not enough is known to pick a winner yet.';
}

// ---------------------------------------------------------------------------
// What to say
// ---------------------------------------------------------------------------

// USPs that say the same as a specification: never used twice.
const SAME_AS = { 'UV protection': 'UV protection', Warranty: 'Warranty', 'Own colour or logo': 'Customisation', 'Virgin plastic': 'Material', 'Recycled plastic': 'Material', Stackable: 'Handling' };
const USP_LINES = {
  'Reinforced edges': 'The edges are reinforced. That keeps a full tray stable when your people lift and stack it.',
  'Hygiene treatment': 'We can add a treatment that supports your hygiene plan. How do you clean your trays now?',
  'Less egg breakage': 'Our tray is made to keep eggs from cracking. How many eggs do you lose between the farm and the packing station?',
  'Rounded edges': 'The edges are smooth and rounded, which helps protect the birds. Do you see injuries during loading now?',
  'Good air flow': 'Air moves freely through our product. How far do your loads travel?',
  Reusable: 'You use it again and again. How often do you replace what you use now?',
};
const USP_RANK = { 'Reinforced edges': 4, 'Hygiene treatment': 4.5, 'Rounded edges': 3.8, 'Good air flow': 4.2 };

/** Up to three selling points: { key, title, why, say }. */
export function sellingPoints(own, rival, d) {
  const out = [];
  const them = rival.brand;
  const add = (rank, key, title, why, say) => out.push({ rank, key, title, why, say });
  for (const a of groupOf(own).attributes) {
    const j = judge(a, own, rival, d);
    if (j !== 'win' && j !== 'ours') continue;
    const x = value(own, a, d);
    const y = value(rival, a, d);
    const diff = fmt(Math.round(Math.abs(numberIn(x, a.better) - numberIn(y, a.better)) * 100) / 100);
    if (a.attr === 'Egg size') add(1, a.attr, `Fits eggs ${/^up to/i.test(x) ? lower(x) : `of ${x}`}`, `${them} lists ${lower(y)}. That is ${diff} g less.`, `With our tray you can also pack your heavier eggs, ${lower(x)}. ${them} lists ${lower(y)}.`);
    else if (a.attr === 'Tray weight') add(diff < 10 ? 4.6 : 2, a.attr, `${diff} kg lighter per 1,000 trays`, `Ours weighs ${x}, theirs ${y}.`, `Every 1,000 empty trays weigh ${diff} kg less, so your team has less to carry and transport.`);
    else if (a.attr === 'Customisation')
      add(3, a.attr, 'In your own colour, with your logo', j === 'win' ? `${them} lists no customisation.` : `${them} does not mention customisation.`, 'We can make it in your company colour and add a logo tag, so you recognise your own products anywhere.');
    else if (a.attr === 'UV protection') add(3.5, a.attr, 'Protected against sunlight', `Our plastic is UV stabilised. ${j === 'win' ? `${them} says theirs is not.` : `${them} does not mention it, which is not the same as a no.`}`, 'Ours is UV stabilised. Did your current supplier tell you how theirs handles sunlight?');
    else if (a.attr === 'Warranty') add(5, a.attr, `${x} warranty`, `${them} does not mention a warranty.`, `You get ${x} of warranty. Ask your current supplier what they offer.`);
    else if (a.better === 'higher' || a.better === 'lower') {
      const unit = a.unit ? ` ${a.unit}` : '';
      add(2.5, a.attr, `${a.name}: ${x}`, `${them}: ${y}. A difference of ${diff}${unit}.`, `${a.name}: ours is ${x}, theirs is ${y}. What would that difference mean for you?`);
    } else add(5.5, a.attr, `${a.name}: ${x}`, y ? `${them}: ${y}.` : `${them} does not mention this.`, `Our ${own.name} offers this: ${a.name.toLowerCase()}, ${x}. ${y ? `${them} lists ${y}.` : 'Does your current product have it?'}`);
  }
  const used = new Set(out.map((o) => o.key));
  for (const usp of own.usps) {
    if (claims(rival, usp) || used.has(SAME_AS[usp]) || SAME_AS[usp]) continue;
    add(USP_RANK[usp] ?? 5.8, usp, usp, `${them} does not mention this.`, USP_LINES[usp] ?? `Our ${own.name} offers this: ${lower(usp)}. Does your current product have it?`);
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, 3).map(({ key, title, why, say }) => ({ key, title, why, say }));
}

/** Honest replies for when the competitor is stronger. Never shown to customers. */
export function objections(own, rival, d) {
  const out = [];
  const add = (question, answer) => out.push({ question, answer });
  const attrs = groupOf(own).attributes;
  const find = (attr) => attrs.find((a) => a.attr === attr);
  for (const a of attrs) {
    if (judge(a, own, rival, d) !== 'lose') continue;
    const x = value(own, a, d);
    const y = value(rival, a, d);
    if (a.attr === 'Tray weight') {
      const material = own.fields.Material ? ` is made of ${lower(own.fields.Material)}${claims(own, 'Reinforced edges') ? ' with reinforced edges' : ''},` : ' is';
      add('Their tray is lighter.', `That is right: ${y} against our ${x}. Ours${material} made for repeated handling. Ask how often they reuse a tray and where they store them.`);
    } else add(`${rival.brand} is better on ${lower(a.name)}.`, `They list ${y}, we list ${x}. Ask if this matters for this customer, then move to your strongest point.`);
  }
  if (claims(rival, 'Recycled plastic') && !claims(own, 'Recycled plastic'))
    add('We want recycled plastic.', `Be open about it: ours is made of ${lower(own.fields.Material || 'new plastic')}. Ask if recycled content is a hard requirement. If it is, check the options with the product team before you promise anything.`);
  if (claims(rival, 'Easy to wash') && !claims(own, 'Easy to wash')) add('Theirs is easy to wash.', 'Correct, they say so. Ask how they clean their products now. Confirm the washing method for ours with the product team.');
  if (claims(rival, 'Barcode, QR or RFID')) add('They can add a barcode or RFID.', 'Correct, they offer that. Ask what the customer wants to track, then check with the product team what is possible.');
  const size = find('Footprint') ?? attrs.find((a) => /size|dimension/i.test(a.name) && a.attr !== 'Egg size');
  if (size && value(own, size, d)) add(own.groupId === rival.groupId && size.attr === 'Footprint' ? 'Will your tray fit our machine?' : 'Will it fit what we use now?', `Ours is ${value(own, size, d)}. Theirs is ${value(rival, size, d) || 'not listed'}. Ask what it has to fit and check it before they order.`);
  add('What does it cost?', 'This tool has no prices. Ask for the number of pieces, the destination and the delivery date, then request a quote.');
  return out;
}

/** Trays and empty weight for a number of eggs, or null when the capacity is not known. */
export function trayDifference(own, rival, eggs) {
  const a = trayTotals(own, eggs);
  const b = trayTotals(rival, eggs);
  if (!a.trays || !b.trays) return null;
  return { own: a, rival: b, kg: a.emptyKg === null || b.emptyKg === null ? null : b.emptyKg - a.emptyKg };
}

/** What a customer gets to see. Contains only what was chosen. */
export function shareContent(own, rival, d, { skip = [], showName = true, message = '' } = {}) {
  const hide = (t) =>
    showName ? t : t.replaceAll(rival.brand, 'the current supplier').replace(/^the /, 'The ').replace(/\. the /g, '. The ');
  return {
    v: 1,
    own: { name: own.name, image: own.image },
    rival: showName ? { name: fullName(rival), image: rival.image } : null,
    message: message.trim().slice(0, 1000),
    points: sellingPoints(own, rival, d)
      .filter((p) => !skip.includes(p.key))
      .map((p) => ({ title: p.title, why: hide(p.why.replace(', which is not the same as a no', '')) })),
    sources: showName ? [own.url, rival.url].filter(Boolean) : [],
    date: new Date().toISOString().slice(0, 10),
  };
}

export function emailText(own, rival, d, options = {}) {
  const c = shareContent(own, rival, d, options);
  return `Hello,\n\n${c.message ? c.message + '\n\n' : ''}Here is how our ${own.name} compares with ${c.rival ? `the ${c.rival.name}` : 'your current product'}:\n\n${c.points
    .map((p) => `• ${p.title}`)
    .join('\n')}\n\nHow many do you need, and where should we deliver them? Then I will prepare a quote.\n\nKind regards,`;
}

/**
 * One of our products against several competitors, for a customer.
 * `skip` holds "<competitor id>:<selling point>". The table shows every known detail,
 * also where a competitor is stronger, so it stays honest.
 */
export function shareSet(own, rivals, d, { skip = [], showNames = true, showLogos = false, message = '', table = true } = {}) {
  const alias = (i) => (rivals.length > 1 ? `Supplier ${String.fromCharCode(65 + i)}` : 'Current supplier');
  const parts = rivals.map((r) => shareContent(own, r, d, { skip: skip.filter((k) => k.startsWith(`${r.id}:`)).map((k) => k.slice(String(r.id).length + 1)), showName: showNames }));
  const rows = table
    ? groupOf(own)
        .attributes.map((a) => ({ name: a.name, own: String(value(own, a, d) || ''), rivals: rivals.map((r) => String(value(r, a, d) || '')) }))
        .filter((r) => r.own && r.rivals.some(Boolean))
    : [];
  return {
    v: 2,
    own: parts[0].own,
    rivals: rivals.map((r, i) => ({ name: showNames ? fullName(r) : alias(i), image: showNames ? r.image : null, logo: showNames && showLogos ? (brandOf(r)?.logo ?? null) : null, points: parts[i].points.map((p) => (showNames || rivals.length < 2 ? p : { ...p, why: p.why.replaceAll(/the current supplier/gi, alias(i)) })) })),
    rows,
    message: message.trim().slice(0, 1000),
    sources: [...new Set(parts.flatMap((p) => p.sources))],
    date: new Date().toISOString().slice(0, 10),
  };
}
