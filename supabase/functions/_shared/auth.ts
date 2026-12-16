import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { json } from './http.ts';

type Role = 'viewer' | 'editor' | 'admin';

// Checks the caller's JWT and role in the database. Returns an error response
// when the caller may not use the function.
export async function requireRole(req: Request, role: Role): Promise<{ client: SupabaseClient } | Response> {
  const header = req.headers.get('Authorization') ?? '';
  if (!header.startsWith('Bearer ')) return json(req, { error: 'Sign in first' }, 401);

  const client = createClient(Deno.env.get('SUPABASE_URL')!, (Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY'))!, {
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
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  });
}
