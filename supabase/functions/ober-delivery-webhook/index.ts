import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const hex=(bytes:ArrayBuffer)=>[...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,"0")).join("");
async function hmac(secret:string,message:string){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return hex(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(message)));}
function equal(a:string,b:string){if(a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}

Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return json({error:"Method not allowed."},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),secret=Deno.env.get("OBER_WEBHOOK_SECRET");
 if(!url||!service||!secret)return json({error:"Webhook configuration incomplete."},503);
 const raw=await req.text();if(raw.length>32_000)return json({error:"Payload too large."},413);
 const timestamp=req.headers.get("x-ober-timestamp")||"",signature=req.headers.get("x-ober-signature")||"";
 const seconds=Number(timestamp);
 if(!Number.isInteger(seconds)||Math.abs(Date.now()/1000-seconds)>300)return json({error:"Expired webhook."},401);
 const expected=await hmac(secret,timestamp+"."+raw);
 if(!equal(signature,expected))return json({error:"Invalid webhook signature."},401);
 let event:Record<string,unknown>;try{event=JSON.parse(raw);}catch{return json({error:"Invalid JSON."},400);}
 const eventId=String(event.event_id||"").slice(0,160),orderId=String(event.external_order_id||"").slice(0,120);
 const status=String(event.status||"");
 const allowed=["searching","accepted","at_pickup","picked_up","in_transit","delivered","cancelled","no_driver"];
 if(!eventId||!orderId||!allowed.includes(status))return json({error:"Invalid event."},400);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:order,error:lookupError}=await admin.from("orders").select("id,external_delivery_provider,external_delivery_id,external_delivery_status").eq("id",orderId).eq("external_delivery_provider","ober").maybeSingle();
 if(lookupError)return json({error:"Unable to locate order."},500);
 if(!order||!order.external_delivery_id)return json({error:"Order not found."},404);
 if(String(event.delivery_id||"")!==order.external_delivery_id)return json({error:"Delivery reference does not match this WhatsShop order."},409);
 const {error:receiptError}=await admin.from("ober_delivery_webhook_events").insert({event_id:eventId,order_id:orderId,event_type:status});
 if(receiptError?.code==="23505")return json({received:true,duplicate:true});
 if(receiptError)return json({error:"Unable to record event."},500);
 const allowedPrevious:Record<string,string[]> = {
  searching:["not_requested","dispatch_pending","searching"],
  accepted:["not_requested","dispatch_pending","searching","accepted"],
  at_pickup:["not_requested","dispatch_pending","searching","accepted","at_pickup"],
  picked_up:["not_requested","dispatch_pending","searching","accepted","at_pickup","picked_up"],
  in_transit:["not_requested","dispatch_pending","searching","accepted","at_pickup","picked_up","in_transit"],
  delivered:["not_requested","dispatch_pending","searching","accepted","at_pickup","picked_up","in_transit","delivered"],
  cancelled:["not_requested","dispatch_pending","searching","accepted","at_pickup","picked_up","in_transit","cancelled"],
  no_driver:["not_requested","dispatch_pending","searching","no_driver"],
 };
 const {error:updateError}=await admin.from("orders").update({external_delivery_status:status,external_delivery_updated_at:new Date().toISOString()})
  .eq("id",orderId).eq("external_delivery_id",String(event.delivery_id||""))
  .in("external_delivery_status",allowedPrevious[status]||[]);
 if(updateError){await admin.from("ober_delivery_webhook_events").delete().eq("event_id",eventId);return json({error:"Unable to update delivery status."},500);}
 return json({received:true,stale_event_ignored:!allowedPrevious[status]?.includes(String(order.external_delivery_status||"not_requested"))});
});