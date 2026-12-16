// Self-contained so it can also be pasted into the Supabase dashboard editor.
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

// CORS is limited to the origins in ALLOWED_ORIGINS (comma separated),
// for example: https://serviceteam-daarom.github.io,http://localhost:5173
const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0] ?? 'null',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

export function preflight(req: Request): Response | null {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405);
  return null;
}


type Role = 'viewer' | 'editor' | 'admin';

// Works with the new API keys (JSON dictionaries) and the legacy keys.
function projectKey(kind: 'publishable' | 'secret'): string {
  const json = Deno.env.get(kind === 'publishable' ? 'SUPABASE_PUBLISHABLE_KEYS' : 'SUPABASE_SECRET_KEYS');
  if (json) {
    try {
      const keys = JSON.parse(json);
      const key = keys.default ?? Object.values(keys)[0];
      if (typeof key === 'string' && key) return key;
    } catch {
      // fall back to the legacy key below
    }
  }
  return Deno.env.get(kind === 'publishable' ? 'SUPABASE_ANON_KEY' : 'SUPABASE_SERVICE_ROLE_KEY') ?? '';
}

// Checks the caller's JWT and role in the database. Returns an error response
// when the caller may not use the function.
export async function requireRole(req: Request, role: Role): Promise<{ client: SupabaseClient } | Response> {
  const header = req.headers.get('Authorization') ?? '';
  if (!header.startsWith('Bearer ')) return json(req, { error: 'Sign in first' }, 401);

  const client = createClient(Deno.env.get('SUPABASE_URL')!, projectKey('publishable'), {
    global: { headers: { Authorization: header } },
    auth: { persistSession: false },
  });

  const { data: user, error: userError } = await client.auth.getUser();
  if (userError || !user?.user) return json(req, { error: 'Session expired' }, 401);

  const { data: allowed, error } = await client.rpc('has_role', { min_role: role });
  if (error || allowed !== true) return json(req, { error: 'You do not have access to this action' }, 403);

  return { client };
}

export function serviceClient(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, projectKey('secret'), {
    auth: { persistSession: false },
  });
}


// Lets admins invite colleagues and create new sign-in links from the tool.
// Supabase's built-in mail only reaches the project team, so instead of
// sending an email this returns a one-time link the admin shares privately.
const ROLES = ['viewer', 'editor', 'admin'];

function redirectTarget(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined;
  try {
    const url = new URL(input);
    return allowed.includes(url.origin) ? url.origin + url.pathname : undefined;
  } catch {
    return undefined;
  }
}

Deno.serve(async (req) => {
  const early = preflight(req);
  if (early) return early;

  const auth = await requireRole(req, 'admin');
  if (auth instanceof Response) return auth;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json(req, { error: 'Invalid request' }, 400);
  }
  const admin = serviceClient();
  const redirectTo = redirectTarget(body.redirect_to);

  if (body.action === 'invite') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const fullName = typeof body.full_name === 'string' ? body.full_name.trim().slice(0, 80) : '';
    const role = typeof body.role === 'string' && ROLES.includes(body.role) ? body.role : 'editor';
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email) || email.length > 254) return json(req, { error: 'Enter a valid email address' }, 400);

    const explain = (msg: string) => {
      if (/already|registered|exists/i.test(msg)) return json(req, { error: 'This person already has an account. Use "New sign-in link" in the team list.' }, 409);
      if (/domain|allowed|database error/i.test(msg)) return json(req, { error: 'Only @daar-om.nl and @giordanoglobal.com addresses can be invited.' }, 400);
      return null;
    };
    const setProfile = (id: string) => admin.from('profiles').update({ role, full_name: fullName || null }).eq('id', id);

    // 1. Send the invitation by email (works once custom SMTP is set up in Supabase).
    const sent = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName }, redirectTo });
    if (!sent.error && sent.data?.user) {
      await setProfile(sent.data.user.id);
      return json(req, { emailed: true, email });
    }
    const sendError = String(sent.error?.message ?? '');
    const known = explain(sendError);
    if (known) return known;

    // 2. Email could not be sent: return a link the admin can share instead.
    const { data: existing } = await admin.from('profiles').select('id').eq('email', email).maybeSingle();
    const { data, error } = existing
      ? await admin.auth.admin.generateLink({ type: 'recovery', email, options: { redirectTo } })
      : await admin.auth.admin.generateLink({ type: 'invite', email, options: { data: { full_name: fullName }, redirectTo } });
    if (error || !data?.user) return explain(String(error?.message ?? '')) ?? json(req, { error: 'Could not create the invitation' }, 500);
    await setProfile(data.user.id);
    return json(req, { emailed: false, link: data.properties.action_link, email, reason: sendError.slice(0, 160) });
  }

  if (body.action === 'delete') {
    const userId = typeof body.user_id === 'string' ? body.user_id : '';
    const { data: me } = await auth.client.auth.getUser();
    if (!userId || userId === me?.user?.id) return json(req, { error: 'You cannot delete your own account' }, 400);
    const { data: target } = await admin.from('profiles').select('role').eq('id', userId).maybeSingle();
    if (target?.role === 'admin') {
      const { count } = await admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin').eq('disabled', false);
      if ((count ?? 0) <= 1) return json(req, { error: 'Keep at least one admin' }, 400);
    }
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) return json(req, { error: 'Could not delete this account' }, 500);
    return json(req, { deleted: true });
  }

  if (body.action === 'link') {
    const userId = typeof body.user_id === 'string' ? body.user_id : '';
    const { data: found, error: findError } = await admin.auth.admin.getUserById(userId);
    if (findError || !found?.user?.email) return json(req, { error: 'User not found' }, 404);
    const confirmed = Boolean(found.user.email_confirmed_at);
    const { data, error } = await admin.auth.admin.generateLink({
      type: confirmed ? 'recovery' : 'invite',
      email: found.user.email,
      options: { redirectTo },
    });
    if (error || !data?.properties?.action_link) return json(req, { error: 'Could not create a link' }, 500);
    return json(req, { link: data.properties.action_link, email: found.user.email });
  }

  return json(req, { error: 'Unknown action' }, 400);
});
