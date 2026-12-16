import { icon } from '../lib/icons.js';

// Adds the round "action dot" from the design to every button with a label.
function decorate() {
  document.querySelectorAll('button.btn,button.primary,button.dark,button.chip,button.attribute').forEach((b) => {
    if (b.querySelector('.actiondot')) return;
    const el = document.createElement('span');
    el.className = 'actiondot';
    el.setAttribute('aria-hidden', 'true');
    const svg = b.querySelector(':scope > svg');
    if (svg) el.append(svg);
    else el.innerHTML = icon(b.classList.contains('chip') ? 'plus' : 'right');
    if (b.closest('.entry')) b.append(el);
    else b.prepend(el);
  });
}

export function initDecorate() {
  new MutationObserver(decorate).observe(document.body, { childList: true, subtree: true });
}
