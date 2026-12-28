// The sign-in screen and the tool each have their own stylesheet. Only one is active,
// so changes to the tool never change the sign-in screen.
import login from '../styles/login.css?inline';
import studio from '../styles/studio.css?inline';

const sheets = { login, studio };
let active = '';

export function setTheme(name) {
  if (active === name) return;
  active = name;
  let el = document.getElementById('theme');
  if (!el) {
    el = document.createElement('style');
    el.id = 'theme';
    document.head.append(el);
  }
  el.textContent = sheets[name];
}
