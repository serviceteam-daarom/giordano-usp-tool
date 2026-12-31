-- Brands: name, logo, website and country. Every product belongs to one brand.
-- products.brand stays as the name on screen and always follows the brand, so
-- everything that already uses it keeps working.

create table public.brands (
  id         bigint generated always as identity primary key,
  name       text not null check (char_length(btrim(name)) between 1 and 45),
  -- "KUHL" and "Kuhl" are the same brand.
  name_key   text generated always as (lower(btrim(name))) stored unique,
  is_own     boolean not null default false,
  logo_path  text check (char_length(logo_path) <= 300),
  website    text check (website is null or (website ~ '^https://' and char_length(website) <= 500)),
  country    text check (char_length(country) <= 60),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger stamp_brands before insert or update on public.brands for each row execute function public.stamp_row();

-- One brand per name. Country and logo come from its products; a website is not
-- guessed, because many competitors were found on a marketplace.
insert into public.brands (name, is_own, logo_path, country, website)
select (array_agg(btrim(brand) order by id))[1], bool_or(is_own),
       (array_agg(logo_path order by id) filter (where logo_path is not null))[1],
       mode() within group (order by country),
       case when bool_or(is_own) then 'https://giordanoglobal.com/' end
from public.products group by lower(btrim(brand));

alter table public.products add column brand_id bigint references public.brands (id);
-- Linking is not a change someone made: keep it out of the history.
alter table public.products disable trigger user;
update public.products p set brand_id = b.id, brand = b.name from public.brands b where b.name_key = lower(btrim(p.brand));
alter table public.products enable trigger user;
alter table public.products alter column brand_id set not null;
create index products_brand on public.products (brand_id);

-- A product with a new brand name gets a new brand; a known name gets linked.
create or replace function public.link_brand()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  b public.brands;
begin
  if new.brand_id is not null and (tg_op = 'INSERT' or new.brand_id is distinct from old.brand_id) then
    select * into b from public.brands where id = new.brand_id;
  end if;
  if b.id is null then
    select * into b from public.brands where name_key = lower(btrim(new.brand));
  end if;
  if b.id is null then
    insert into public.brands (name, is_own, country) values (btrim(new.brand), new.is_own, new.country)
    on conflict (name_key) do nothing;
    select * into b from public.brands where name_key = lower(btrim(new.brand));
  end if;
  new.brand_id := b.id;
  new.brand := b.name;
  return new;
end;
$$;
create trigger link_brand before insert or update of brand, brand_id on public.products for each row execute function public.link_brand();

-- A new name for the brand shows on all its products.
create or replace function public.rename_brand()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  update public.products set brand = new.name where brand_id = new.id and brand <> new.name;
  return null;
end;
$$;
create trigger rename_brand after update of name on public.brands for each row when (old.name is distinct from new.name) execute function public.rename_brand();
revoke execute on function public.link_brand() from public, anon, authenticated;
revoke execute on function public.rename_brand() from public, anon, authenticated;

-- Same rights as products: editors manage competitors, admins our own brand.
alter table public.brands enable row level security;
revoke all on public.brands from anon, authenticated;
grant select, insert, update on public.brands to authenticated;
create policy "members read brands" on public.brands for select to authenticated using (public.has_role('viewer'));
create policy "editors add brands" on public.brands for insert to authenticated
  with check (public.has_role('admin') or (public.has_role('editor') and not is_own));
create policy "editors update brands" on public.brands for update to authenticated
  using (public.has_role('admin') or (public.has_role('editor') and not is_own))
  with check (public.has_role('admin') or (public.has_role('editor') and not is_own));

-- History for brands too.
alter table public.change_log drop constraint change_log_table_name_check;
alter table public.change_log add constraint change_log_table_name_check check (table_name in ('products', 'product_groups', 'comparisons', 'brands'));
create trigger log_brands after insert or update or delete on public.brands for each row execute function public.log_change();

-- Logos have their own place. Nobody can upload to it directly: only the server
-- writes here, after it cleaned the file, because an SVG can contain scripts.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('brand-logos', 'brand-logos', true, 524288, array['image/png', 'image/webp', 'image/svg+xml'])
on conflict (id) do nothing;
