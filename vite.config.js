import { defineConfig, loadEnv } from 'vite';

// Content Security Policy for the built site. GitHub Pages cannot send headers,
// so it is added as a meta tag at build time. Scripts only load from this site,
// and the browser may only talk to this site and the Supabase project.
function csp(supabaseUrl) {
  let host = '';
  try {
    host = new URL(supabaseUrl).host;
  } catch {
    host = '*.supabase.co';
  }
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://${host}`,
    "font-src 'self'",
    `connect-src 'self' https://${host} wss://${host} https://openrouter.ai`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    base: './',
    build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 600 },
    plugins: [
      {
        name: 'content-security-policy',
        apply: 'build',
        transformIndexHtml: (html) =>
          html.replace(
            '<!--csp-->',
            `<meta http-equiv="Content-Security-Policy" content="${csp(env.VITE_SUPABASE_URL)}">`,
          ),
      },
    ],
  };
});
