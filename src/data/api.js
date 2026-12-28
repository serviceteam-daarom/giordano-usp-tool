import { supabase } from './supabase.js';
import { config } from '../config.js';
import { state, canEdit } from '../state.js';
import { productFromRow, productToRow, comparisonFromRow, comparisonToRow, questionFromRow } from '../domain/rows.js';

function check({ data, error }) {
  if (error) throw error;
  return data;
}

// ---------------------------------------------------------------------------
// Session and profile
// ---------------------------------------------------------------------------

export async function loadProfile(userId) {
  const [profile, role] = await Promise.all([
    supabase.from('profiles').select('id,email,full_name,role,disabled').eq('id', userId).maybeSingle(),
    supabase.rpc('current_app_role'),
  ]);
  return { profile: check(profile), role: check(role) };
}

export async function updateMyName(name) {
  check(await supabase.from('profiles').update({ full_name: name || null }).eq('id', state.profile.id));
  state.profile.full_name = name || null;
}

// ---------------------------------------------------------------------------
// Workspace data
// ---------------------------------------------------------------------------

async function fetchWorkspace() {
  const [p, c, q] = await Promise.all([
    supabase.from('products').select('*').order('is_own', { ascending: false }).order('id'),
    supabase.from('comparisons').select('*').order('position').order('created_at'),
    supabase.from('questions').select('*').order('created_at', { ascending: false }),
  ]);
  return {
    products: check(p).map(productFromRow),
    comparisons: check(c).map(comparisonFromRow),
    questions: check(q).map(questionFromRow),
  };
}

export async function loadWorkspace() {
  Object.assign(state, await fetchWorkspace());
}

/**
 * Picks up changes made elsewhere: by a colleague, or by an AI through the MCP
 * server. Returns false when nothing changed or when `mayApply` says no, for
 * example because someone started typing while the data was loading.
 */
export async function reloadWorkspace(mayApply) {
  const fresh = await fetchWorkspace();
  if (pending.size || saving || !mayApply()) return false;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (same(fresh.products, state.products) && same(fresh.questions, state.questions) && same(fresh.comparisons.map(comparisonToRow), state.comparisons.map(comparisonToRow))) return false;
  Object.assign(state, fresh);
  fresh.comparisons.forEach(markSaved);
  return true;
}

// Comparisons are saved shortly after the last change, so typing a note or
// toggling a view option does not send a request per keystroke. Only columns that
// changed are sent, so a save does not undo what someone else just changed.
const pending = new Map();
const lastSaved = new Map();
let saving = 0;
let onSaveError = () => {};
export const setSaveErrorHandler = (fn) => (onSaveError = fn);

export function queueSave(d) {
  if (!canEdit() || !d?.id) return;
  const row = comparisonToRow(d);
  const snapshot = JSON.stringify(row);
  if (lastSaved.get(d.id) === snapshot) return;
  clearTimeout(pending.get(d.id));
  pending.set(
    d.id,
    setTimeout(async () => {
      pending.delete(d.id);
      const before = JSON.parse(lastSaved.get(d.id) ?? '{}');
      const patch = Object.fromEntries(Object.entries(row).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k])));
      if (!Object.keys(patch).length) return;
      saving++;
      const { error } = await supabase.from('comparisons').update(patch).eq('id', d.id);
      saving--;
      if (error) onSaveError(error);
      else lastSaved.set(d.id, snapshot);
    }, 600),
  );
}

export function markSaved(d) {
  lastSaved.set(d.id, JSON.stringify(comparisonToRow(d)));
}

export async function createComparison(d) {
  const row = check(await supabase.from('comparisons').insert(comparisonToRow(d)).select().single());
  const created = comparisonFromRow(row);
  markSaved(created);
  return created;
}

export async function deleteComparison(id) {
  check(await supabase.from('comparisons').delete().eq('id', id));
}

export async function createComparisonFrom(name, productIds, position, over = {}) {
  return createComparison({ name, list: productIds, pins: [], rows: [], hide: [], over, position });
}

export async function createProduct(p) {
  const row = check(await supabase.from('products').insert(productToRow(p)).select().single());
  return productFromRow(row);
}

export async function addQuestion(productId, question) {
  const row = check(await supabase.from('questions').insert({ product_id: productId, question }).select().single());
  return questionFromRow(row);
}

export async function updateQuestion(id, patch) {
  check(await supabase.from('questions').update(patch).eq('id', id));
}

export async function uploadProductImage(file) {
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
  if (!ext) throw new Error('Use a JPG, PNG or WebP image.');
  if (file.size > 2 * 1024 * 1024) throw new Error('Images can be at most 2 MB.');
  const path = `${crypto.randomUUID()}.${ext}`;
  check(await supabase.storage.from('product-images').upload(path, file, { contentType: file.type, upsert: false }));
  return supabase.storage.from('product-images').getPublicUrl(path).data.publicUrl;
}

// ---------------------------------------------------------------------------
// Server-side helpers (Edge Functions)
// ---------------------------------------------------------------------------

export async function readPage(url) {
  const { data, error } = await supabase.functions.invoke('read-page', { body: { url } });
  if (error || !data?.text) throw error ?? new Error('Page unavailable');
  return data.text;
}

export async function aiExtract(attribute, items) {
  const { data, error } = await supabase.functions.invoke('ai-extract', { body: { attribute, items } });
  if (error) throw error;
  return data;
}

// ---------------------------------------------------------------------------
// Admin: API keys and team
// ---------------------------------------------------------------------------

export async function loadCredentials() {
  state.credentials = check(await supabase.rpc('list_api_credentials')) ?? [];
}

export async function saveCredential({ provider, name, model, key, preferred }) {
  check(
    await supabase.rpc('admin_save_api_credential', {
      p_provider: provider,
      p_display_name: name,
      p_model: model ?? '',
      p_key: key ?? '',
      p_preferred: !!preferred,
    }),
  );
}

export async function deleteCredential(provider) {
  check(await supabase.rpc('admin_delete_api_credential', { p_provider: provider }));
}

export async function loadTeam() {
  return check(await supabase.from('profiles').select('id,email,full_name,role,disabled,created_at').order('email'));
}

export async function setUserAccess(id, role, disabled) {
  check(await supabase.rpc('admin_set_user_access', { p_user: id, p_role: role, p_disabled: disabled }));
}

async function adminUsers(body) {
  const { data, error } = await supabase.functions.invoke('admin-users', {
    body: { ...body, redirect_to: location.origin + location.pathname },
  });
  if (error) {
    let message = 'Could not create the link.';
    try {
      message = (await error.context.json()).error || message;
    } catch {
      // keep the general message
    }
    throw new Error(message);
  }
  return data;
}

export const inviteUser = (email, fullName, role) => adminUsers({ action: 'invite', email, full_name: fullName, role });
export const newSignInLink = (userId) => adminUsers({ action: 'link', user_id: userId });
export const deleteUser = (userId) => adminUsers({ action: 'delete', user_id: userId });

// Web research with Tavily (server side; the key stays in Vault).
export async function research(action, payload = {}) {
  const { data, error } = await supabase.functions.invoke('research', { body: { action, ...payload } });
  if (error) {
    let message = 'Web search is not available right now.';
    try {
      message = (await error.context.json()).error || message;
    } catch {
      // keep the general message
    }
    throw new Error(message);
  }
  return data;
}

/** Several fields from one product text in a single AI request. */
export async function aiFields(text, fields, formats = {}) {
  const { data, error } = await supabase.functions.invoke('ai-extract', { body: { fields, formats, items: [{ id: 'p', text: text.slice(0, 4000) }] } });
  if (error) throw error;
  return data?.fields ?? {};
}

// ---------------------------------------------------------------------------
// AI apps connected through the MCP server (OAuth server of Supabase Auth)
// ---------------------------------------------------------------------------

export const mcpUrl = () => `${config.supabaseUrl}/functions/v1/mcp`;

/** Either { redirect } when access was given before, or { client, redirectUri } to ask for it. */
export async function loadAuthorization(id) {
  const data = check(await supabase.auth.oauth.getAuthorizationDetails(id));
  return data.authorization_id ? { client: data.client, redirectUri: data.redirect_uri } : { redirect: data.redirect_url };
}

export async function decideAuthorization(id, allow) {
  const { oauth } = supabase.auth;
  const options = { skipBrowserRedirect: true };
  return check(await (allow ? oauth.approveAuthorization(id, options) : oauth.denyAuthorization(id, options))).redirect_url;
}

export async function loadConnectedApps() {
  return check(await supabase.auth.oauth.listGrants()) ?? [];
}

export async function disconnectApp(clientId) {
  check(await supabase.auth.oauth.revokeGrant({ clientId }));
}
