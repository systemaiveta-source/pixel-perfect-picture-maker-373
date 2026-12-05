create or replace function public.submit_store_verification_request(
  p_store_id text,
  p_duration_months integer,
  p_receipt_image_url text,
  p_reference_number text,
  p_payment_method_id text,
  p_payment_method_name text,
  p_payment_method_details text,
  p_payment_checkout_url text,
  p_owner_name text,
  p_owner_email text,
  p_whatsapp_number text,
  p_documents jsonb
)
returns setof public.payment_requests
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_store public.stores%rowtype;
  v_method jsonb;
  v_amount numeric(10,2);
  v_doc_count integer;
  v_identity_count integer;
  v_business_count integer;
  v_request public.payment_requests%rowtype;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión para enviar la solicitud.' using errcode='28000'; end if;
  if p_duration_months not in (1,12) then raise exception 'Selecciona una duración válida para la verificación.'; end if;
  if coalesce(trim(p_receipt_image_url),'') = '' then raise exception 'Adjunta el comprobante de pago.'; end if;
  if coalesce(trim(p_payment_method_id),'') = '' then raise exception 'Selecciona un método de pago.'; end if;

  select * into v_store from public.stores s where s.id=p_store_id and s.owner_uid=v_uid for update;
  if not found then raise exception 'La tienda no existe o no pertenece a tu cuenta.' using errcode='42501'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_store_id));

  select m.method_item into v_method
  from public.platform_settings ps
  cross join lateral jsonb_array_elements(case when jsonb_typeof(ps.payment_methods)='array' then ps.payment_methods else '[]'::jsonb end) as m(method_item)
  where ps.id='plans' and m.method_item->>'id'=p_payment_method_id
    and coalesce((m.method_item->>'enabled')::boolean,false)
    and coalesce((m.method_item->>'verification')::boolean,false) limit 1;
  if v_method is null then raise exception 'El método de pago ya no está habilitado para la insignia azul. Actualiza la página y vuelve a seleccionarlo.'; end if;

  if jsonb_typeof(p_documents) <> 'array' then raise exception 'Adjunta la identificación y el registro comercial.'; end if;
  select count(*),count(*) filter(where d.document_type='identity'),count(*) filter(where d.document_type='business_registration')
    into v_doc_count,v_identity_count,v_business_count
  from jsonb_to_recordset(p_documents) as d(document_type text,storage_path text);
  if v_doc_count<>2 or v_identity_count<>1 or v_business_count<>1 then raise exception 'Se requiere exactamente una identificación y un registro comercial.'; end if;

  if exists (
    select 1 from jsonb_to_recordset(p_documents) as d(document_type text,storage_path text)
    where coalesce(d.storage_path,'') not like v_uid::text || '/%'
       or d.document_type not in ('identity','business_registration')
       or not exists(select 1 from storage.objects o where o.bucket_id='store-verification-documents' and o.name=d.storage_path)
  ) then raise exception 'No se encontró uno de los archivos cargados. Vuelve a adjuntar los documentos.'; end if;

  if exists(select 1 from public.payment_requests pr where pr.store_id=p_store_id and pr.request_type='verification' and pr.status='pending') then
    raise exception 'Ya existe una solicitud de verificación pendiente para esta tienda.';
  end if;

  v_amount:=case when p_duration_months=1 then 8 else 84 end;
  insert into public.store_verification_documents(store_id,owner_uid,document_type,storage_path,status)
  select p_store_id,v_uid,d.document_type,d.storage_path,'pending'
  from jsonb_to_recordset(p_documents) as d(document_type text,storage_path text);

  insert into public.payment_requests(uid,owner_name,owner_email,whatsapp_number,store_id,store_name,plan,amount_usd,duration_months,request_type,bank_name,bank_account,payment_method_id,payment_method_name,payment_checkout_url,reference_number,receipt_image_url,status)
  values(v_uid,left(coalesce(p_owner_name,''),160),left(coalesce(p_owner_email,''),240),left(coalesce(p_whatsapp_number,''),80),p_store_id,v_store.store_name,'free',v_amount,p_duration_months,'verification',left(coalesce(p_payment_method_name,''),120),left(coalesce(p_payment_method_details,''),240),left(p_payment_method_id,100),left(coalesce(p_payment_method_name,''),120),left(coalesce(p_payment_checkout_url,''),500),left(coalesce(p_reference_number,''),120),left(p_receipt_image_url,1000),'pending')
  returning * into v_request;
  return next v_request;
end;
$function$;
revoke all on function public.submit_store_verification_request(text,integer,text,text,text,text,text,text,text,text,text,jsonb) from public,anon;
grant execute on function public.submit_store_verification_request(text,integer,text,text,text,text,text,text,text,text,text,jsonb) to authenticated;
