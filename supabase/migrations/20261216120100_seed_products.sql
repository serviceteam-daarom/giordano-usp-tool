-- Starting library: Giordano's own trays, four competitors, three comparisons
-- and four sample visitor questions. Sources are listed per product.

insert into public.products
  (slug, brand, name, is_own, image_path, logo_path, source_url, egg_size, eggs_per_tray, material,
   tray_weight_g, footprint_mm, customisation, key_benefit, handling, intended_use, data_origin, extras, field_notes)
values
  ('standard-tray', 'Giordano Global', 'Standard Tray', true,
   'img/products/standard-tray.webp', 'img/brands/giordano.png',
   'https://giordanoglobal.com/products/egg-handling/standard-tray/',
   'Up to 64 g', 30, 'Virgin HDPE', 145, '299 × 299', 'RAL colours and optional logo tag',
   'Reinforced edges and UV stabilisation', 'Stackable', 'Small and medium chicken eggs', 'Giordano Global',
   '{"UV protection":"UV stabilised","Tray height":"50 mm","Logo tag":"Optional","Warranty":"1 year","Weight tolerance":"±3 g","Recycled material":"Virgin HDPE","Standard packing":"5,000 trays","Hygiene treatment":"Optional BSA treatment","20 ft container":"55,000 trays","Product code":"0410004.50"}',
   '{"Eggs per tray":"Counted from the product image."}'),

  ('jumbo-2-0-tray', 'Giordano Global', 'Jumbo 2.0 Tray', true,
   'img/products/jumbo-2-0-tray.webp', 'img/brands/giordano.png',
   'https://giordanoglobal.com/products/egg-handling/jumbo-2-0-tray/',
   '90 g limit unclear', 30, 'Virgin HDPE', 145, '299 × 299', 'RAL colours and optional logo tag',
   'Reinforced edges and UV stabilisation', 'Stackable', 'Medium to extra large eggs', 'Giordano Global',
   '{"UV protection":"UV stabilised","Tray height":"50 mm","Logo tag":"Optional","Warranty":"1 year","Weight tolerance":"±3 g","Recycled material":"Virgin HDPE","Standard packing":"5,000 trays","Hygiene treatment":"Optional BSA treatment","20 ft container":"55,000 trays","Product code":"0410009.50"}',
   '{"Eggs per tray":"Counted from the product image.","Egg size":"The product description and specification disagree. Confirm with Giordano."}'),

  ('xl-tray', 'Giordano Global', 'XL Tray', true,
   'img/products/xl-tray.webp', 'img/brands/giordano.png',
   'https://giordanoglobal.com/products/egg-handling/xl-tray/',
   'Up to 160 g', 20, 'HDPE', 150, '299 × 299', 'RAL colours and optional logo tag',
   'Flexible support for larger eggs', 'Stackable', 'Turkey, duck and goose eggs', 'Giordano Global',
   '{"Tray height":"50 mm","Logo tag":"Optional","Warranty":"1 year","Weight tolerance":"±3 g","Standard packing":"5,000 trays","20 ft container":"55,000 trays","Product code":"0411005.51"}',
   '{}'),

  ('bypc-30-cell', 'Baoyanchengxiang', '30 Cell Egg Tray', false,
   'img/products/bypc-30-cell.webp', 'img/brands/bypc.webp',
   'https://www.poultryplastic.com/egg-tray-and-crate/egg-transport-crate-and-egg-tray/plastic-30-cell-egg-tray.html',
   'Medium to large', 30, 'PP', 150, '290 × 290', 'Custom colours',
   'Individual grooves for egg protection', 'Stackable', 'Chicken eggs', 'BYPC',
   '{"Tray height":"40 mm"}', '{}'),

  ('eco-filler-flat', 'EggCartons.com', 'ECO Filler Flat', false,
   'img/products/eco-filler-flat.webp', 'img/brands/eggcartons.png',
   'https://www.eggcartons.com/products/plastic-egg-tray-30-cell',
   '43–57 g', 30, 'Recycled PP', 90.7, '285.8 × 279.4', 'Custom orders from 20,000 trays',
   'Lightweight, BPA free plastic', null, 'Chicken eggs', 'EggCartons.com',
   '{"Logo tag":"Custom orders only","Recycled material":"Recycled PP","BPA free":"BPA free","Cell dimensions":"38.1 × 50.8 mm","Order minimum for customisation":"20,000 trays"}',
   '{}'),

  ('kuhl-washable-5x6', 'Kuhl', 'Washable 5×6', false,
   'img/products/kuhl-washable-5x6.webp', 'img/brands/kuhl.png',
   'https://www.eggcartons.com/products/plastic-egg-tray-washable',
   '43–57 g', 30, 'Recycled PP', 164.4, '292.1 × 292.1', 'No customisation',
   'Washable 5 × 6 layout', 'Washable', 'Chicken eggs', 'EggCartons.com',
   '{"Logo tag":"No customisation","Recycled material":"Recycled PP","Cell dimensions":"38.1 × 50.8 mm","Order minimum for customisation":"No customisation"}',
   '{}'),

  ('kuhl-stk-30', 'Kuhl', 'STK-30', false,
   'img/products/kuhl-stk-30.webp', 'img/brands/kuhl.png',
   'https://www.eggcartons.com/products/plastic-egg-tray-stackable',
   '43–57 g', 30, 'Recycled PP', 187.1, '292.1 × 292.1', 'No customisation',
   'Stackable, multicolour packs', 'Stackable', 'Chicken eggs', 'EggCartons.com',
   '{"Logo tag":"No customisation","Recycled material":"Recycled PP","Cell dimensions":"38.1 × 50.8 mm","Order minimum for customisation":"No customisation","Product code":"STK-30"}',
   '{}');

create or replace function pg_temp.pid(p_slug text) returns bigint language sql as $$
  select id from public.products where slug = p_slug
$$;

insert into public.comparisons (name, product_ids, position) values
  ('Standard trays',     array[pg_temp.pid('standard-tray'), pg_temp.pid('kuhl-stk-30'), pg_temp.pid('bypc-30-cell')], 0),
  ('Recycled materials', array[pg_temp.pid('standard-tray'), pg_temp.pid('eco-filler-flat'), pg_temp.pid('kuhl-washable-5x6')], 1),
  ('Large egg formats',  array[pg_temp.pid('xl-tray'), pg_temp.pid('bypc-30-cell'), pg_temp.pid('kuhl-stk-30')], 2);

insert into public.questions (product_id, question, is_sample) values
  (pg_temp.pid('standard-tray'),  'Can I use the Standard Tray for 62 g eggs?', true),
  (pg_temp.pid('standard-tray'),  'Can we add our logo to the tray?', true),
  (pg_temp.pid('xl-tray'),        'Which tray fits duck eggs?', true),
  (pg_temp.pid('jumbo-2-0-tray'), 'Is the Jumbo 2.0 suitable for eggs above 90 g?', true);
