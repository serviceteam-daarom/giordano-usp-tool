import { $, esc, act } from '../lib/dom.js';
import { icon } from '../lib/icons.js';

export const modal = () => document.getElementById('modal');

/** Opens the dialog. `title` and `body` are HTML; escape user data before passing it in. */
export function openBox(title, body) {
  const m = modal();
  m.innerHTML = `<button class="x" aria-label="Close" ${act('closeModal')}>${icon('close')}</button><h2>${title}</h2>${body}`;
  if (!m.open) m.showModal();
}

export function closeModal() {
  if (modal().open) modal().close();
}

/** A question with a clear yes. Used before anything is deleted. */
export function confirmBox(title, text, button, run) {
  openBox(esc(title), `<p>${esc(text)}</p><p class="error" role="alert"></p><div class="row" style="margin-top:18px"><button class="primary" id="yes">${esc(button)}</button><button class="txt" ${act('closeModal')}>Cancel</button></div>`);
  $('#yes').onclick = async (e) => {
    e.target.disabled = true;
    try {
      await run();
      closeModal();
    } catch (err) {
      $('#modal .error').textContent = err.message;
      e.target.disabled = false;
    }
  };
}

let timer;
export function notice(text, undo) {
  const toast = $('#toast');
  toast.innerHTML = `<span>${esc(text)}</span>${undo ? '<button>Undo</button>' : ''}`;
  if (undo) toast.querySelector('button').onclick = () => (toast.replaceChildren(), undo());
  clearTimeout(timer);
  timer = setTimeout(() => toast.replaceChildren(), undo ? 7000 : 3200);
}

export async function copyText(text, message = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    notice(message);
  } catch {
    openBox('Copy this text', `<textarea readonly rows="8">${esc(text)}</textarea>`);
    $('#modal textarea').select();
  }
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
