// Reads product pages one by one in the background and fills in what is still empty.
// Nothing that someone typed is overwritten.
import { $, esc } from '../lib/dom.js';
import { state, byId, aiReady } from '../state.js';
import { research, updateProduct } from '../data/api.js';
import { groupOf, missingSpecs, count, value, numberIn } from '../domain/compare.js';
import { FIELDS } from '../domain/attributes.js';
import { readingFor, pageSpecs } from '../domain/specs.js';
import { setSource } from '../domain/sources.js';
import { render, route } from './shell.js';
import { notice, modal } from '../ui/modal.js';

const patchHas = (patch, label) => FIELDS.some((f) => f.label === label && f.col in patch);

/** Database columns for everything the page adds to a product. */
export function additions(p, page) {
  const { fields, extras } = pageSpecs(page, groupOf(p));
  const patch = {};
  for (const f of FIELDS) if (fields[f.label] !== undefined && (p.fields[f.label] === null || p.fields[f.label] === '')) patch[f.col] = fields[f.label];
  const more = Object.fromEntries(Object.entries(extras).filter(([k]) => !p.extras[k]));
  if (Object.keys(more).length) patch.extras = { ...p.extras, ...more };
  // Where the new values come from. A number that differs from ours is marked, never replaced.
  const from = { url: page.url ?? p.url };
  const added = [...Object.keys(fields).filter((k) => patchHas(patch, k)), ...Object.keys(more)];
  let sources = setSource(p.sources, added, from);
  for (const a of groupOf(p).attributes) {
    const theirs = fields[a.attr] ?? extras[a.attr];
    if (added.includes(a.attr) || !['higher', 'lower'].includes(a.better) || !theirs || p.sources[a.attr]?.status === 'checked') continue;
    const [x, y] = [numberIn(value(p, a), a.better), numberIn(theirs, a.better)];
    if (x !== null && y !== null && x !== y) sources = setSource(sources, [a.attr], { ...from, status: 'conflicting', note: `The page says ${theirs}` });
  }
  if (JSON.stringify(sources) !== JSON.stringify(p.sources)) patch.field_sources = sources;
  const usps = [...new Set([...p.usps, ...(page.claims ?? [])])].slice(0, 30);
  if (usps.length > p.usps.length) patch.usps = usps;
  if (!p.country && page.country) patch.country = page.country;
  if (page.description && page.description.length > (p.description?.length ?? 0) && !p.own) patch.description = page.description;
  if (page.text && !p.raw) patch.raw_text = page.text;
  return patch;
}

const queue = [];
let busy = null;
let total = 0;

export const readingStatus = () => (busy ? `<div class="status"><div class="page" role="status">Reading the page of ${esc(busy.brand)} (${total - queue.length} of ${total}). You can keep working.</div></div>` : '');

function show() {
  const el = $('#reading');
  if (el) el.innerHTML = readingStatus();
}

/** Reads the page of these products. Returns when all are done. */
export async function readPages(ids) {
  const add = ids.filter((id) => byId(id)?.url && !queue.includes(id));
  queue.push(...add);
  total += add.length;
  if (busy || !queue.length) return;
  let filled = 0;
  let failed = 0;
  const all = total;
  while (queue.length && state.logged) {
    const p = byId(queue.shift());
    if (!p) continue;
    busy = p;
    show();
    try {
      const page = await research('details', { url: p.url, product: `${p.brand} ${p.name}`, ...readingFor(groupOf(p)) });
      const now = byId(p.id);
      if (!now) continue;
      const patch = additions(now, page);
      if (!now.image && page.images?.[0]) patch.image_path = await research('image', { url: page.images[0] }).then((r) => r.url).catch(() => null);
      if (!patch.image_path) delete patch.image_path;
      if (Object.keys(patch).length) {
        await updateProduct(p.id, patch);
        filled++;
      } else failed++;
      // Show it, unless someone is typing or reading a dialog.
      if (!state.dirty && !modal().open && ['product', 'competitors', 'competitor', ''].includes(route()[0]) && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '')) render(true);
    } catch {
      failed++;
    }
  }
  busy = null;
  total = 0;
  show();
  if (state.logged) notice(filled ? `Found more details for ${count(filled, 'product')}.${failed ? ` ${count(failed, 'page')} added nothing new.` : ''}` : `No new details found on ${count(all, 'page')}.`);
}

export const canRead = (p) => aiReady() && p.url && missingSpecs(p).length > 0;
