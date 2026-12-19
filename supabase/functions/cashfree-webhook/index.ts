import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.120.1";
function respond(body:unknown,status=200){return new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}})}
function encoded(buffer:ArrayBuffer){return btoa(String.fromCharCode(...new Uint8Array(buffer)))}
function equal(a:string,b:string){
 const x=new TextEncoder().encode(a),y=new TextEncoder().encode(b);if(x.length!==y.length)return false;
 let result=0;for(let i=0;i<x.length;i++)result|=x[i]^y[i];return result===0;
}
Deno.serve(async req=>{
 if(req.method!=="POST")return respond({error:"Not allowed"},405);
 const secret=Deno.env.get("CASHFREE_CLIENT_SECRET")||"";
 const id=Deno.env.get("CASHFREE_CLIENT_ID")||"";
 const url=Deno.env.get("SUPABASE_URL")||"";
 const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 const mode=Deno.env.get("CASHFREE_ENV")==="production"?"production":"sandbox";
 if(!secret||!id||!url||!key)return respond({error:"Gateway not configured"},503);
 const raw=await req.text();
 if(raw.length>65536)return respond({error:"Payload too large"},413);
 const stamp=req.headers.get("x-webhook-timestamp")||"";
 const signature=req.headers.get("x-webhook-signature")||"";
 if(!/^\d{9,13}$/.test(stamp)||!signature)return respond({error:"Missing signature"},401);
 const stamped=Number(stamp);const millis=stamp.length>=13?stamped:stamped*1000;
 if(!Number.isFinite(millis)||Math.abs(Date.now()-millis)>10*60*1000)return respond({error:"Webhook timestamp expired"},401);
 const cryptoKey=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const digest=await crypto.subtle.sign("HMAC",cryptoKey,new TextEncoder().encode(stamp+raw));
 if(!equal(encoded(digest),signature))return respond({error:"Signature mismatch"},401);
 let event:Record<string,unknown>;
 try{const data:unknown=JSON.parse(raw);if(!data||typeof data!=="object"||Array.isArray(data))throw Error();event=data as Record<string,unknown>}catch{return respond({error:"Invalid JSON"},400)}
 const data=event.data as Record<string,unknown>|undefined;
 const order=data?.order as Record<string,unknown>|undefined;
 const gatewayOrderId=typeof order?.order_id==="string"?order.order_id:"";
 if(!/^fqr_[0-9a-f]{25}$/.test(gatewayOrderId))return respond({ok:true,ignored:true});
 const admin=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const attempt=await admin.from("payment_attempts").select("id,order_id,amount_paise,status").eq("provider_order_id",gatewayOrderId).maybeSingle();
 if(attempt.error)return respond({error:"Database unavailable"},503);
 if(!attempt.data)return respond({ok:true,ignored:true});
 const pgApi=mode==="production"?"https://api.cashfree.com/pg":"https://sandbox.cashfree.com/pg";
 const verify=await fetch(pgApi+"/orders/"+encodeURIComponent(gatewayOrderId),{headers:{"x-client-id":id,"x-client-secret":secret,"x-api-version":"2025-01-01"}});
 if(!verify.ok)return respond({error:"Provider verification unavailable"},502);
 const gateway=await verify.json();
 const expected=Number(attempt.data.amount_paise);
 if(gateway.order_status==="PAID"&&gateway.order_currency==="INR"&&Math.round(Number(gateway.order_amount)*100)===expected){
  const update=await admin.from("orders").update({payment_status:"paid",payment_method:"cashfree",updated_at:new Date().toISOString()}).eq("id",attempt.data.order_id).eq("payment_status","unpaid");
  if(update.error)return respond({error:"Payment write failed"},503);
  const status=await admin.from("payment_attempts").update({status:"success",updated_at:new Date().toISOString()}).eq("id",attempt.data.id);
  if(status.error)return respond({error:"Payment attempt update failed"},503);
 }
 return respond({ok:true});
});
