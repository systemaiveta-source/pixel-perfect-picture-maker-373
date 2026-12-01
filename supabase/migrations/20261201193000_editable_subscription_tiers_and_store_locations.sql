alter table public.stores
  add column if not exists store_address text not null default '',
  add column if not exists city text not null default '',
  add column if not exists region text not null default '',
  add column if not exists latitude double precision,
  add column if not exists longitude double precision;

create index if not exists stores_public_location_idx
  on public.stores (latitude, longitude)
  where published = true and status = 'active' and latitude is not null and longitude is not null;

update public.platform_settings
set subscription_plans = jsonb_build_array(
  jsonb_build_object('id','trial-month','label','Mes de prueba','durationMonths',1,'priceUsd',1,'annualDiscountPercent',0,'description','Primer mes de prueba por $1','features',to_jsonb(array['Acceso durante 30 días','Hasta 25 productos','Catálogo digital y pedidos por WhatsApp']),'plan','free','enabled',true),
  jsonb_build_object('id','initial','label','Inicial','durationMonths',1,'priceUsd',10,'annualDiscountPercent',20,'description','Para comenzar a vender con tu propio catálogo.','features',to_jsonb(array['Hasta 25 productos','Hasta 2 fotos por producto','20 MB en fotografías optimizadas','Enlace único /tienda/tu-marca','1 agente con WhatsApp propio']),'plan','free','enabled',true),
  jsonb_build_object('id','gold','label','Oro','durationMonths',1,'priceUsd',15,'annualDiscountPercent',20,'description','Para comercios en crecimiento.','features',to_jsonb(array['Hasta 40 productos','Hasta 3 fotos por producto','250 MB de almacenamiento','Analítica de productos consultados','Hasta 2 agentes con WhatsApp propio']),'plan','pro','enabled',true),
  jsonb_build_object('id','business','label','Empresarial','durationMonths',1,'priceUsd',20,'annualDiscountPercent',20,'description','Para equipos y negocios con inventario amplio.','features',to_jsonb(array['Hasta 250 productos','Hasta 5 fotos por producto','1 GB de almacenamiento','Respaldos y exportación CSV Meta','Hasta 5 agentes con WhatsApp propio']),'plan','business','enabled',true),
  jsonb_build_object('id','corporate','label','Corporativo','durationMonths',1,'priceUsd',35,'annualDiscountPercent',20,'description','Para operaciones con múltiples agentes y tiendas.','features',to_jsonb(array['Hasta 5,000 productos','Hasta 8 fotos por producto','2 GB de almacenamiento','Inventario compartido entre tiendas','Hasta 10 agentes con WhatsApp propio','Panel central de pedidos y existencias']),'plan','enterprise','enabled',true)
),
updated_at = now()
where id = 'plans';
