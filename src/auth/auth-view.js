import { $, esc, act, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { assetUrl } from '../lib/format.js';
import { domainAllowed, domainList } from '../config.js';
import { brandMark } from '../views/common.js';
import { startEgg } from '../egg/egg.js';
import { signIn, signUp, requestReset, setNewPassword, signOut, finishRecovery } from './session.js';

const MIN_PASSWORD = 12;

const field = (label, attrs) => `<label>${label}<input ${attrs}></label>`;
const linkButton = (label, action, ...args) => `<button type="button" class="linkbtn" ${act(action, ...args)}>${label}</button>`;

const screens = {
  signin: () => ({
    title: 'Welcome back.',
    intro: 'Sign in to your product comparison workspace.',
    body:
      field('Work email', 'type="email" id="email" required maxlength="254" autocomplete="username" inputmode="email"') +
      field('Password', 'type="password" id="password" required maxlength="128" autocomplete="current-password"'),
    submit: 'Sign in',
    foot: `${linkButton('Create an account', 'authMode', 'signup')} · ${linkButton('Forgot password?', 'authMode', 'reset')}`,
  }),
  signup: () => ({
    title: 'Create your account.',
    intro: `For colleagues with a ${domainList()} email address.`,
    body:
      field('Full name', 'id="name" required maxlength="80" autocomplete="name"') +
      field('Work email', 'type="email" id="email" required maxlength="254" autocomplete="username" inputmode="email"') +
      field(`Password · at least ${MIN_PASSWORD} characters, letters and digits`, `type="password" id="password" required minlength="${MIN_PASSWORD}" maxlength="128" autocomplete="new-password"`) +
      field('Repeat password', `type="password" id="password2" required minlength="${MIN_PASSWORD}" maxlength="128" autocomplete="new-password"`),
    submit: 'Create account',
    foot: `Already have an account? ${linkButton('Sign in', 'authMode', 'signin')}`,
  }),
  reset: () => ({
    title: 'Reset password.',
    intro: 'We send a link to set a new password.',
    body: field('Work email', 'type="email" id="email" required maxlength="254" autocomplete="username" inputmode="email"'),
    submit: 'Send reset link',
    foot: linkButton('Back to sign in', 'authMode', 'signin'),
  }),
  newpass: () => ({
    title: 'Choose a new password.',
    intro: `Use at least ${MIN_PASSWORD} characters.`,
    body:
      field('New password', `type="password" id="password" required minlength="${MIN_PASSWORD}" maxlength="128" autocomplete="new-password"`) +
      field('Repeat password', `type="password" id="password2" required minlength="${MIN_PASSWORD}" maxlength="128" autocomplete="new-password"`),
    submit: 'Save password',
    foot: '',
  }),
  sent: (text) => ({
    title: 'Check your inbox.',
    intro: text,
    body: '',
    submit: 'Back to sign in',
    foot: 'No email? Check your spam folder or try again in a few minutes.',
  }),
  noaccess: () => ({
    title: 'No access.',
    intro: 'Your account is blocked or your email domain is not approved for this workspace. Ask an admin at daar-om.nl for access.',
    body: '',
    submit: 'Sign out',
    foot: '',
  }),
};

let mode = 'signin';

/** Shows the sign-in screen. Keeps the poster (and its egg) when only the form changes. */
export function renderAuth(next = 'signin', message = '', extra = '') {
  mode = next;
  const s = screens[next](extra);
  const root = $('#root');
  if (!root.querySelector('.login')) {
    root.innerHTML = `<div class="login"><div class="poster"><img src="${esc(assetUrl('img/giordano-white.webp'))}" alt="Giordano"><div class="mono">Product intelligence　 /　01</div><div class="stage" id="stage" tabindex="0" role="img" aria-label="Interactive egg. Drag or use arrow keys to tilt. Home resets the view."><img alt="" src="${esc(
      assetUrl('img/egg-still.webp'),
    )}"><canvas></canvas></div><div class="motion flex"><span>Drag to rotate</span><button type="button" id="motion">Ⅱ</button></div><h1>Tray<br>Studio.</h1></div><div class="entry"></div></div>`;
    startEgg();
  }
  $('.entry').innerHTML = `<form novalidate>${brandMark()}<h1>${esc(s.title)}</h1><p class="muted">${esc(s.intro)}</p>${s.body}<p class="error" role="alert">${esc(message)}</p><button class="primary">${esc(s.submit)} ${icon(
    'right',
  )}</button><small>${s.foot}</small></form>`;
  const form = $('.entry form');
  form.onsubmit = submit;
  form.querySelector('input')?.focus();
}

async function submit(e) {
  e.preventDefault();
  const form = e.currentTarget;
  const error = form.querySelector('.error');
  const button = form.querySelector('.primary');
  const value = (id) => form.querySelector('#' + id)?.value ?? '';
  const email = value('email').trim().toLowerCase();

  if (mode === 'sent') return renderAuth('signin');
  if (mode === 'noaccess') return signOut();

  if (!form.checkValidity()) {
    error.textContent = form.querySelector(':invalid')?.validationMessage || 'Check the fields above.';
    return;
  }
  if ((mode === 'signup' || mode === 'reset') && !domainAllowed(email)) {
    error.textContent = `Use your ${domainList()} email address.`;
    return;
  }
  if ((mode === 'signup' || mode === 'newpass') && value('password') !== value('password2')) {
    error.textContent = 'The passwords do not match.';
    return;
  }

  button.disabled = true;
  error.textContent = '';
  try {
    if (mode === 'signin') await signIn(email, value('password'));
    if (mode === 'signup') {
      await signUp(email, value('password'), value('name').trim());
      return renderAuth('sent', '', `If ${email} can be used, you will receive a link to confirm your account. Open it on any device to finish.`);
    }
    if (mode === 'reset') {
      await requestReset(email);
      return renderAuth('sent', '', `If an account exists for ${email}, you will receive a link to set a new password.`);
    }
    if (mode === 'newpass') {
      await setNewPassword(value('password'));
      history.replaceState(null, '', location.origin + location.pathname);
      await finishRecovery();
    }
  } catch (err) {
    error.textContent = err.message;
    button.disabled = false;
    const f = $('.entry form');
    f.classList.remove('shake');
    void f.offsetWidth;
    f.classList.add('shake');
  }
}

export function initAuthView() {
  register({ authMode: (next) => renderAuth(next) });
}
