-- Run after all migrations: psql -v ON_ERROR_STOP=1 -f supabase/tests/brands.sql
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000aa', 'admin2@daar-om.nl'), ('00000000-0000-0000-0000-0000000000ee', 'editor2@giordanoglobal.com');
update public.profiles set role = 'admin' where email = 'admin2@daar-om.nl';
do $$ begin
  assert not exists (select 1 from public.products p join public.brands b on b.id = p.brand_id where p.brand <> b.name);
  assert (select count(*) = 1 and bool_and(logo_path is not null and website is not null) from public.brands where is_own);
  assert (select count(*) from public.brands) = (select count(distinct lower(btrim(brand))) from public.products);
end $$;
set local role authenticated;
do $$
declare v_id bigint; v_brand bigint; v_kuhl bigint; v_log bigint;
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ee"}', true);
  select id into v_kuhl from public.brands where name = 'Kuhl';
  insert into public.products (brand, name) values (' KUHL ', 'X') returning id into v_id;
  assert (select brand = 'Kuhl' and brand_id = v_kuhl from public.products where id = v_id), 'known brand is linked';
  update public.products set brand = 'New Maker', country = 'Peru' where id = v_id;
  select brand_id into v_brand from public.products where id = v_id;
  assert (select name = 'New Maker' and country = 'Peru' and not is_own from public.brands where id = v_brand), 'new brand is made';
  -- Renaming shows on every product, can be undone, and does not make a second brand.
  update public.brands set name = 'Better Maker' where id = v_brand;
  select max(id) into v_log from public.change_log where table_name = 'brands' and row_id = v_brand::text;
  assert (select brand = 'Better Maker' and brand_id = v_brand from public.products where id = v_id);
  perform public.restore_version(v_log);
  assert (select brand = 'New Maker' and brand_id = v_brand from public.products where id = v_id), 'rename undone';
  assert (select count(*) = 0 from public.brands where name = 'Better Maker');
  delete from public.products where id = v_id;
  perform public.restore_version((select max(id) from public.change_log where table_name = 'products' and row_id = v_id::text));
  assert (select brand_id = v_brand from public.products where id = v_id), 'deleted product keeps its brand';
  begin insert into public.brands (name) values ('kuhl'); raise exception 'double brand'; exception when unique_violation then null; end;
  -- Our own brand is for admins.
  update public.brands set country = 'X' where is_own;
  assert (select count(*) = 0 from public.brands where is_own and country = 'X');
  begin insert into public.brands (name, is_own) values ('Fake', true); raise exception 'editor made an own brand'; exception when insufficient_privilege then null; end;
  begin delete from public.brands where id = v_kuhl; raise exception 'brand deleted'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000aa"}', true);
  update public.brands set country = 'Italy' where is_own;
  assert (select country = 'Italy' from public.brands where is_own);
end $$;
reset role;
set local role anon;
do $$ begin begin perform 1 from public.brands; raise exception 'anon reads brands'; exception when insufficient_privilege then null; end; end $$;
rollback;
\echo ok
