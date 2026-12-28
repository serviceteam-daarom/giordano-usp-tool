// Asks permission before an AI app gets access. Supabase Auth sends people here
// with ?authorization_id=... when they connect the MCP server.
import { $, esc, act, register } from '../lib/dom.js';
import { icon } from '../lib/icons.js';
import { state } from '../state.js';
import { loadAuthorization, decideAuthorization } from '../data/api.js';
import { renderAuth } from './auth-view.js';
import { signOut } from './session.js';

// Kept outside the URL, so signing in first does not lose the request.
// Signing in with Google leaves the page, so then it waits in this tab's storage.
const WAITING = 'trayStudioAuthorization';
let request = new URLSearchParams(location.search).get('authorization_id') || takeWaiting();

function takeWaiting() {
  try {
    const { id, at } = JSON.parse(sessionStorage.getItem(WAITING)) ?? {};
    sessionStorage.removeItem(WAITING);
    return Date.now() - at < 10 * 60 * 1000 ? id : null;
  } catch {
    return null;
  }
}

export function keepAuthorizationRequest() {
  try {
    if (request) sessionStorage.setItem(WAITING, JSON.stringify({ id: request, at: Date.now() }));
  } catch {
    // Storage is blocked: the person can choose Connect again in the AI app.
  }
}

let shownFor = '';
export const hasAuthorizationRequest = () => Boolean(request);

const CAN = {
  viewer: 'View products, comparisons, questions and sales briefs',
  editor: 'View, add, edit and delete comparisons, competitors and questions, and search the web',
  admin: 'View, add, edit and delete everything, including Giordano products, team members and API providers',
};
const KNOWN_HOSTS = /^(claude\.ai|claude\.com|chatgpt\.com|localhost|127\.0\.0\.1|\[::1\])$/;

/** Where the app receives access, in words people can check. */
function destination(uri) {
  try {
    const u = new URL(uri);
    if (!/^https?:$/.test(u.protocol)) return { text: `an app on this computer (${u.protocol.slice(0, -1)})`, known: false };
    const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
    return { text: local ? 'an app on this computer' : u.hostname, known: KNOWN_HOSTS.test(u.hostname) };
  } catch {
    return { text: 'an unknown address', known: false };
  }
}

function leave(url) {
  // The address comes from the app that asked for access: never run it as a script.
  if (/^(javascript|data|vbscript|blob|file):/i.test(String(url).trim())) throw new Error('unsafe address');
  location.assign(url);
}

function failed() {
  request = null;
  history.replaceState(null, '', location.pathname);
  $('.entry form').innerHTML = `<h1>Request expired.</h1><p class="muted">This connection request is no longer valid. Go back to your AI app and choose Connect again.</p><button type="button" class="primary" ${act('consentHome')}>Open Tray Studio ${icon('right')}</button>`;
}

export async function renderConsent() {
  // Supabase repeats its sign-in event when the tab gets focus; keep the screen as it is.
  if (shownFor === state.profile.id && $('.consent')) return;
  shownFor = state.profile.id;
  renderAuth('consent');
  const form = $('.entry form');
  form.onsubmit = (e) => e.preventDefault();
  let info;
  try {
    info = await loadAuthorization(request);
    if (info.redirect) return leave(info.redirect);
  } catch {
    return failed();
  }
  const name = info.client?.name || 'An AI app';
  const to = destination(info.redirectUri);
  form.querySelector('h1').textContent = `Connect ${name}?`;
  form.querySelector('.muted').textContent = `${name} wants to use Tray Studio with your account.`;
  form.querySelector('.consent').innerHTML = `<dl><dt>It can</dt><dd>${esc(CAN[state.role])}</dd><dt>Your account</dt><dd>${esc(state.profile.email)} (${esc(state.role)})</dd><dt>Access goes to</dt><dd>${esc(to.text)}</dd></dl>${
    to.known ? '' : '<p class="error">We do not know this address. Only continue if you started this connection yourself.</p>'
  }<div class="flex"><button type="button" class="primary" ${act('consentDecide', true)}>Allow access ${icon('right')}</button><button type="button" class="btn" ${act('consentDecide', false)}>Cancel</button></div>`;
}

async function decide(allow) {
  const buttons = document.querySelectorAll('.consent button');
  buttons.forEach((b) => (b.disabled = true));
  try {
    leave(await decideAuthorization(request, allow));
  } catch {
    failed();
  }
}

export function initConsent() {
  register({
    consentDecide: decide,
    consentHome: () => location.reload(),
    consentSwitch: () => signOut(),
  });
}
