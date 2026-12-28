// The version for a customer: choose what they see, then a link, PDF or email.
import { $, esc, act, register, onChange, onInput } from '../lib/dom.js';
import { assetUrl } from '../lib/format.js';
import { byId, canEdit } from '../state.js';
import { copyText, notice } from '../ui/modal.js';
import { setTheme } from '../ui/theme.js';
import { createShare, shareUrl, loadShare } from '../data/api.js';
import * as C from '../domain/compare.js';
import { view, href, route, run } from './shell.js';
import { back, errorText } from './common.js';

let O = { key: '', skip: [], showName: true, message: '' };
/** The choices made for this pair, also used for the email text. */
export const shareOptions = (own, rival) => (O.key === `${own}/${rival}` ? O : {});

const day = (d) => new Date(d).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const host = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const image = (p) => (p?.image ? `<img alt="" src="${esc(assetUrl(p.image))}">` : `<div style="height:120px;margin-bottom:10px;display:grid;place-items:center"><span class="noimg">${esc((p?.name ?? '?').slice(0, 2))}</span></div>`);

/** Exactly what the customer sees. `c` can come from a link, so nothing in it is trusted. */
export function paper(c) {
  const them = c.rival?.name ?? 'your current product';
  return `<div class="paper"><img src="${esc(assetUrl('img/brands/giordano.png'))}" alt="Giordano" style="width:74px;margin-bottom:22px"><h2>${esc(c.own?.name)} compared with ${esc(them)}</h2>${c.message ? `<p style="margin-top:12px;white-space:pre-line">${esc(c.message)}</p>` : ''}<div class="pp"><div>${image(c.own)}${esc(c.own?.name)}</div><div>${image(c.rival)}${esc(c.rival?.name ?? 'Your current product')}</div></div><ul>${
    (c.points ?? []).map((p) => `<li><b>${esc(p.title)}</b><p class="muted">${esc(p.why)}</p></li>`).join('') || '<li>Choose at least one point.</li>'
  }</ul><p class="muted small" style="margin-top:18px">Based on public product information${c.sources?.length ? ` from ${esc(c.sources.map(host).filter(Boolean).join(' and '))}` : ''}, ${esc(day(c.date))}.</p></div>`;
}

const pair = () => {
  const [, a, b] = route();
  return { own: byId(a), rival: byId(b) };
};
const content = () => {
  const { own, rival } = pair();
  return C.shareContent(own, rival, null, O);
};

view('share', (a, b) => {
  const { own, rival } = pair();
  if (!own?.own || !rival) return null;
  const key = `${a}/${b}`;
  if (O.key !== key) O = { key, skip: [], showName: true, message: '' };
  const points = C.sellingPoints(own, rival);
  return `<div class="page">${back(href('compare', own.id, rival.id), 'Back to selling points')}<div class="shr" style="margin-top:12px"><div class="noprint"><h1>Share with customer</h1><p class="muted" style="margin:12px 0 24px">Choose what your customer sees. Your replies to objections always stay out.</p>
${points.map((p) => `<label class="chk"><input type="checkbox" ${O.skip.includes(p.key) ? '' : 'checked'} ${onChange('sharePoint', p.key)}>${esc(p.title)}</label>`).join('')}<label class="chk" style="border-bottom:1px solid var(--line)"><input type="checkbox" ${O.showName ? 'checked' : ''} ${onChange('shareName')}>Show the name of the competitor</label>
<label style="display:block;margin:22px 0">Personal message, optional<textarea class="in" rows="3" maxlength="1000" placeholder="For example: as discussed at the fair" ${onInput('shareMessage')}>${esc(O.message)}</textarea></label>
<div class="stack" style="gap:12px">${canEdit() ? `<button class="primary" ${act('shareLink')}>Create link</button>` : ''}<button class="btn" ${act('print')}>Print or save as PDF</button><button class="txt" style="justify-content:center" ${act('shareMail')}>Copy as email</button></div><p class="muted small" style="margin-top:14px">Anyone with the link can open it, without an account. It works for 90 days. You can stop it under Comparisons.</p></div>
<div><p class="muted small noprint" style="margin-bottom:10px">This is what your customer sees</p><div id="paper">${paper(content())}</div></div></div></div>`;
});

/** Page behind ?share=<id>, for people without an account. */
export async function openShare(id) {
  setTheme('studio');
  const root = $('#root');
  root.innerHTML = '<p class="boot">Loading…</p>';
  const c = /^[0-9a-f-]{36}$/i.test(id) ? await loadShare(id).catch(() => null) : null;
  document.title = c?.own ? `${c.own.name} • Giordano` : 'Giordano';
  root.innerHTML = c?.own
    ? `<main class="public">${paper(c)}<p class="noprint" style="text-align:center;margin-top:20px"><button class="btn" ${act('print')}>Print or save as PDF</button></p></main>`
    : '<main class="public"><h1>This link has stopped</h1><p class="muted" style="margin-top:12px">Ask your contact at Giordano for a new one.</p></main>';
}

export function initShare() {
  register({
    sharePoint: (el, key) => {
      O.skip = el.checked ? O.skip.filter((k) => k !== key) : [...O.skip, key];
      $('#paper').innerHTML = paper(content());
    },
    shareName: (el) => {
      O.showName = el.checked;
      $('#paper').innerHTML = paper(content());
    },
    shareMessage: (el) => {
      O.message = el.value;
      $('#paper').innerHTML = paper(content());
    },
    shareLink: (button) =>
      run(button, async () => {
        const c = content();
        if (!c.points.length) return notice('Choose at least one point');
        const saved = await createShare(`${c.own.name} against ${pair().rival.brand}`, c);
        await copyText(shareUrl(saved.id), 'Link copied. You can send it now.');
      }, (err) => errorText(err, 'The link could not be made.')),
    shareMail: () => {
      const { own, rival } = pair();
      copyText(C.emailText(own, rival, null, O), 'Email text copied');
    },
  });
}
