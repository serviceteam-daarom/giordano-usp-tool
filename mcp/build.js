// Bundles the MCP server into one file, so it can be deployed with the CLI or
// pasted into the Supabase dashboard. `--check` fails when the bundle is out of date.
import { build } from 'esbuild';
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const OUT = 'supabase/functions/mcp/index.ts';
const result = await build({
  entryPoints: ['mcp/index.js'],
  bundle: true,
  write: false,
  format: 'esm',
  target: 'es2022',
  charset: 'utf8',
  external: ['jsr:*'],
  define: { 'import.meta.env.BASE_URL': '"./"' },
  banner: { js: '// Generated from mcp/ with `npm run build:mcp`. Edit the source, not this file.\n// @ts-nocheck' },
});
const code = result.outputFiles[0].text;
if (process.argv.includes('--check')) {
  if ((await readFile(OUT, 'utf8').catch(() => '')) !== code) {
    console.error(`${OUT} is out of date. Run: npm run build:mcp`);
    process.exit(1);
  }
} else {
  await mkdir('supabase/functions/mcp', { recursive: true });
  await writeFile(OUT, code);
  console.log(`${OUT}: ${Math.round(code.length / 1024)} kB`);
}
