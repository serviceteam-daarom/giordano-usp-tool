-- Giordano Tray Studio: schema, access rules and secret storage.
--
-- Security model
--   * Only addresses on an allowed domain can create an account. This is enforced
--     inside the database (auth hook + trigger), not just in the browser.
--   * Every table has row level security. The browser only ever holds the
--     publishable key, so these policies are the real gatekeeper.
--   * Roles: viewer < editor < admin. Admins manage the team, API keys and
--     Giordano's own products.
--   * API keys live in Supabase Vault (encrypted at rest). The browser can only
--     see metadata such as "key saved, ends in ...abcd". Only Edge Functions,
--     running with the service role, can read the secret itself.

-- ---------------------------------------------------------------------------
-- Roles and domains
-- ---------------------------------------------------------------------------

create type public.app_role as enum ('viewer', 'editor', 'admin');

create table public.allowed_domains (
  domain       text primary key check (domain = lower(domain) and domain ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  default_role public.app_role not null default 'editor',
  created_at   timestamptz not null default now()
);

insert into public.allowed_domains (domain, default_role) values
  ('daar-om.nl', 'editor'),
  ('giordanoglobal.com', 'editor');

create or replace function public.email_domain(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select lower(substring(coalesce(p_email, '') from '@([^@]+)$'))
$$;

create or replace function public.email_domain_allowed(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.allowed_domains d
    where d.domain = public.email_domain(p_email)
  )
$$;

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  full_name  text check (char_length(full_name) <= 80),
  role       public.app_role not null default 'viewer',
  disabled   boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Current user's role, or null when the user has no active, allowed profile.
-- Removing a domain from allowed_domains or disabling a profile revokes access
-- immediately, also for sessions that are already open.
create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles p
  join public.allowed_domains d on d.domain = public.email_domain(p.email)
  where p.id = (select auth.uid()) and not p.disabled
$$;

create or replace function public.has_role(min_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_app_role() >= min_role, false)
$$;

-- ---------------------------------------------------------------------------
-- Sign-up guard
-- ---------------------------------------------------------------------------

-- 1. Auth hook (Dashboard > Authentication > Hooks > "Before user created").
--    Gives a clear error message before anything is stored.
create or replace function public.hook_before_user_created(event jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_email text := event -> 'user' ->> 'email';
  v_list  text;
begin
  if public.email_domain_allowed(v_email) then
    return '{}'::jsonb;
  end if;
  select string_agg('@' || domain, ' or ' order by domain) into v_list from public.allowed_domains;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403,
    'message', 'Sign up with your ' || coalesce(v_list, 'company') || ' email address.'
  ));
end;
$$;

grant usage on schema public to supabase_auth_admin;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;

-- 2. Trigger on auth.users. Works even if the hook is not switched on, and also
--    blocks changing the email address to another domain later.
create or replace function public.enforce_email_domain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.email_domain_allowed(new.email) then
    raise exception 'Email domain is not allowed for this workspace' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger enforce_email_domain
  before insert or update of email on auth.users
  for each row execute function public.enforce_email_domain();

-- Create a profile for every new account, with the default role of its domain.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    lower(new.email),
    nullif(left(trim(new.raw_user_meta_data ->> 'full_name'), 80), ''),
    coalesce(
      (select d.default_role from public.allowed_domains d where d.domain = public.email_domain(new.email)),
      'viewer'
    )
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = lower(new.email), updated_at = now() where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row when (old.email is distinct from new.email)
  execute function public.sync_profile_email();

-- ---------------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------------

create or replace function public.stamp_row()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce((select auth.uid()), new.created_by);
    new.created_at := now();
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Products
-- ---------------------------------------------------------------------------

create table public.products (
  id            bigint generated always as identity primary key,
  slug          text unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  brand         text not null check (char_length(brand) between 1 and 45),
  name          text not null check (char_length(name) between 1 and 60),
  is_own        boolean not null default false,
  image_path    text check (char_length(image_path) <= 300),
  logo_path     text check (char_length(logo_path) <= 300),
  source_url    text check (source_url is null or (source_url ~ '^https://' and char_length(source_url) <= 500)),
  egg_size      text check (char_length(egg_size) <= 110),
  eggs_per_tray integer check (eggs_per_tray between 1 and 1000),
  material      text check (char_length(material) <= 110),
  tray_weight_g numeric(10, 2) check (tray_weight_g > 0),
  footprint_mm  text check (char_length(footprint_mm) <= 110),
  customisation text check (char_length(customisation) <= 110),
  key_benefit   text check (char_length(key_benefit) <= 110),
  handling      text check (char_length(handling) <= 110),
  intended_use  text check (char_length(intended_use) <= 110),
  extras        jsonb not null default '{}'::jsonb check (jsonb_typeof(extras) = 'object'),
  field_notes   jsonb not null default '{}'::jsonb check (jsonb_typeof(field_notes) = 'object'),
  data_origin   text check (char_length(data_origin) <= 80),
  raw_text      text check (char_length(raw_text) <= 65000),
  created_by    uuid references public.profiles (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create trigger stamp_products before insert or update on public.products
  for each row execute function public.stamp_row();

-- ---------------------------------------------------------------------------
-- Comparisons (shared by the whole team)
-- ---------------------------------------------------------------------------

create table public.comparisons (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 48),
  product_ids bigint[] not null check (cardinality(product_ids) between 1 and 5),
  pins        text[] not null default '{}',
  added_rows  text[] not null default '{}',
  hidden_rows text[] not null default '{}',
  overrides   jsonb not null default '{}'::jsonb check (jsonb_typeof(overrides) = 'object'),
  show_diff   boolean not null default false,
  imperial    boolean not null default false,
  note        text check (char_length(note) <= 10000),
  egg_qty     integer check (egg_qty between 1 and 10000000),
  position    integer not null default 0,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger stamp_comparisons before insert or update on public.comparisons
  for each row execute function public.stamp_row();

-- ---------------------------------------------------------------------------
-- Visitor questions
-- ---------------------------------------------------------------------------

create table public.questions (
  id         bigint generated always as identity primary key,
  product_id bigint not null references public.products (id) on delete cascade,
  question   text not null check (char_length(question) between 1 and 500),
  draft      text check (char_length(draft) <= 4000),
  done       boolean not null default false,
  is_sample  boolean not null default false,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger stamp_questions before insert or update on public.questions
  for each row execute function public.stamp_row();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.allowed_domains enable row level security;
alter table public.profiles        enable row level security;
alter table public.products        enable row level security;
alter table public.comparisons     enable row level security;
alter table public.questions       enable row level security;

revoke all on public.allowed_domains, public.profiles, public.products, public.comparisons, public.questions from anon;
grant select, insert, update, delete on public.products, public.comparisons, public.questions to authenticated;
grant select on public.allowed_domains, public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;

create policy "members read domains" on public.allowed_domains
  for select to authenticated using (public.has_role('viewer'));

create policy "read own profile, admins read all" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.has_role('admin'));

create policy "update own name" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) and public.has_role('viewer'))
  with check (id = (select auth.uid()));

create policy "members read products" on public.products
  for select to authenticated using (public.has_role('viewer'));

create policy "editors add competitors" on public.products
  for insert to authenticated
  with check (public.has_role('admin') or (public.has_role('editor') and not is_own));

create policy "editors update competitors" on public.products
  for update to authenticated
  using (public.has_role('admin') or (public.has_role('editor') and not is_own))
  with check (public.has_role('admin') or (public.has_role('editor') and not is_own));

create policy "admins and authors delete products" on public.products
  for delete to authenticated
  using (public.has_role('admin') or (public.has_role('editor') and not is_own and created_by = (select auth.uid())));

create policy "members read comparisons" on public.comparisons
  for select to authenticated using (public.has_role('viewer'));
create policy "editors add comparisons" on public.comparisons
  for insert to authenticated with check (public.has_role('editor'));
create policy "editors update comparisons" on public.comparisons
  for update to authenticated using (public.has_role('editor')) with check (public.has_role('editor'));
create policy "editors delete comparisons" on public.comparisons
  for delete to authenticated using (public.has_role('editor'));

create policy "members read questions" on public.questions
  for select to authenticated using (public.has_role('viewer'));
create policy "editors add questions" on public.questions
  for insert to authenticated with check (public.has_role('editor'));
create policy "editors update questions" on public.questions
  for update to authenticated using (public.has_role('editor')) with check (public.has_role('editor'));
create policy "admins delete questions" on public.questions
  for delete to authenticated using (public.has_role('admin') or (public.has_role('editor') and created_by = (select auth.uid())));

-- ---------------------------------------------------------------------------
-- Team management (admin only, through functions so nobody can raise their own role)
-- ---------------------------------------------------------------------------

create or replace function public.admin_set_user_access(p_user uuid, p_role public.app_role, p_disabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception 'Only admins can change access' using errcode = '42501';
  end if;
  if p_user = (select auth.uid()) and (p_role <> 'admin' or p_disabled) then
    raise exception 'You cannot remove your own admin access' using errcode = '42501';
  end if;
  update public.profiles set role = p_role, disabled = p_disabled, updated_at = now() where id = p_user;
end;
$$;

revoke execute on function public.admin_set_user_access(uuid, public.app_role, boolean) from public, anon;
grant execute on function public.admin_set_user_access(uuid, public.app_role, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- API credentials in Supabase Vault
-- ---------------------------------------------------------------------------

create table public.api_credentials (
  provider     text primary key check (provider in ('tavily', 'openai', 'anthropic', 'other')),
  display_name text not null check (char_length(display_name) between 1 and 45),
  model        text check (char_length(model) <= 90),
  secret_id    uuid not null,
  key_hint     text not null,
  is_preferred boolean not null default false,
  updated_by   uuid references public.profiles (id) on delete set null,
  updated_at   timestamptz not null default now()
);

-- No policies: the table is only reachable through the functions below.
alter table public.api_credentials enable row level security;
revoke all on public.api_credentials from anon, authenticated;
grant select on public.api_credentials to service_role;

create or replace function public.list_api_credentials()
returns table (provider text, display_name text, model text, key_hint text, is_preferred boolean, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select c.provider, c.display_name, c.model, c.key_hint, c.is_preferred, c.updated_at
  from public.api_credentials c
  where public.has_role('viewer')
  order by c.provider
$$;

create or replace function public.admin_save_api_credential(
  p_provider text, p_display_name text, p_model text, p_key text, p_preferred boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.api_credentials;
  v_secret   uuid;
  v_key      text := nullif(trim(p_key), '');
begin
  if not public.has_role('admin') then
    raise exception 'Only admins can manage API keys' using errcode = '42501';
  end if;
  if v_key is not null and char_length(v_key) not between 8 and 1600 then
    raise exception 'API key has an unexpected length' using errcode = '22023';
  end if;

  select * into v_existing from public.api_credentials where provider = p_provider;

  if v_existing.provider is null then
    if v_key is null then
      raise exception 'Enter an API key' using errcode = '22023';
    end if;
    v_secret := vault.create_secret(v_key, 'tray_studio_' || p_provider, 'API key for ' || p_provider);
  else
    v_secret := v_existing.secret_id;
    if v_key is not null then
      perform vault.update_secret(v_secret, v_key);
    end if;
  end if;

  if p_preferred then
    update public.api_credentials set is_preferred = false where provider <> p_provider;
  end if;

  insert into public.api_credentials (provider, display_name, model, secret_id, key_hint, is_preferred, updated_by, updated_at)
  values (
    p_provider,
    coalesce(nullif(trim(p_display_name), ''), p_provider),
    nullif(trim(p_model), ''),
    v_secret,
    coalesce('…' || right(v_key, 4), v_existing.key_hint),
    coalesce(p_preferred, false),
    (select auth.uid()),
    now()
  )
  on conflict (provider) do update set
    display_name = excluded.display_name,
    model        = excluded.model,
    key_hint     = excluded.key_hint,
    is_preferred = excluded.is_preferred,
    updated_by   = excluded.updated_by,
    updated_at   = excluded.updated_at;
end;
$$;

create or replace function public.admin_delete_api_credential(p_provider text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_secret uuid;
begin
  if not public.has_role('admin') then
    raise exception 'Only admins can manage API keys' using errcode = '42501';
  end if;
  delete from public.api_credentials where provider = p_provider returning secret_id into v_secret;
  if v_secret is not null then
    delete from vault.secrets where id = v_secret;
  end if;
end;
$$;

-- Only for Edge Functions (service role). Never callable from the browser.
create or replace function public.read_api_secret(p_provider text)
returns table (provider text, model text, api_key text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.provider, c.model, s.decrypted_secret
  from public.api_credentials c
  join vault.decrypted_secrets s on s.id = c.secret_id
  where c.provider = p_provider
$$;

revoke execute on function public.list_api_credentials() from public, anon;
revoke execute on function public.admin_save_api_credential(text, text, text, text, boolean) from public, anon;
revoke execute on function public.admin_delete_api_credential(text) from public, anon;
revoke execute on function public.read_api_secret(text) from public, anon, authenticated;
grant execute on function public.list_api_credentials() to authenticated;
grant execute on function public.admin_save_api_credential(text, text, text, text, boolean) to authenticated;
grant execute on function public.admin_delete_api_credential(text) to authenticated;
grant execute on function public.read_api_secret(text) to service_role;

-- Internal helpers are not part of the public API.
revoke execute on function public.email_domain_allowed(text) from public, anon, authenticated;
revoke execute on function public.enforce_email_domain() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.sync_profile_email() from public, anon, authenticated;
revoke execute on function public.current_app_role() from public, anon;
revoke execute on function public.has_role(public.app_role) from public, anon;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.has_role(public.app_role) to authenticated;

-- ---------------------------------------------------------------------------
-- Storage for competitor photos
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "editors upload product images" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'product-images' and public.has_role('editor'));

create policy "editors replace product images" on storage.objects
  for update to authenticated
  using (bucket_id = 'product-images' and public.has_role('editor'))
  with check (bucket_id = 'product-images' and public.has_role('editor'));

create policy "admins delete product images" on storage.objects
  for delete to authenticated
  using (bucket_id = 'product-images' and public.has_role('admin'));
