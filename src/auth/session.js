import { supabase, initialLinkType } from '../data/supabase.js';
import { state } from '../state.js';
import { loadProfile, loadWorkspace, loadCredentials, setSaveErrorHandler, markSaved } from '../data/api.js';
import { renderAuth } from './auth-view.js';
import { config, domainList } from '../config.js';
import { hasAuthorizationRequest, keepAuthorizationRequest, renderConsent } from './consent.js';
import { load, render } from '../views/workspace.js';
import { closeModal, notice } from '../ui/modal.js';

/** Where Supabase sends people back to after email links. */
export const appUrl = () => location.origin + location.pathname;

export async function signIn(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (/confirm/i.test(error.message)) throw new Error('Confirm your email address first. Check your inbox for the link.');
    throw new Error('Email or password is incorrect.');
  }
}

/** Whether Google sign-in is switched on in Supabase (Authentication > Sign In / Providers). */
let google;
export function googleEnabled() {
  google ??= fetch(`${config.supabaseUrl}/auth/v1/settings`, { headers: { apikey: config.supabaseKey } })
    .then((r) => r.json())
    .then((s) => s.external?.google === true)
    .catch(() => {
      google = undefined; // try again next time
      return false;
    });
  return google;
}

/** Leaves the page for Google. The database only accepts addresses on an allowed domain. */
export async function signInWithGoogle() {
  keepAuthorizationRequest();
  const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: appUrl(), queryParams: { prompt: 'select_account' } } });
  if (error) throw new Error('Google sign-in is not available right now. Use your password.');
}

export async function requestReset(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: appUrl() });
  if (error && /rate|too many/i.test(error.message)) throw new Error('Too many attempts. Wait a few minutes and try again.');
  // Other errors are not shown, so the form does not reveal which emails have an account.
}

export async function setNewPassword(password) {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(/password/i.test(error.message) ? error.message : 'Could not save the password. Request a new link.');
}

export async function signOut() {
  await supabase.auth.signOut();
}

function resetState() {
  Object.assign(state, {
    session: null,
    profile: null,
    role: null,
    products: [],
    comparisons: [],
    questions: [],
    credentials: [],
    d: null,
    ids: [],
    undo: [],
    logged: false,
    page: 0,
  });
  state.rawCache.clear();
}

async function enterWorkspace(session) {
  if (state.logged && state.session?.user?.id === session.user.id) {
    state.session = session;
    return;
  }
  state.session = session;
  try {
    const { profile, role } = await loadProfile(session.user.id);
    if (!profile || !role) {
      renderAuth('noaccess');
      return;
    }
    state.profile = profile;
    state.role = role;
    if (hasAuthorizationRequest()) {
      renderConsent();
      return;
    }
    await loadWorkspace();
    await loadCredentials().catch(() => (state.credentials = []));
    state.logged = true;
    window.stopEgg?.();
    state.comparisons.forEach(markSaved);
    if (state.comparisons.length) load(0);
    render();
  } catch {
    renderAuth('signin', 'Could not load the workspace. Check your connection and try again.');
  }
}

/** Reads an error that Supabase put in the URL after an email link, then cleans the URL. */
function linkError() {
  const params = new URLSearchParams(location.hash.slice(1) || location.search.slice(1));
  const code = params.get('error_code') || params.get('error');
  if (!code) return '';
  history.replaceState(null, '', appUrl());
  const text = code + ' ' + params.get('error_description');
  if (/signup|not allowed|domain|sign up with|saving new user/i.test(text)) return `Use a Google account with a ${domainList()} address.`;
  if (/access_denied/.test(code) && !/expired/.test(text)) return 'Google sign-in was cancelled.';
  if (/bad_oauth|provider|unexpected_failure|server_error/.test(code)) return 'Google sign-in did not work. Try again or use your password.';
  return /expired/.test(code + params.get('error_description'))
    ? 'This link has expired. Request a new one.'
    : 'This link is not valid anymore. Sign in or request a new link.';
}

// Invite and password links first ask for a new password.
let recovering = initialLinkType === 'invite' || initialLinkType === 'recovery';
let linkScreenShown = false;
const linkScreen = initialLinkType === 'invite' ? 'welcome' : 'newpass';

export function startSession() {
  const error = linkError();
  setSaveErrorHandler(() => notice('Changes could not be saved. Check your connection.'));
  supabase.auth.onAuthStateChange((event, session) => {
    // Supabase advises not to await other Supabase calls inside this callback.
    setTimeout(() => {
      if (event === 'PASSWORD_RECOVERY') {
        recovering = true;
        if (!linkScreenShown) renderAuth(linkScreen);
        linkScreenShown = true;
        return;
      }
      if (event === 'SIGNED_OUT' || !session) {
        recovering = false;
        resetState();
        closeModal();
        renderAuth('signin', error);
        return;
      }
      if (recovering) {
        if (location.hash.includes('access_token')) history.replaceState(null, '', appUrl());
        if (!linkScreenShown) renderAuth(linkScreen);
        linkScreenShown = true;
        return;
      }
      if (location.hash.includes('access_token')) history.replaceState(null, '', appUrl());
      enterWorkspace(session);
    }, 0);
  });
}

/** Called after a new password was saved from a reset link. */
export async function finishRecovery() {
  recovering = false;
  const { data } = await supabase.auth.getSession();
  if (data.session) enterWorkspace(data.session);
  else renderAuth('signin');
}
