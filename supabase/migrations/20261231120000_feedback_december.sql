-- Variants, a source per value, a history to go back in, competitor suggestions with
-- searches in the background, and a log of opened customer links.
-- Only adds columns, tables and functions, so the previous version keeps working.

-- ---------------------------------------------------------------------------
-- Products: variants, sources, and whether we still sell it
-- ---------------------------------------------------------------------------

alter table public.products
  -- [{ "name": "2 doors", "code": "0101002.50", "specs": { "Crate weight": "7.88 kg" } }]
  add column variants          jsonb not null default '[]'::jsonb
    check (jsonb_typeof(variants) = 'array' and jsonb_array_length(variants) <= 20 and char_length(variants::text) <= 20000),
  -- { "Crate weight": { "url": "https://…", "date": "2026-12-31", "status": "checked|unsure|conflicting", "note": "…" } }
  add column field_sources     jsonb not null default '{}'::jsonb
    check (jsonb_typeof(field_sources) = 'object' and char_length(field_sources::text) <= 40000),
  add column status            text not null default 'active' check (status in ('active', 'discontinued')),
  add column source_checked_at timestamptz;

-- ---------------------------------------------------------------------------
-- History: every change keeps the version before it
-- ---------------------------------------------------------------------------

create table public.change_log (
  id              bigint generated always as identity primary key,
  table_name      text not null check (table_name in ('products', 'product_groups', 'comparisons')),
  row_id          text not null,
  label           text not null,
  action          text not null check (action in ('insert', 'update', 'delete')),
  changed_columns text[] not null default '{}',
  before          jsonb,
  after           jsonb,
  changed_by      uuid references public.profiles (id) on delete set null,
  changed_by_name text,
  changed_at      timestamptz not null default now()
);
create index change_log_row on public.change_log (table_name, row_id, id desc);

create or replace function public.log_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_skip text[] := array['updated_at', 'created_at', 'created_by'];
  v_old  jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_new  jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_row  jsonb := coalesce(v_new, v_old);
  v_cols text[] := '{}';
begin
  if tg_op = 'UPDATE' then
    select coalesce(array_agg(k order by k), '{}') into v_cols
    from jsonb_object_keys(v_new) k
    where k <> all (v_skip) and v_new -> k is distinct from v_old -> k;
    if cardinality(v_cols) = 0 then return null; end if;
    -- Page text can be long: only keep it when it changed.
    if not 'raw_text' = any (v_cols) then v_old := v_old - 'raw_text'; end if;
  end if;
  insert into public.change_log (table_name, row_id, label, action, changed_columns, before, after, changed_by, changed_by_name)
  values (
    tg_table_name, v_row ->> 'id',
    left(concat_ws(' ', case when tg_table_name = 'products' and not (v_row ->> 'is_own')::boolean then v_row ->> 'brand' end, v_row ->> 'name'), 120),
    lower(tg_op), v_cols, v_old,
    -- Only the new values of what changed, to show the difference.
    case when tg_op = 'UPDATE' then (select jsonb_object_agg(k, v_new -> k) from unnest(v_cols) k where k <> 'raw_text') end,
    (select p.id from public.profiles p where p.id = (select auth.uid())),
    (select coalesce(p.full_name, split_part(p.email, '@', 1)) from public.profiles p where p.id = (select auth.uid()))
  );
  return null;
end;
$$;
revoke execute on function public.log_change() from public, anon, authenticated;

create trigger log_products after insert or update or delete on public.products for each row execute function public.log_change();
create trigger log_product_groups after insert or update or delete on public.product_groups for each row execute function public.log_change();
create trigger log_comparisons after insert or update or delete on public.comparisons for each row execute function public.log_change();

-- Puts a row back to how it was just before one change. Runs with the rights of the
-- caller, so row level security decides what someone may restore. The restore itself
-- is logged too and can be undone the same way.
create or replace function public.restore_version(p_id bigint)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  h        public.change_log;
  v_cols   text;
  v_values text;
  v_exists boolean;
  n        integer;
begin
  if not public.has_role('editor') then
    raise exception 'You cannot restore versions' using errcode = '42501';
  end if;
  select * into h from public.change_log where id = p_id;
  if h.id is null then raise exception 'This version does not exist' using errcode = '22023'; end if;
  if h.before is null then raise exception 'This is the first version. There is nothing before it.' using errcode = '22023'; end if;

  select string_agg(quote_ident(a.attname), ', ' order by a.attnum), string_agg('r.' || quote_ident(a.attname), ', ' order by a.attnum)
    into v_cols, v_values
  from pg_catalog.pg_attribute a
  where a.attrelid = ('public.' || quote_ident(h.table_name))::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
    and h.before ? a.attname::text and a.attname <> all (array['id', 'created_at', 'created_by', 'updated_at']);

  execute format('select exists (select 1 from public.%I where id::text = $1)', h.table_name) into v_exists using h.row_id;
  if v_exists then
    execute format('update public.%1$I set (%2$s) = (select %3$s from jsonb_populate_record(null::public.%1$I, $1) r) where id::text = $2', h.table_name, v_cols, v_values)
      using h.before, h.row_id;
  else
    execute format('insert into public.%1$I (id, %2$s) overriding system value select r.id, %3$s from jsonb_populate_record(null::public.%1$I, $1) r', h.table_name, v_cols, v_values)
      using h.before;
  end if;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Only an admin can restore this' using errcode = '42501'; end if;
  return h.label;
end;
$$;
revoke execute on function public.restore_version(bigint) from public, anon;
grant execute on function public.restore_version(bigint) to authenticated;

-- ---------------------------------------------------------------------------
-- Searches that run in the background, and what they found
-- ---------------------------------------------------------------------------

create table public.search_jobs (
  id         uuid primary key default gen_random_uuid(),
  product_id bigint not null references public.products (id) on delete cascade,
  countries  text[] not null check (cardinality(countries) >= 1 and public.short_texts(countries, 60, 60)),
  request    jsonb not null check (jsonb_typeof(request) = 'object' and char_length(request::text) <= 30000),
  status     text not null default 'running' check (status in ('running', 'done', 'stopped', 'failed')),
  current    text,
  results    jsonb not null default '[]'::jsonb check (jsonb_typeof(results) = 'array'), -- [{ country, found, added, error }]
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger stamp_search_jobs before insert or update on public.search_jobs for each row execute function public.stamp_row();

create table public.competitor_suggestions (
  id                 bigint generated always as identity primary key,
  product_id         bigint not null references public.products (id) on delete cascade,
  job_id             uuid references public.search_jobs (id) on delete set null,
  company            text not null check (char_length(company) between 1 and 45),
  company_key        text generated always as (lower(btrim(company))) stored,
  product_name       text not null check (char_length(product_name) between 1 and 60),
  country            text check (char_length(country) <= 60),
  url                text not null check (url ~ '^https://' and char_length(url) <= 500),
  description        text check (char_length(description) <= 600),
  claims             text[] not null default '{}' check (public.short_texts(claims, 30, 60)),
  specs              jsonb not null default '{}'::jsonb check (jsonb_typeof(specs) = 'object' and char_length(specs::text) <= 8000),
  status             text not null default 'new' check (status in ('new', 'approved', 'rejected')),
  reason             text check (char_length(reason) <= 300),
  library_product_id bigint references public.products (id) on delete set null,
  reviewed_by        uuid references public.profiles (id) on delete set null,
  reviewed_at        timestamptz,
  created_by         uuid references public.profiles (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- A company that was turned down does not come back with the next search.
  unique (product_id, company_key)
);
create trigger stamp_competitor_suggestions before insert or update on public.competitor_suggestions for each row execute function public.stamp_row();

-- ---------------------------------------------------------------------------
-- When did a customer open a link? Only the moment, nothing about the visitor.
-- ---------------------------------------------------------------------------

create table public.share_opens (
  id        bigint generated always as identity primary key,
  share_id  uuid not null references public.shares (id) on delete cascade,
  opened_at timestamptz not null default now()
);
create index share_opens_share on public.share_opens (share_id, opened_at desc);

create or replace function public.open_share(p_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_content jsonb;
begin
  select s.content into v_content from public.shares s where s.id = p_id and s.expires_at > now();
  if v_content is null then return null; end if;
  -- Colleagues who are signed in do not count, and a reload does not count twice.
  if (select auth.uid()) is null
     and not exists (select 1 from public.share_opens o where o.share_id = p_id and o.opened_at > now() - interval '5 minutes')
     and (select count(*) from public.share_opens o where o.share_id = p_id) < 1000 then
    insert into public.share_opens (share_id) values (p_id);
  end if;
  return v_content;
end;
$$;
revoke execute on function public.open_share(uuid) from public;
grant execute on function public.open_share(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Access rules
-- ---------------------------------------------------------------------------

alter table public.change_log             enable row level security;
alter table public.search_jobs            enable row level security;
alter table public.competitor_suggestions enable row level security;
alter table public.share_opens            enable row level security;
revoke all on public.change_log, public.search_jobs, public.competitor_suggestions, public.share_opens from anon, authenticated;
grant select on public.change_log, public.share_opens to authenticated;
grant select, insert, update on public.search_jobs, public.competitor_suggestions to authenticated;

create policy "members read history" on public.change_log for select to authenticated using (public.has_role('viewer'));
create policy "members read opens" on public.share_opens for select to authenticated using (public.has_role('viewer'));

create policy "members read jobs" on public.search_jobs for select to authenticated using (public.has_role('viewer'));
create policy "editors add jobs" on public.search_jobs for insert to authenticated with check (public.has_role('editor'));
create policy "editors update jobs" on public.search_jobs for update to authenticated using (public.has_role('editor')) with check (public.has_role('editor'));

create policy "members read suggestions" on public.competitor_suggestions for select to authenticated using (public.has_role('viewer'));
create policy "editors add suggestions" on public.competitor_suggestions for insert to authenticated with check (public.has_role('editor'));
create policy "editors review suggestions" on public.competitor_suggestions for update to authenticated using (public.has_role('editor')) with check (public.has_role('editor'));
