import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const hex=(bytes:ArrayBuffer)=>[...new Uint8Array(bytes)].map(v=>v.toString(16).padStart(2,"0")).join("");
async function hmac(secret:string,message:string){const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);return hex(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(message)));}
function equal(a:string,b:string){if(a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}

Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return json({error:"Method not allowed."},405);
 const url=Deno.env.get("SUPABASE_URL"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!service)return json({error:"Webhook configuration incomplete."},503);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:vaultSecret,error:secretError}=await admin.rpc("get_ober_integration_secret",{p_name:"OBER_WEBHOOK_SECRET"});
 const secret=Deno.env.get("OBER_WEBHOOK_SECRET")||String(vaultSecret||"");
 if(secretError||!secret)return json({error:"Webhook configuration incomplete."},503);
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
 const {data:result,error:applyError}=await admin.rpc("apply_ober_delivery_webhook_event",{
  p_event_id:eventId,p_order_id:orderId,p_delivery_id:String(event.delivery_id||""),p_status:status
 });
 if(applyError)return json({error:"Unable to apply delivery event."},500);
 if(result?.not_found)return json({error:"Order or delivery reference not found."},404);
 return json(result);
});