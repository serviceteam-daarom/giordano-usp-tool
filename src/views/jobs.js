// Searches run on the server. This keeps the screen up to date while they do.
import { $, esc } from '../lib/dom.js';
import { state, byId, canEdit } from '../state.js';
import { reloadSearches, research } from '../data/api.js';
import { count } from '../domain/compare.js';
import { notice, modal } from '../ui/modal.js';
import { render, route, href } from './shell.js';

const EVERY = 5000;
const STALE = 4 * 60 * 1000;
export const running = () => state.jobs.filter((j) => j.status === 'running');
const stuck = (j) => Date.now() - new Date(j.updated) > STALE;

/** Line below the menu, on every page. */
export function jobLine() {
  const j = running()[0];
  if (!j) return '';
  return `<div class="status"><div class="page between" role="status"><span>Looking for competitors of the ${esc(byId(j.productId)?.name ?? 'product')}, ${j.results.length} of ${count(j.countries.length, 'place')} done. You can keep working.</span><a class="txt small" href="${href('search', j.productId)}">View</a></div></div>`;
}
const show = () => $('#jobs') && ($('#jobs').innerHTML = jobLine());

let timer = null;
const revived = new Set();
export function watchJobs() {
  clearTimeout(timer);
  if (!state.logged || !running().length) return;
  timer = setTimeout(async () => {
    const before = running().map((j) => j.id);
    try {
      // The server stops a call that takes too long: then pick up where it was.
      for (const j of running().filter(stuck))
        if (canEdit() && !revived.has(j.id + j.updated)) {
          revived.add(j.id + j.updated);
          await research('search_step', { job_id: j.id, resume: true });
        }
      const changed = await reloadSearches();
      show();
      for (const id of before) {
        const j = state.jobs.find((x) => x.id === id);
        if (j && j.status !== 'running') {
          const n = j.results.reduce((sum, r) => sum + (r.added ?? 0), 0);
          notice(`Search for the ${byId(j.productId)?.name} is ready. ${n ? `${count(n, 'new company')} to review.` : 'Nobody new found.'}`);
        }
      }
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '');
      if (changed && !state.dirty && !modal().open && !typing && ['search', 'found', 'product', ''].includes(route()[0])) render(true);
    } catch {
      // Offline for a moment: try again.
    }
    watchJobs();
  }, EVERY);
}
