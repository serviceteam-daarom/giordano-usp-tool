import { supabase } from './supabase.js';
import { state, canEdit } from '../state.js';
import { FIELDS } from '../domain/attributes.js';

// ---------------------------------------------------------------------------
// Mapping between database rows and the objects the views use
// ---------------------------------------------------------------------------

export function productFromRow(r) {
  const fields = {};
  for (const f of FIELDS) fields[f.label] = r[f.col] === null || r[f.col] === undefined ? null : r[f.col];
  if (fields['Tray weight'] !== null) fields['Tray weight'] = Number(fields['Tray weight']);
  return {
    id: r.id,
    slug: r.slug,
    brand: r.brand,
    name: r.name,
    own: r.is_own,
    image: r.image_path,
    logo: r.logo_path,
    url: r.source_url,
    fields,
    extras: r.extras ?? {},
    notes: r.field_notes ?? {},
    origin: r.data_origin,
    raw: r.raw_text ?? '',
    createdBy: r.created_by,
  };
}

function productToRow(p) {
  const row = {
    brand: p.brand,
    name: p.name,
    source_url: p.url || null,
    image_path: p.image || null,
    raw_text: p.raw || null,
    extras: p.extras ?? {},
    data_origin: p.origin ?? 'User supplied',
  };
  for (const f of FIELDS) row[f.col] = p.fields[f.label] ?? null;
  return row;
}

export function comparisonFromRow(r) {
  return {
    id: r.id,
    name: r.name,
    list: (r.product_ids ?? []).map(Number),
    pins: r.pins ?? [],
    rows: r.added_rows ?? [],
    hide: r.hidden_rows ?? [],
    over: r.overrides ?? {},
    diff: r.show_diff,
    us: r.imperial,
    note: r.note ?? '',
    qty: r.egg_qty,
    position: r.position,
  };
}

function comparisonToRow(d) {
  return {
    name: d.name,
    product_ids: d.list,
    pins: d.pins ?? [],
    added_rows: d.rows ?? [],
    hidden_rows: d.hide ?? [],
    overrides: d.over ?? {},
    show_diff: !!d.diff,
    imperial: !!d.us,
    note: d.note || null,
    egg_qty: d.qty ?? null,
    position: d.position ?? 0,
  };
}

const questionFromRow = (r) => ({
  id: r.id,
  productId: r.product_id,
  q: r.question,
  draft: r.draft,
  done: r.done,
  demo: r.is_sample,
});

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

export async function loadWorkspace() {
  const [p, c, q] = await Promise.all([
    supabase.from('products').select('*').order('is_own', { ascending: false }).order('id'),
    supabase.from('comparisons').select('*').order('position').order('created_at'),
    supabase.from('questions').select('*').order('created_at', { ascending: false }),
  ]);
  state.products = check(p).map(productFromRow);
  state.comparisons = check(c).map(comparisonFromRow);
  state.questions = check(q).map(questionFromRow);
}

// Comparisons are saved shortly after the last change, so typing a note or
// toggling a view option does not send a request per keystroke.
const pending = new Map();
const lastSaved = new Map();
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
      const { error } = await supabase.from('comparisons').update(row).eq('id', d.id);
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
