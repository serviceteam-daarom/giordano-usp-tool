export const config = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL ?? '',
  supabaseKey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY ?? '',
  allowedDomains: (import.meta.env.VITE_ALLOWED_DOMAINS ?? 'daar-om.nl,giordanoglobal.com')
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean),
};

export const isConfigured = () => Boolean(config.supabaseUrl && config.supabaseKey);

// Only for a friendly early message. The database enforces the real rule.
export function domainAllowed(email) {
  const domain = String(email).toLowerCase().split('@').pop();
  return String(email).includes('@') && config.allowedDomains.includes(domain);
}

export const domainList = () => config.allowedDomains.map((d) => '@' + d).join(' or ');
