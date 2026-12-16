import { createClient } from '@supabase/supabase-js';
import { config, isConfigured } from '../config.js';

// Read before the client parses and clears the URL: an invite or password
// link lands here with type=invite or type=recovery in the hash.
export const initialLinkType = new URLSearchParams(location.hash.slice(1)).get('type');

export const supabase = isConfigured()
  ? createClient(config.supabaseUrl, config.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;
