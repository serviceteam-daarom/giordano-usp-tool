import { esc, act, onInput, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { state, products, canEdit } from '../state.js';
import { openBox, notice } from '../ui/modal.js';
import { points, summary } from '../domain/insights.js';
import { persist } from './workspace.js';
import { source } from './common.js';

export function renderBrief(v) {
  const d = state.d;
  v.innerHTML = `<div class="report"><section><div class="between"><h2>Top 3 selling points</h2><button class="btn copy" ${act('copyText', 0)}>${icon(
    'copy',
  )} Copy USPs</button></div>${points()
    .map((p, i) => `<div class="point"><span class="mono">0${i + 1}</span><span>${esc(p)}</span></div>`)
    .join('')}</section><section><div class="between"><h2>Summary</h2><button class="btn copy" ${act('copyText', 1)}>${icon('copy')} Copy summary</button></div><p class="summary">${esc(
    summary(),
  )}</p></section><p class="muted">Based on saved product specifications. Features without a confirmed competitor value are not exclusive claims. Additional attributes are for your review.</p><p style="margin:14px 0">${products()
    .map(source)
    .join(' · ')}</p><label><b>Team notes</b><textarea ${canEdit() ? onInput('saveNote') : 'readonly'} maxlength="10000" placeholder="Notes for the team. They stay out of copied text.">${esc(
    d.note || '',
  )}</textarea></label></div>`;
}

async function copyText(i) {
  const t = points()
    .map((x, j) => j + 1 + '. ' + x)
    .join('\n');
  const text = [t, summary(), t + '\n\n' + summary()][i];
  try {
    await navigator.clipboard.writeText(text);
    notice('Copied to clipboard');
  } catch {
    openBox('Copy text', `<textarea readonly style="height:300px">${esc(text)}</textarea>`);
    document.querySelector('#modal textarea').select();
  }
}

export function initBrief() {
  register({
    copyText,
    saveNote: (el) => {
      state.d.note = el.value;
      persist();
    },
  });
}
