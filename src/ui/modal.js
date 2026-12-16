import { $, esc, act, actClose } from '../lib/dom.js';
import { icon } from '../lib/icons.js';

export const modal = () => document.getElementById('modal');

/** Opens the dialog. `title` and `body` are HTML; escape user data before passing it in. */
export function openBox(title, body) {
  const m = modal();
  m.innerHTML = `<div class="flex between"><h2>${title}</h2><button class="circle" aria-label="Close" ${act('closeModal')}>${icon('close')}</button></div>${body}`;
  if (!m.open) m.showModal();
}

export function closeModal() {
  if (modal().open) modal().close();
}

/** A list of options. Each option: [iconName, label, actionName, ...args] */
export function panel(title, options) {
  openBox(
    title,
    options
      .map(([ic, label, action, ...args]) => `<button class="option" ${actClose(action, ...args)}>${icon(ic)}${esc(label)}</button>`)
      .join(''),
  );
}

let timer;
export function notice(text) {
  const toast = $('#toast');
  toast.textContent = text;
  clearTimeout(timer);
  timer = setTimeout(() => (toast.textContent = ''), 2600);
}

export function initModal() {
  const m = modal();
  m.addEventListener('click', (e) => {
    if (e.target !== m) return;
    const r = m.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) m.close();
  });
  m.addEventListener('close', () => {
    if (!m.open) m.replaceChildren();
  });
}
