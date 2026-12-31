// The version for a customer: choose what they see, then a link, PDF, presentation or email.
//   #/share/<our id>/<competitor ids, comma>/<saved comparison id, optional>
import { $, esc, act, register, onChange, onInput } from '../lib/dom.js';
import { assetUrl } from '../lib/format.js';
import { state, byId, canEdit, aiReady } from '../state.js';
import { copyText, notice } from '../ui/modal.js';
import { setTheme } from '../ui/theme.js';
import { createShare, shareUrl, loadShare, research } from '../data/api.js';
import * as C from '../domain/compare.js';
import { LABELS, LANGUAGES, RTL, textsOf, fixedTerms, translateContent, translationProblem } from '../domain/translate.js';
import { view, href, route, run } from './shell.js';
import { back, chosen, errorText, problem, hasLogo } from './common.js';

let O = { key: '', skip: [], showNames: true, showLogos: false, table: true, message: '', language: 'en', done: null };
/** The choices made for this pair, also used for the email text. */
export const shareOptions = (own, rival) => ({ skip: O.skip.filter((k) => O.key.startsWith(`${own}/`) && k.startsWith(`${rival}:`)).map((k) => k.split(':').slice(1).join(':')), showName: O.showNames, message: O.message });

const month = (d) => new Date(d).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const host = (u) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
const image = (p) => (p?.image ? `<img alt="" src="${esc(assetUrl(p.image))}">` : `<div class="nopic"><span class="noimg">${esc((p?.name ?? '?').slice(0, 2))}</span></div>`);

/** Links made before versions of this page existed held one competitor. */
const upgrade = (c) => (c.v >= 2 ? c : { ...c, rivals: [{ name: c.rival?.name ?? 'Your current product', image: c.rival?.image ?? null, points: c.points ?? [] }], rows: [] });

/** Exactly what the customer sees. `c` can come from a link, so nothing in it is trusted. */
export function paper(old) {
  const c = upgrade(old);
  const t = { ...LABELS, ...c.labels };
  const many = c.rivals.length > 1;
  const points = (r) => (r.points ?? []).map((p) => `<li><b>${esc(p.title)}</b><p class="muted">${esc(p.why)}</p></li>`).join('');
  const language = /^[a-z]{2}$/.test(c.language ?? '') ? c.language : 'en';
  return `<div class="paper" lang="${language}" ${RTL.includes(language) ? 'dir="rtl"' : ''}><img src="${esc(assetUrl('img/brands/giordano.png'))}" alt="Giordano" style="width:74px;margin-bottom:22px"><h2>${esc(c.own?.name)} ${esc(t.compared)} ${esc(c.rivals.map((r) => r.name).join(', '))}</h2>${c.message ? `<p style="margin-top:12px;white-space:pre-line">${esc(c.message)}</p>` : ''}<div class="pp" style="--n:${c.rivals.length + 1}"><div>${image(c.own)}${esc(c.own?.name)}</div>${c.rivals.map((r) => `<div>${image(r)}${r.logo ? `<span class="blogo"><img alt="" src="${esc(assetUrl(r.logo))}"></span>` : ''}${esc(r.name)}</div>`).join('')}</div>${
    c.rivals.filter((r) => r.points?.length).map((r) => `${many ? `<h3 style="margin:26px 0 8px">${esc(t.against)} ${esc(r.name)}</h3>` : ''}<ul>${points(r)}</ul>`).join('') || '<ul><li>Choose at least one point.</li></ul>'
  }${c.rows?.length ? `<div class="ptable"><table><thead><tr><th>${esc(t.detail)}</th><th>${esc(c.own?.name)}</th>${c.rivals.map((r) => `<th>${esc(r.name)}</th>`).join('')}</tr></thead><tbody>${c.rows.map((r) => `<tr><th scope="row">${esc(r.name)}</th><td><b>${esc(r.own)}</b></td>${r.rivals.map((v) => `<td class="${v ? '' : 'un'}">${esc(v || t.unknown)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}<p class="muted small" style="margin-top:18px">${esc(t.based)}${c.sources?.length ? `: ${esc([...new Set(c.sources.map(host).filter(Boolean))].join(', '))}` : ''}, ${esc(language === 'en' ? month(c.date) : String(c.date).slice(0, 7))}.</p></div>`;
}

function pair() {
  const [, a, b, saved] = route();
  const own = byId(a);
  return { own, rivals: String(b ?? '').split(',').map(byId).filter(Boolean), d: saved ? (state.comparisons.find((x) => x.id === saved) ?? null) : null };
}
/** In English, or translated when that was done for exactly this content. */
function content() {
  const { own, rivals, d } = pair();
  const c = C.shareSet(chosen(own), rivals.map(chosen), d, O);
  return O.language !== 'en' && O.done ? translateContent(c, O.language, O.done) : c;
}
const untranslated = () => {
  const { own, rivals, d } = pair();
  return O.language !== 'en' && (!O.done || textsOf(C.shareSet(chosen(own), rivals.map(chosen), d, O)).some((t) => !Object.hasOwn(O.done, t)));
};
const show = () => {
  if (!$('#paper')) return;
  $('#paper').innerHTML = paper(content());
  $('#lang').innerHTML = languageHelp();
};
const languageHelp = () =>
  O.language === 'en'
    ? ''
    : !aiReady()
      ? '<p class="muted small">Translating needs an AI provider (Settings, Web search and AI). You can also ask the AI you connected to Tray Studio to make this link.</p>'
      : untranslated()
        ? `<button class="btn" ${act('shareTranslate')}>Translate to ${LANGUAGES[O.language]}</button>`
        : `<p class="muted small">Translated by AI. Names, numbers and our fixed USPs stay the same. Let someone who speaks ${LANGUAGES[O.language]} read it first.</p>`;

view('share', (a, b, saved) => {
  const { own, rivals, d } = pair();
  if (!own?.own || !rivals.length) return null;
  const key = `${a}/${b}/${saved ?? ''}`;
  if (O.key !== key) O = { key, skip: [], showNames: true, showLogos: false, table: true, message: '', language: 'en', done: null };
  return `<div class="page">${back(d ? href('comparison', d.id) : href('compare', own.id, b), 'Back to selling points')}<div class="shr" style="margin-top:12px"><div class="noprint"><h1>Share with customer</h1><p class="muted" style="margin:12px 0 24px">Choose what your customer sees. Your replies to objections always stay out.</p>
${rivals.map((r) => `${rivals.length > 1 ? `<h3 style="margin:18px 0 8px">Against ${esc(r.brand)}</h3>` : ''}${C.sellingPoints(chosen(own), chosen(r), d).map((p) => `<label class="chk"><input type="checkbox" ${O.skip.includes(`${r.id}:${p.key}`) ? '' : 'checked'} ${onChange('sharePoint', `${r.id}:${p.key}`)}>${esc(p.title)}</label>`).join('') || '<p class="muted">No selling points yet.</p>'}`).join('')}
<h3 style="margin:24px 0 8px">What else</h3><label class="chk"><input type="checkbox" ${O.table ? 'checked' : ''} ${onChange('shareOption', 'table')}><span>Table with specifications<small>Also where they are stronger</small></span></label><label class="chk"><input type="checkbox" ${O.showNames ? 'checked' : ''} ${onChange('shareOption', 'showNames')}>Names of the competitors</label><label class="chk" style="border-bottom:1px solid var(--line)"><input type="checkbox" id="logos" ${O.showLogos && O.showNames ? 'checked' : ''} ${O.showNames ? '' : 'disabled'} ${onChange('shareOption', 'showLogos')}><span>Logos of the competitors<small>${rivals.some(hasLogo) ? 'Only together with the names' : 'No logos saved for these competitors yet'}</small></span></label>
<label style="display:block;margin:22px 0">Personal message, optional<textarea class="in" rows="3" maxlength="1000" placeholder="For example: as discussed at the fair" ${onInput('shareMessage')}>${esc(O.message)}</textarea></label>
<label style="display:block;margin:0 0 12px">Language<select class="in" ${onChange('shareLanguage')}>${Object.entries(LANGUAGES).map(([k, t]) => `<option value="${k}" ${O.language === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label><div id="lang" style="margin-bottom:22px">${languageHelp()}</div>
<div class="stack" style="gap:12px">${canEdit() ? `<button class="primary" ${act('shareLink')}>Create link</button>` : ''}<button class="btn" ${act('print')}>Print or save as PDF</button><button class="btn" ${act('sharePptx')}>Download presentation</button>${rivals.length === 1 && O.language === 'en' ? `<button class="txt" style="justify-content:center" ${act('shareMail')}>Copy as email</button>` : ''}</div><p class="muted small" style="margin-top:14px">Anyone with the link can open it, without an account. It works for 90 days. Under Comparisons you see if it was opened, and you can stop it.</p></div>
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
    ? `<main class="public">${paper(c)}<p class="noprint" style="text-align:center;margin-top:20px"><button class="btn" ${act('print')}>${esc(c.labels?.print ?? LABELS.print)}</button></p></main>`
    : '<main class="public"><h1>This link has stopped</h1><p class="muted" style="margin-top:12px">Ask your contact at Giordano for a new one.</p></main>';
}

/** Content that is ready to go out, or a reason why not. */
function ready() {
  const c = content();
  if (!c.rivals.some((r) => r.points.length)) throw problem('Choose at least one point');
  if (untranslated()) throw problem(aiReady() ? `Translate it to ${LANGUAGES[O.language]} first, or choose English` : 'Choose English. Translating needs an AI provider.');
  return c;
}

export function initShare() {
  register({
    sharePoint: (el, key) => {
      O.skip = el.checked ? O.skip.filter((k) => k !== key) : [...O.skip, key];
      show();
    },
    shareOption: (el, key) => {
      O[key] = el.checked;
      if (key === 'showNames') {
        // No logo without a name: a logo gives the name away.
        if (!el.checked) O.showLogos = false;
        Object.assign($('#logos'), { disabled: !el.checked, checked: O.showLogos });
      }
      show();
    },
    shareMessage: (el) => {
      O.message = el.value;
      show();
    },
    shareLanguage: (el) => {
      O.language = el.value;
      O.done = null;
      show();
    },
    shareTranslate: (button) =>
      run(button, async () => {
        button.textContent = 'Translating';
        const { own, rivals, d } = pair();
        const c = C.shareSet(chosen(own), rivals.map(chosen), d, O);
        const fixed = fixedTerms(C.groupOf(own), c);
        const { language } = O;
        const { translations } = await research('translate', { language: LANGUAGES[language], texts: textsOf(c), fixed }).catch((err) => {
          throw problem(err.message);
        });
        // A text that lost a number or a fixed term stays English.
        const wrong = textsOf(c).filter((t) => translationProblem(t, translations[t], fixed));
        for (const t of wrong) translations[t] = t;
        if (O.language !== language) return;
        O.done = translations;
        show();
        if (wrong.length) notice(`${C.count(wrong.length, 'text')} stayed English, because a number or name changed`);
      }, errorText).finally(show),
    shareLink: (button) =>
      run(button, async () => {
        const c = ready();
        const saved = await createShare(`${c.own.name} against ${pair().rivals.map((r) => r.brand).join(', ')}`, c);
        await copyText(shareUrl(saved.id), 'Link copied. You can send it now.');
      }, (err) => errorText(err, 'The link could not be made.')),
    sharePptx: (button) =>
      run(button, async () => {
        const c = ready();
        const { downloadPresentation } = await import('../export/pptx.js');
        await downloadPresentation(c);
      }, (err) => errorText(err, 'The presentation could not be made.')),
    shareMail: () => {
      const { own, rivals } = pair();
      copyText(C.emailText(chosen(own), chosen(rivals[0]), null, shareOptions(own.id, rivals[0].id)), 'Email text copied');
    },
  });
}
