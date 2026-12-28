import { icon } from '../lib/icons.js';

// Adds the round "action dot" to the buttons on the sign-in screen.
function decorate() {
  document.querySelectorAll('.entry button.btn,.entry button.primary').forEach((b) => {
    if (b.querySelector('.actiondot')) return;
    const el = document.createElement('span');
    el.className = 'actiondot';
    el.setAttribute('aria-hidden', 'true');
    const svg = b.querySelector(':scope > svg');
    if (svg) el.append(svg);
    else el.innerHTML = icon('right');
    b.append(el);
  });
}

export function initDecorate() {
  new MutationObserver(decorate).observe(document.body, { childList: true, subtree: true });
}
