import { createClient } from "npm:@supabase/supabase-js@2";

const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const validCoord=(v:unknown,limit:number)=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=limit;
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("Origin")||"";
 const allowedOrigin=origin==="https://whatsshop.app"||origin==="https://www.whatsshop.app"||origin==="https://whatsshop.lovable.app"||/^https:\/\/[a-z0-9-]+\.lovable\.app$/.test(origin);
 const corsHeaders:Record<string,string>={
  "Access-Control-Allow-Origin":allowedOrigin?origin:"https://whatsshop.app",
  "Access-Control-Allow-Methods":"POST, OPTIONS",
  "Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type, x-ober-partner-key, idempotency-key",
  "Access-Control-Max-Age":"86400",
  "Vary":"Origin",
 };
 const respond=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store",...corsHeaders}});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:corsHeaders});
 if(req.method!=="POST")return respond({error:"Method not allowed."},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const paymentMethod=Deno.env.get("OBER_DRIVER_PAYMENT_METHOD")||"cash";
 if(!url||!anon||!service)return respond({error:"Server configuration incomplete."},503);

 const auth=req.headers.get("Authorization")||"";if(!auth.startsWith("Bearer "))return respond({error:"Authentication required."},401);
 const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:authError}=await userClient.auth.getUser();if(authError||!user)return respond({error:"Invalid session."},401);
 let body:Record<string,unknown>;try{body=await req.json();}catch{return respond({error:"Invalid JSON."},400);}
 const orderId=String(body.order_id||"");if(!orderId||orderId.length>120)return respond({error:"Invalid order ID."},400);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:vaultPartnerKey,error:vaultPartnerKeyError}=await admin.rpc("get_ober_integration_secret",{p_name:"OBER_PARTNER_API_KEY"});
 const oberKey=Deno.env.get("OBER_PARTNER_API_KEY")||String(vaultPartnerKey||"");
 if(vaultPartnerKeyError||!oberKey||!["cash","bank_transfer"].includes(paymentMethod))return respond({error:"OBER partner/payment settings are not configured."},503);
 const {data:visibleOrder,error:visibleError}=await userClient.from("orders").select("id,owner_uid").eq("id",orderId).maybeSingle();
 if(visibleError||!visibleOrder)return respond({error:"Order access denied."},403);
 if(visibleOrder.owner_uid!==user.id){
  const {data:isPlatformAdmin,error:adminCheckError}=await userClient.rpc("is_platform_admin");
  if(adminCheckError||isPlatformAdmin!==true)return respond({error:"Only the store owner or a platform administrator can request OBER delivery."},403);
 }
 const {data:order,error:orderError}=await admin.from("orders").select("*").eq("id",orderId).maybeSingle();
 if(orderError||!order)return respond({error:"Order not found."},404);
 // Delivered orders are terminal. Never allow a replayed voucher action,
 // stale dashboard state, or direct function call to create another driver offer.
 if(order.status==="completed"||String(order.external_delivery_status||"")==="delivered")return respond({error:"Este pedido ya fue entregado y está FINALIZADO. No se puede volver a solicitar un conductor."},409);
 if(order.status!=="confirmed")return respond({error:"The merchant must confirm the order before requesting OBER."},409);
 if(order.delivery_preference!=="ober")return respond({error:"This order was not assigned to OBER at checkout."},409);
 if(!["verified","not_required"].includes(String(order.payment_status)))return respond({error:"The merchandise payment must be verified before requesting OBER."},409);
 if(!String(order.customer_name||"").trim()||!String(order.customer_phone||"").trim())return respond({error:"El pedido necesita nombre y teléfono del cliente para solicitar OBER."},422);
 if(order.external_delivery_id && !["no_driver","searching"].includes(String(order.external_delivery_status)))return respond({delivery_id:order.external_delivery_id,status:order.external_delivery_status,reused:true});
 // Replay searching orders so OBER can immediately retry dispatch for the same
 // confirmed order when a driver reconnects or refreshes GPS.
 if(!validCoord(order.delivery_latitude,90)||!validCoord(order.delivery_longitude,180))return respond({error:"El cliente debe compartir una ubicación GPS válida antes de solicitar OBER."},422);
 // GPS is the routing source of truth. Some checkout flows persist the pin but
 // leave customer_address empty; never block dispatch when valid coordinates exist.
 const deliveryAddress=String(order.customer_address||body.delivery_address||"").trim() ||
  `Ubicación GPS del cliente (${Number(order.delivery_latitude).toFixed(6)}, ${Number(order.delivery_longitude).toFixed(6)})`;
 const {data:store,error:storeError}=await admin.from("stores").select("id,owner_uid,store_name,store_address,city,latitude,longitude,store_country_code,country_code,updated_at").eq("id",order.store_id).maybeSingle();
 if(storeError||!store)return respond({error:"Store pickup information unavailable."},422);
 if(!validCoord(store.latitude,90)||!validCoord(store.longitude,180)||!store.city||!(store.store_country_code||store.country_code))return respond({error:"El comercio debe transmitir su GPS y tener ciudad y país configurados antes de solicitar Ober."},422);
 // Keep the partner payload independent of optional catalog columns such as variant.
 // The order item table is the source of truth; an unavailable optional column must
 // never prevent a paid and confirmed delivery request from being dispatched.
 const {data:items,error:itemsError}=await admin.from("order_items").select("product_name,quantity").eq("order_id",orderId);
 if(itemsError){
  console.error("Unable to load OBER order items", {orderId, code:itemsError.code, message:itemsError.message, details:itemsError.details, hint:itemsError.hint});
  return respond({error:"No se pudieron cargar los productos del pedido para OBER. El pedido sigue confirmado; vuelve a intentar."},500);
 }
 // WhatsShop does not maintain a public "currencies" table. Derive the ISO-4217
 // minor-unit exponent locally so delivery dispatch does not depend on a
 // nonexistent relation. NIO and most currencies use 2 decimal places.
 const currencyCode=String(order.currency||"").toUpperCase();
 if(!/^[A-Z]{3}$/.test(currencyCode))return respond({error:"La moneda del pedido no es válida para OBER."},422);
 // OBER's currencies table is authoritative for this integration. It currently
 // configures NIO with minor_unit=0 (whole-córdoba amounts), so match that
 // contract rather than applying the generic ISO decimal convention.
 const zeroDecimalCurrencies=new Set(["BIF","CLP","DJF","GNF","ISK","JPY","KMF","KRW","NIO","PYG","RWF","UGX","UYI","VND","VUV","XAF","XOF","XPF"]);
 const threeDecimalCurrencies=new Set(["BHD","IQD","JOD","KWD","LYD","OMR","TND"]);
 const currencyExponent=zeroDecimalCurrencies.has(currencyCode)?0:threeDecimalCurrencies.has(currencyCode)?3:2;

 const approvedAt=order.updated_at||new Date().toISOString();
 const payload={
  external_order_id:order.id,external_store_id:store.id,store_name:store.store_name||"WhatsShop",
  customer_name:order.customer_name,customer_phone:order.customer_phone,
  pickup_address:[store.store_address,store.city].filter(Boolean).join(", "),
  pickup_latitude:Number(store.latitude),pickup_longitude:Number(store.longitude),
  delivery_address:deliveryAddress,delivery_latitude:Number(order.delivery_latitude),delivery_longitude:Number(order.delivery_longitude),
  items:(items||[]).map((item)=>({name:item.product_name,quantity:item.quantity})),
  merchant_approved_at:approvedAt,currency_code:order.currency,currency_exponent:currencyExponent,
  country_calling_code:store.store_country_code||store.country_code,city_name:store.city,driver_payment_method:paymentMethod,
 };
 const endpoint=Deno.env.get("OBER_PARTNER_API_URL")||"https://xttnnyykvhbajfkqjuxx.supabase.co/functions/v1/partner-create-external-delivery";
 // Reuse the stable order idempotency key: OBER recognizes an existing no_driver
 // delivery and atomically restarts its driver search instead of creating a duplicate.
 const dispatchIdempotencyKey=order.id;
 const previousDeliveryId=String(order.external_delivery_id||"");
 let response:Response;try{response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json","x-ober-partner-key":oberKey,"Idempotency-Key":dispatchIdempotencyKey},body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});}catch{return respond({error:"OBER no está disponible temporalmente. El pedido sigue confirmado; vuelve a intentar el llamado al chofer."},502);}
 const result=await response.json().catch(()=>({}));
 if(!response.ok||!result.delivery?.id){
  console.error("OBER partner dispatch rejected", {status:response.status, error:result.error||"No delivery reference returned", orderId});
  return respond({error:result.error||"OBER no pudo aceptar la solicitud de delivery.",upstream_status:response.status},502);
 }
 const delivery=result.delivery;
 const persistReference = async () => admin.from("orders").update({
  external_delivery_provider:"ober",external_delivery_id:delivery.id,
  external_delivery_status:String(delivery.status||"searching"),
  external_delivery_fee:Number(result.quote?.fee_minor??delivery.delivery_fee_minor)/Math.pow(10,currencyExponent),
  external_delivery_fee_minor:Number(result.quote?.fee_minor??delivery.delivery_fee_minor),
  external_delivery_driver_payout_minor:result.quote?.driver_payout_minor??null,
  external_delivery_platform_fee_minor:result.quote?.platform_fee_minor??null,
  external_delivery_distance_meters:result.quote?.distance_meters??null,
  external_delivery_pricing_rule_id:result.quote?.pricing_rule_id??null,
  external_delivery_pricing_snapshot:result.quote?.snapshot??null,
  external_delivery_currency:order.currency,external_delivery_payment_method:paymentMethod,
  external_delivery_requested_at:new Date().toISOString(),external_delivery_updated_at:new Date().toISOString(),
 }).eq("id",orderId).eq("external_delivery_id",previousDeliveryId).select("external_delivery_id").maybeSingle();
 let {data:updatedOrder,error:updateError}=await persistReference();
 // A webhook or a concurrent retry may have persisted the same reference first.
 // Always read back before reporting failure; retry once only while the original
 // empty/previous reference is still present, and never overwrite a different ID.
 const readPersistedReference = async () => admin.from("orders")
  .select("external_delivery_id,external_delivery_provider,external_delivery_status")
  .eq("id",orderId).maybeSingle();
 let {data:latest,error:latestError}=await readPersistedReference();
 if(latestError || latest?.external_delivery_id!==delivery.id) {
  const currentId=String(latest?.external_delivery_id||"");
  if(!latestError && (currentId==="" || currentId===previousDeliveryId)) {
   const retry=await persistReference();
   updatedOrder=retry.data; updateError=retry.error;
   const verified=await readPersistedReference();
   latest=verified.data; latestError=verified.error;
  }
 }
 if(latestError || latest?.external_delivery_id!==delivery.id || latest?.external_delivery_provider!=="ober") {
  console.error("OBER accepted delivery but WhatsShop reference recovery failed",{orderId,updateCode:updateError?.code||null});
  return respond({error:"OBER accepted the request, but WhatsShop could not verify the saved delivery reference. The request was not repeated; contact support with order "+orderId+"."},500);
 }
 const dispatch=result.dispatch&&typeof result.dispatch==="object"?result.dispatch:null;
 return respond({
  delivery_id:delivery.id,status:delivery.status,
  driver_offer_created:dispatch?.driver_offer_created===true,
  dispatch_attempted:dispatch?.dispatch_attempted===true,
  dispatch_error:dispatch?.dispatch_error??null,
  offer_expires_at:dispatch?.offer_expires_at??null,
  offered_service_code:dispatch?.offered_service_code??null,
  fee_minor:result.quote?.fee_minor??delivery.delivery_fee_minor,
  currency:order.currency,quote:result.quote,
 });
});