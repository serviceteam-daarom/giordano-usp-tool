import { $, esc, act, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { assetUrl } from '../lib/format.js';
import { domainAllowed, domainList } from '../config.js';
import { setTheme } from '../ui/theme.js';
import { startEgg } from '../egg/egg.js';
import { signIn, signInWithGoogle, googleEnabled, requestReset, setNewPassword, signOut, finishRecovery } from './session.js';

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
    foot: `No account yet? Ask an admin at daar-om.nl for access.<br>${linkButton('Forgot password?', 'authMode', 'reset')}`,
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
  welcome: () => ({
    title: 'Welcome to Tray Studio.',
    intro: `Choose a password to finish your account. Use at least ${MIN_PASSWORD} characters with letters and digits.`,
    body:
      field('Password', `type="password" id="password" required minlength="${MIN_PASSWORD}" maxlength="128" autocomplete="new-password"`) +
      field('Repeat password', `type="password" id="password2" required minlength="${MIN_PASSWORD}" maxlength="128" autocomplete="new-password"`),
    submit: 'Open Tray Studio',
    foot: '',
  }),
  sent: (text) => ({
    title: 'Check your inbox.',
    intro: text,
    body: '',
    submit: 'Back to sign in',
    foot: 'No email? Check your spam folder or try again in a few minutes.',
  }),
  // The rest of this screen is filled in by consent.js.
  consent: () => ({
    title: 'Connect your AI.',
    intro: 'Loading the request…',
    body: '<div class="consent"></div>',
    submit: '',
    foot: `Changes are saved for the whole team. You can disconnect at any time in Settings.<br>${linkButton('Use a different account', 'consentSwitch')}`,
  }),
  noaccess: () => ({
    title: 'No access.',
    intro: 'Your account is blocked or your email domain is not approved for this workspace. Ask an admin at daar-om.nl for access.',
    body: '',
    submit: 'Sign out',
    foot: '',
  }),
};

const brandMark = () => `<div class="brand"><img alt="Giordano" src="${esc(assetUrl('img/brands/giordano.png'))}"><span>Tray Studio</span></div>`;

let mode = 'signin';

/** Shows the sign-in screen. Keeps the poster (and its egg) when only the form changes. */
export function renderAuth(next = 'signin', message = '', extra = '') {
  mode = next;
  setTheme('login');
  const s = screens[next](extra);
  const root = $('#root');
  if (!root.querySelector('.login')) {
    root.innerHTML = `<div class="login"><div class="poster"><img src="${esc(assetUrl('img/giordano-white.webp'))}" alt="Giordano"><div class="mono">Product intelligence　 /　01</div><div class="stage" id="stage" tabindex="0" role="img" aria-label="Interactive egg. Drag or use arrow keys to tilt. Home resets the view."><img alt="" src="${esc(
      assetUrl('img/egg-still.webp'),
    )}"><canvas></canvas></div><div class="motion flex"><span>Drag to rotate</span><button type="button" id="motion">Ⅱ</button></div><h1>Tray<br>Studio.</h1></div><div class="entry"></div></div>`;
    startEgg();
  }
  $('.entry').innerHTML = `<form novalidate>${brandMark()}<h1>${esc(s.title)}</h1><p class="muted">${esc(s.intro)}</p>${s.body}<p class="error" role="alert">${esc(message)}</p>${s.submit ? `<button class="primary">${esc(s.submit)} ${icon('right')}</button>` : ''}<small>${s.foot}</small></form>`;
  const form = $('.entry form');
  form.onsubmit = submit;
  form.querySelector('input')?.focus();
  if (next === 'signin') addGoogle(form);
}

const GOOGLE_MARK =
  '<svg aria-hidden="true" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

async function addGoogle(form) {
  if (!(await googleEnabled()) || !form.isConnected || form.querySelector('.google')) return;
  form.querySelector('small').innerHTML = `No account yet? Continue with Google with your ${esc(domainList())} address.<br>${linkButton('Forgot password?', 'authMode', 'reset')}`;
  form.querySelector('small').insertAdjacentHTML('beforebegin', `<button type="button" class="google" ${act('googleSignIn')}>${GOOGLE_MARK}<span>Continue with Google</span></button>`);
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
  if (mode === 'reset' && !domainAllowed(email)) {
    error.textContent = `Use your ${domainList()} email address.`;
    return;
  }
  if ((mode === 'newpass' || mode === 'welcome') && value('password') !== value('password2')) {
    error.textContent = 'The passwords do not match.';
    return;
  }

  button.disabled = true;
  error.textContent = '';
  try {
    if (mode === 'signin') await signIn(email, value('password'));
    if (mode === 'reset') {
      await requestReset(email);
      return renderAuth('sent', '', `If an account exists for ${email}, you will receive a link to set a new password.`);
    }
    if (mode === 'newpass' || mode === 'welcome') {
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
  register({
    authMode: (next) => renderAuth(next),
    googleSignIn: async (button) => {
      button.disabled = true;
      try {
        await signInWithGoogle();
      } catch (err) {
        $('.entry .error').textContent = err.message;
        button.disabled = false;
      }
    },
  });
  // Coming back from Google with the Back button restores this page as it was left.
  window.addEventListener('pageshow', () => $('.google')?.removeAttribute('disabled'));
}
