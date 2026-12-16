import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// `npm run dev:mock`: the interface with in-memory sample data, no Supabase needed.
export default defineConfig({
  base: './',
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://mock.supabase.co'),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify('mock'),
  },
  resolve: {
    alias: { '@supabase/supabase-js': fileURLToPath(new URL('./dev/mock-supabase.js', import.meta.url)) },
  },
});
