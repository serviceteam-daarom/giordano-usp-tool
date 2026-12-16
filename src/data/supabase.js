import { createClient } from '@supabase/supabase-js';
import { config, isConfigured } from '../config.js';

export const supabase = isConfigured()
  ? createClient(config.supabaseUrl, config.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;
