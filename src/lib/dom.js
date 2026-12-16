export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

// Event delegation. Markup refers to handlers by name (data-action="go"), so the
// page needs no inline JavaScript and can run under a strict CSP.
const handlers = new Map();

export function register(map) {
  for (const [name, fn] of Object.entries(map)) handlers.set(name, fn);
}

const args = (list) => (list.length ? ` data-args="${esc(JSON.stringify(list))}"` : '');

/** Click handler attributes: act('go', 2) -> data-action="go" data-args="[2]" */
export const act = (name, ...list) => `data-action="${name}"${args(list)}`;
/** Same as act, but closes the open dialog first. */
export const actClose = (name, ...list) => `${act(name, ...list)} data-close="1"`;
/** Input/change handler attributes. The handler receives (element, ...args). */
export const onInput = (name, ...list) => `data-input="${name}"${args(list)}`;
export const onChange = (name, ...list) => `data-change="${name}"${args(list)}`;

function call(name, el, event, withElementFirst) {
  const fn = handlers.get(name);
  if (!fn) return;
  const list = el.dataset.args ? JSON.parse(el.dataset.args) : [];
  return withElementFirst ? fn(el, ...list, event) : fn(...list, el, event);
}

export function bindEvents() {
  document.addEventListener('click', (event) => {
    const el = event.target.closest('[data-action]');
    if (!el || el.disabled) return;
    event.preventDefault();
    if (el.dataset.close) document.getElementById('modal')?.close();
    call(el.dataset.action, el, event, false);
  });
  document.addEventListener('input', (event) => {
    const el = event.target.closest('[data-input]');
    if (el) call(el.dataset.input, el, event, true);
  });
  document.addEventListener('change', (event) => {
    const el = event.target.closest('[data-change]');
    if (el) call(el.dataset.change, el, event, true);
  });
}
