import { supabase } from './supabase.js';
import { config } from '../config.js';
import { state } from '../state.js';
import { brandFromRow, productFromRow, productToRow, comparisonFromRow, comparisonToRow, questionFromRow, groupFromRow, groupToRow, searchFromRow, shareFromRow, suggestionFromRow, jobFromRow, changeFromRow } from '../domain/rows.js';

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
  const [p, g, c, q, m, s, o, f, j, b] = await Promise.all([
    supabase.from('products').select('*').order('is_own', { ascending: false }).order('id'),
    supabase.from('product_groups').select('*').order('id'),
    supabase.from('comparisons').select('*').order('updated_at', { ascending: false }),
    supabase.from('questions').select('*').order('created_at', { ascending: false }),
    supabase.from('market_searches').select('*').order('country'),
    supabase.from('shares').select('id,title,expires_at,created_at').order('created_at', { ascending: false }),
    supabase.from('share_opens').select('share_id,opened_at').order('opened_at', { ascending: false }).limit(3000),
    supabase.from('competitor_suggestions').select('*').order('id').limit(1000),
    supabase.from('search_jobs').select('*').order('created_at', { ascending: false }).limit(20),
    supabase.from('brands').select('*').order('name'),
  ]);
  return {
    brands: check(b).map(brandFromRow),
    products: check(p).map(productFromRow),
    groups: check(g).map(groupFromRow),
    comparisons: check(c).map(comparisonFromRow),
    questions: check(q).map(questionFromRow),
    searches: check(m).map(searchFromRow),
    shares: check(s).map(shareFromRow),
    opens: check(o),
    suggestions: check(f).map(suggestionFromRow),
    jobs: check(j).map(jobFromRow),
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
  if (!mayApply() || Object.keys(fresh).every((k) => JSON.stringify(fresh[k]) === JSON.stringify(state[k]))) return false;
  Object.assign(state, fresh);
  return true;
}

// Row level security hides rows someone may not change, so no result means "not allowed".
function changed(result) {
  const rows = check(result);
  if (!rows?.length) throw new Error('permission denied');
  return rows[0];
}
const replace = (list, item) => {
  const i = list.findIndex((x) => x.id === item.id);
  if (i < 0) list.push(item);
  else list[i] = item;
  return item;
};
const drop = (key, id) => (state[key] = state[key].filter((x) => x.id !== id));

// Brands ----------------------------------------------------------------------

/** A new brand name on a product makes a brand in the database: load it when we miss it. */
async function withBrand(product) {
  if (product.brandId && !state.brands.some((b) => b.id === product.brandId)) {
    const { data } = await supabase.from('brands').select('*').eq('id', product.brandId).maybeSingle();
    if (data) state.brands.push(brandFromRow(data));
  }
  return replace(state.products, product);
}

/** A new name also changes on the products, in the database and here. */
export async function saveBrand(id, patch) {
  const brand = replace(state.brands, brandFromRow(changed(await supabase.from('brands').update(patch).eq('id', id).select())));
  for (const p of state.products) if (p.brandId === id) p.brand = brand.name;
  return brand;
}

/** The server checks a logo and cleans an SVG before it is stored. */
export async function uploadLogo(file) {
  if (file.size > 512 * 1024) throw new Error('The logo is larger than 512 kB');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return (await research('logo', { data: btoa(text) })).url;
}

// Products --------------------------------------------------------------------

export async function createProduct(p) {
  const row = { ...productToRow(p), ...(p.own ? { is_own: true } : {}) };
  return withBrand(productFromRow(check(await supabase.from('products').insert(row).select().single())));
}

/** `patch` holds database columns, so only what changed is sent. */
export async function updateProduct(id, patch) {
  return withBrand(productFromRow(changed(await supabase.from('products').update(patch).eq('id', id).select())));
}

export async function deleteProduct(id) {
  changed(await supabase.from('products').delete().eq('id', id).select('id'));
  drop('products', id);
}

// Product groups --------------------------------------------------------------

export async function saveGroup(g) {
  const table = supabase.from('product_groups');
  const row = groupToRow(g);
  return replace(state.groups, groupFromRow(changed(await (g.id ? table.update(row).eq('id', g.id) : table.insert(row)).select())));
}

export async function deleteGroup(id) {
  changed(await supabase.from('product_groups').delete().eq('id', id).select('id'));
  drop('groups', id);
}

// Comparisons -----------------------------------------------------------------

export async function createComparison(name, list, from = {}) {
  const row = comparisonToRow({ ...from, name, list });
  const created = comparisonFromRow(check(await supabase.from('comparisons').insert(row).select().single()));
  state.comparisons.unshift(created);
  return created;
}

export async function updateComparison(id, patch) {
  return replace(state.comparisons, comparisonFromRow(changed(await supabase.from('comparisons').update(patch).eq('id', id).select())));
}

export async function deleteComparison(id) {
  changed(await supabase.from('comparisons').delete().eq('id', id).select('id'));
  drop('comparisons', id);
}

// Customer links -------------------------------------------------

export async function createShare(title, content) {
  const saved = shareFromRow(check(await supabase.from('shares').insert({ title: title.slice(0, 160), content }).select('id,title,expires_at,created_at').single()));
  state.shares.unshift(saved);
  return saved;
}
export const shareUrl = (id) => `${location.origin}${location.pathname}?share=${id}`;

export async function deleteShare(id) {
  changed(await supabase.from('shares').delete().eq('id', id).select('id'));
  drop('shares', id);
}

/** Works without an account: only returns what was chosen for the customer. */
export async function loadShare(id) {
  return check(await supabase.rpc('open_share', { p_id: id }));
}

// Companies found by AI ---------------------------------------------------------

export async function reviewSuggestion(id, patch) {
  const row = { ...patch, reviewed_by: state.profile.id, reviewed_at: new Date().toISOString() };
  return replace(state.suggestions, suggestionFromRow(changed(await supabase.from('competitor_suggestions').update(row).eq('id', id).select())));
}

/** Newest state of the searches and what they found. True when something changed. */
export async function reloadSearches() {
  const [j, f, m] = await Promise.all([
    supabase.from('search_jobs').select('*').order('created_at', { ascending: false }).limit(20),
    supabase.from('competitor_suggestions').select('*').order('id').limit(1000),
    supabase.from('market_searches').select('*').order('country'),
  ]);
  const fresh = { jobs: check(j).map(jobFromRow), suggestions: check(f).map(suggestionFromRow), searches: check(m).map(searchFromRow) };
  const before = JSON.stringify([state.jobs, state.suggestions]);
  Object.assign(state, fresh);
  return before !== JSON.stringify([state.jobs, state.suggestions]);
}
export async function stopSearch(id) {
  replace(state.jobs, jobFromRow(changed(await supabase.from('search_jobs').update({ status: 'stopped', current: null }).eq('id', id).select())));
}

// History ----------------------------------------------------------------------

export async function loadHistory(table, id) {
  let query = supabase.from('change_log').select('*').order('id', { ascending: false }).limit(60);
  if (table) query = query.eq('table_name', table).eq('row_id', String(id));
  return check(await query).map(changeFromRow);
}
export async function restoreVersion(id) {
  const label = check(await supabase.rpc('restore_version', { p_id: id }));
  await loadWorkspace();
  return label;
}

// Questions -------------------------------------------------------------------

export async function addQuestion(productId, question) {
  const row = check(await supabase.from('questions').insert({ product_id: productId, question }).select().single());
  return questionFromRow(row);
}

export async function updateQuestion(id, patch) {
  check(await supabase.from('questions').update(patch).eq('id', id));
}

export async function deleteQuestion(id) {
  changed(await supabase.from('questions').delete().eq('id', id).select('id'));
  drop('questions', id);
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
  return data; // { text, image, url }
}
export async function readSitemap(url, startsWith) {
  const { data, error } = await supabase.functions.invoke('read-page', { body: { url, starts_with: startsWith } });
  if (error || !data?.sitemap) throw error ?? new Error('Page unavailable');
  return data.sitemap.entries;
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

// Web research with Tavily and the AI provider (server side; keys stay in Vault).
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
