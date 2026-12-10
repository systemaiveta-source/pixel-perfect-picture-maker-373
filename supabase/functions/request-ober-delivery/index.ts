import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const validCoord=(v:unknown,limit:number)=>typeof v==="number"&&Number.isFinite(v)&&Math.abs(v)<=limit;
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return json({error:"Method not allowed."},405);
 const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY")??Deno.env.get("SUPABASE_PUBLISHABLE_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const paymentMethod=Deno.env.get("OBER_DRIVER_PAYMENT_METHOD")||"cash";
 if(!url||!anon||!service)return json({error:"Server configuration incomplete."},503);

 const auth=req.headers.get("Authorization")||"";if(!auth.startsWith("Bearer "))return json({error:"Authentication required."},401);
 const userClient=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:authError}=await userClient.auth.getUser();if(authError||!user)return json({error:"Invalid session."},401);
 let body:Record<string,unknown>;try{body=await req.json();}catch{return json({error:"Invalid JSON."},400);}
 const orderId=String(body.order_id||"");if(!orderId||orderId.length>120)return json({error:"Invalid order ID."},400);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:vaultPartnerKey,error:vaultPartnerKeyError}=await admin.rpc("get_ober_integration_secret",{p_name:"OBER_PARTNER_API_KEY"});
 const oberKey=Deno.env.get("OBER_PARTNER_API_KEY")||String(vaultPartnerKey||"");
 if(vaultPartnerKeyError||!oberKey||!["cash","bank_transfer"].includes(paymentMethod))return json({error:"OBER partner/payment settings are not configured."},503);
 const {data:visibleOrder,error:visibleError}=await userClient.from("orders").select("id,owner_uid").eq("id",orderId).maybeSingle();
 if(visibleError||!visibleOrder||visibleOrder.owner_uid!==user.id)return json({error:"Order access denied."},403);
 const {data:order,error:orderError}=await admin.from("orders").select("*").eq("id",orderId).maybeSingle();
 if(orderError||!order)return json({error:"Order not found."},404);
 if(order.status!=="confirmed")return json({error:"The merchant must confirm the order before requesting OBER."},409);
 if(order.delivery_preference!=="ober")return json({error:"This order was not assigned to OBER at checkout."},409);
 if(!["verified","not_required"].includes(String(order.payment_status)))return json({error:"The merchandise payment must be verified before requesting OBER."},409);
 if(order.external_delivery_id)return json({delivery_id:order.external_delivery_id,status:order.external_delivery_status,reused:true});
 if(!validCoord(order.delivery_latitude,90)||!validCoord(order.delivery_longitude,180))return json({error:"The customer must share a valid delivery GPS location first."},422);
 const {data:store,error:storeError}=await admin.from("stores").select("id,owner_uid,store_name,store_address,city,latitude,longitude,store_country_code,country_code").eq("id",order.store_id).maybeSingle();
 if(storeError||!store)return json({error:"Store pickup information unavailable."},422);
 if(!validCoord(store.latitude,90)||!validCoord(store.longitude,180))return json({error:"The store must configure its pickup location on the map."},422);
 const {data:items,error:itemsError}=await admin.from("order_items").select("product_name,variant,quantity").eq("order_id",orderId);
 if(itemsError)return json({error:"Unable to load order items."},500);
 const {data:currency,error:currencyError}=await admin.from("currencies").select("minor_unit").eq("code",order.currency).maybeSingle();
 if(currencyError||!currency)return json({error:"Order currency is not configured for OBER."},422);

 const approvedAt=order.updated_at||new Date().toISOString();
 const payload={
  external_order_id:order.id,external_store_id:store.id,store_name:store.store_name||"WhatsShop",
  customer_name:order.customer_name,customer_phone:order.customer_phone,
  pickup_address:[store.store_address,store.city].filter(Boolean).join(", "),
  pickup_latitude:Number(store.latitude),pickup_longitude:Number(store.longitude),
  delivery_address:order.customer_address,delivery_latitude:Number(order.delivery_latitude),delivery_longitude:Number(order.delivery_longitude),
  items:(items||[]).map((item)=>({name:item.product_name,variant:item.variant,quantity:item.quantity})),
  merchant_approved_at:approvedAt,currency_code:order.currency,currency_exponent:Number(currency.minor_unit),
  country_calling_code:store.store_country_code||store.country_code,city_name:store.city,driver_payment_method:paymentMethod,
 };
 const endpoint=Deno.env.get("OBER_PARTNER_API_URL")||"https://xttnnyykvhbajfkqjuxx.supabase.co/functions/v1/partner-create-external-delivery";
 let response:Response;try{response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json","x-ober-partner-key":oberKey,"Idempotency-Key":order.id},body:JSON.stringify(payload),signal:AbortSignal.timeout(12000)});}catch{return json({error:"OBER is temporarily unreachable. The order remains confirmed; retry delivery dispatch."},502);}
 const result=await response.json().catch(()=>({}));
 if(!response.ok||!result.delivery?.id)return json({error:result.error||"OBER could not accept the delivery request."},502);
 const delivery=result.delivery;
 const {data:updatedOrder,error:updateError}=await admin.from("orders").update({
  external_delivery_provider:"ober",external_delivery_id:delivery.id,
  external_delivery_fee:Number(result.quote?.fee_minor??delivery.delivery_fee_minor)/Math.pow(10,Number(currency.minor_unit)),
  external_delivery_fee_minor:Number(result.quote?.fee_minor??delivery.delivery_fee_minor),
  external_delivery_driver_payout_minor:result.quote?.driver_payout_minor??null,
  external_delivery_platform_fee_minor:result.quote?.platform_fee_minor??null,
  external_delivery_distance_meters:result.quote?.distance_meters??null,
  external_delivery_pricing_rule_id:result.quote?.pricing_rule_id??null,
  external_delivery_pricing_snapshot:result.quote?.snapshot??null,
  external_delivery_currency:order.currency,external_delivery_payment_method:paymentMethod,
  external_delivery_requested_at:new Date().toISOString(),external_delivery_updated_at:new Date().toISOString(),
 }).eq("id",orderId).eq("external_delivery_id","").select("external_delivery_id").maybeSingle();
 if(updateError)return json({error:"OBER accepted the request, but WhatsShop could not save the delivery reference. Contact support with order "+orderId+"."},500);
 if(!updatedOrder?.external_delivery_id){
  const {data:latest,error:latestError}=await admin.from("orders").select("external_delivery_id,external_delivery_status").eq("id",orderId).maybeSingle();
  if(latestError||latest?.external_delivery_id!==delivery.id)return json({error:"OBER accepted the request, but the delivery reference was not persisted in WhatsShop. Contact support with order "+orderId+"."},500);
 }
 return json({delivery_id:delivery.id,status:delivery.status,fee_minor:result.quote?.fee_minor??delivery.delivery_fee_minor,currency:order.currency,quote:result.quote});
});