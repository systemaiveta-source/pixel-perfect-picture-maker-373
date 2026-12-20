import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders={
 "Access-Control-Allow-Origin":"*",
 "Access-Control-Allow-Headers":"authorization, apikey, x-client-info, content-type",
 "Access-Control-Allow-Methods":"POST, OPTIONS",
 "Access-Control-Max-Age":"86400",
};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{
 ...corsHeaders,"Content-Type":"application/json","Cache-Control":"no-store",
}});
Deno.serve(async(req:Request)=>{
 // A 204 response must not contain a body. Returning json({}, 204) throws
 // in the Edge Runtime, causing every browser preflight to fail with HTTP 500.
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:corsHeaders});
 if(req.method!=="POST")return json({error:"Method not allowed."},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!service)return json({error:"Server configuration incomplete."},503);
 let body:Record<string,unknown>;try{body=await req.json();}catch{return json({error:"Invalid JSON."},400);}
 const trackingCode=String(body.tracking_code||"").trim();
 const action=String(body.action||"").trim();
 const storeId=String(body.store_id||"").trim();
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 if(!uuid.test(trackingCode)||! /^[a-zA-Z0-9_-]{1,120}$/.test(storeId))return json({error:"Invalid tracking reference."},400);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:tracking,error:trackingError}=await admin.from("order_tracking")
  .select("order_id,store_id").eq("tracking_code",trackingCode).eq("store_id",storeId).maybeSingle();
 if(trackingError)return json({error:"Unable to validate order tracking."},500);
 if(!tracking)return json({error:"Order tracking not found."},404);
 const {data:order,error:orderError}=await admin.from("orders")
  .select("id,status,payment_status,delivery_preference,customer_address,delivery_latitude,delivery_longitude,external_delivery_provider,external_delivery_id,external_delivery_status,external_delivery_updated_at").eq("id",tracking.order_id).eq("store_id",storeId).maybeSingle();
 if(orderError)return json({error:"Unable to load order."},500);
 if(!order)return json({error:"Order not found."},404);
 if(order.external_delivery_provider!=="ober"||!order.external_delivery_id){
  if(action)return json({error:"This order has no active Ober delivery."},409);
  if(order.delivery_preference!=="ober")return json({delivery:null});
  // Keep the customer inside Ober from the moment the order is submitted.
  // Merchant payment review happens first; driver search begins after approval.
  const readyForDispatch=order.status==="confirmed"&&["verified","not_required"].includes(String(order.payment_status));
  return json({delivery:{
   status:readyForDispatch?"awaiting_dispatch":"awaiting_merchant",
   delivery_address:order.customer_address||"Dirección de entrega",
   delivery_latitude:order.delivery_latitude==null?null:Number(order.delivery_latitude),
   delivery_longitude:order.delivery_longitude==null?null:Number(order.delivery_longitude),
   driver:null,location:null,
  }});
 }
 const {data:partnerKey,error:keyError}=await admin.rpc("get_ober_integration_secret",{p_name:"OBER_PARTNER_API_KEY"});
 const key=Deno.env.get("OBER_PARTNER_API_KEY")||String(partnerKey||"");
 if(!key)return json({error:"Ober tracking integration is not configured."},503);
 if(keyError)console.warn("Ober partner key loaded from configured environment fallback.");
 if(action){
  if(action!=="report_payment"&&action!=="rate")return json({error:"Unsupported customer delivery action."},400);
  const actionEndpoint=Deno.env.get("OBER_PARTNER_CUSTOMER_ACTION_URL")||"https://xttnnyykvhbajfkqjuxx.supabase.co/functions/v1/partner-external-delivery-customer-action";
  const payload:Record<string,unknown>={action,external_order_id:order.id,external_store_id:storeId};
  if(action==="rate"){payload.rating=body.rating;payload.comment=body.comment;}
  let actionResponse:Response;
  try{
   actionResponse=await fetch(actionEndpoint,{method:"POST",headers:{"Content-Type":"application/json","x-ober-partner-key":key},
    body:JSON.stringify(payload),signal:AbortSignal.timeout(8000)});
  }catch{return json({error:"Ober customer action is temporarily unavailable."},502);}
  const actionResult=await actionResponse.json().catch(()=>({}));
  if(!actionResponse.ok)return json({error:actionResult.error||"Unable to complete Ober customer action."},actionResponse.status);
  return json(actionResult);
 }
 const endpoint=Deno.env.get("OBER_PARTNER_TRACKING_URL")||"https://xttnnyykvhbajfkqjuxx.supabase.co/functions/v1/partner-public-delivery-tracking";
 let response:Response;
 try{
  response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json","x-ober-partner-key":key},
   body:JSON.stringify({external_order_id:order.id,external_store_id:storeId,tracking_code:trackingCode}),
   signal:AbortSignal.timeout(8000)});
 }catch{return json({error:"Ober tracking is temporarily unavailable."},502);}
 const result=await response.json().catch(()=>({}));
 if(!response.ok)return json({error:"Unable to retrieve Ober delivery tracking."},502);
 return json({delivery:result.delivery??null});
});
