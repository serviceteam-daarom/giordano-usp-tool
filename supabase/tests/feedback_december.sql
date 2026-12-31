-- Run on an empty copy after all migrations: psql -v ON_ERROR_STOP=1 -f supabase/tests/feedback_december.sql
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'admin@daar-om.nl'), ('00000000-0000-0000-0000-00000000000e', 'editor@giordanoglobal.com');
update public.profiles set role = 'admin' where email = 'admin@daar-om.nl';
set local role authenticated;
do $$
declare v_id bigint; v_log bigint; v_share uuid; n int;
begin
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000e"}', true);
  -- An editor changes and deletes a competitor, and gets both back.
  insert into public.products (brand, name, raw_text) values ('Test Co', 'Crate', 'page') returning id into v_id;
  update public.products set tray_weight_g = 150, extras = '{"Doors":"2"}' where id = v_id;
  update public.products set tray_weight_g = 999, updated_at = now() where id = v_id;
  select max(id) into v_log from public.change_log where row_id = v_id::text;
  assert (select changed_columns = array['tray_weight_g'] and changed_by_name = 'editor' and not before ? 'raw_text' from public.change_log where id = v_log);
  perform public.restore_version(v_log);
  assert (select tray_weight_g = 150 and raw_text = 'page' from public.products where id = v_id);
  delete from public.products where id = v_id;
  select max(id) into v_log from public.change_log where row_id = v_id::text;
  perform public.restore_version(v_log);
  assert (select tray_weight_g = 150 and extras ->> 'Doors' = '2' and raw_text = 'page' from public.products where id = v_id), 'restore after delete';
  -- An editor cannot restore a Giordano product.
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', true);
  update public.products set name = 'Changed' where slug = 'standard-tray';
  select max(id) into v_log from public.change_log;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000e"}', true);
  begin perform public.restore_version(v_log); raise exception 'editor restored an own product'; exception when insufficient_privilege then null; end;
  begin insert into public.change_log (table_name,row_id,label,action) values ('products','1','x','insert'); raise exception 'log is writable'; exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a"}', true);
  perform public.restore_version(v_log);
  assert (select name = 'Standard Tray' from public.products where slug = 'standard-tray');
  -- Groups and comparisons too.
  update public.product_groups set name = 'X' where id = 1;
  perform public.restore_version((select max(id) from public.change_log));
  assert (select name = 'Egg trays' from public.product_groups where id = 1);
  insert into public.comparisons (name, product_ids) values ('C', '{1,2}');
  delete from public.comparisons where name = 'C';
  perform public.restore_version((select max(id) from public.change_log));
  assert exists (select 1 from public.comparisons where name = 'C');
  -- A rejected company does not come back.
  insert into public.competitor_suggestions (product_id, company, product_name, url, status) values (1, 'Acme', 'T', 'https://a.example', 'rejected');
  insert into public.competitor_suggestions (product_id, company, product_name, url) values (1, ' ACME', 'T', 'https://b.example') on conflict (product_id, company_key) do nothing;
  assert (select count(*) = 1 from public.competitor_suggestions);
  -- Opens: colleagues do not count, visitors do, a reload does not count twice.
  insert into public.shares (title, content) values ('S', '{"v":2}') returning id into v_share;
  perform public.open_share(v_share);
  assert (select count(*) = 0 from public.share_opens);
  perform set_config('test.share', v_share::text, true);
end $$;
reset role; set local role anon;
select set_config('request.jwt.claims', '{}', true);
select public.open_share(current_setting('test.share')::uuid), public.open_share(current_setting('test.share')::uuid);
do $$ begin
  begin perform count(*) from public.share_opens; raise exception 'anon reads opens'; exception when insufficient_privilege then null; end;
  begin perform count(*) from public.change_log; raise exception 'anon reads history'; exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin assert (select count(*) = 1 from public.share_opens); end $$;
rollback;
\echo ok
