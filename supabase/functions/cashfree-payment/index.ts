import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createClient} from "npm:@supabase/supabase-js@2.120.1";

// Cashfree credentials are read only from Supabase Edge Function secrets.
// Only the guest order token grants access to a specific order; no browser secret.
const allowedOrigins=new Set(["https://fqr.shahdhairyah.in","https://fqr.sdhairyah.workers.dev","http://localhost:5173","http://localhost:4173"]);
function reply(payload:unknown,status=200,origin=""){
 const headers:Record<string,string>={"content-type":"application/json; charset=utf-8","cache-control":"no-store","vary":"Origin","access-control-allow-headers":"authorization, apikey, content-type, x-client-info","access-control-allow-methods":"POST, OPTIONS"};
 if(allowedOrigins.has(origin))headers["access-control-allow-origin"]=origin;
 return new Response(JSON.stringify(payload),{status,headers});
}
function config(){
 const id=Deno.env.get("CASHFREE_CLIENT_ID")||"";
 const secret=Deno.env.get("CASHFREE_CLIENT_SECRET")||"";
 const mode=Deno.env.get("CASHFREE_ENV")==="production"?"production":"sandbox";
 const supabaseUrl=Deno.env.get("SUPABASE_URL")||"";
 const adminKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
 return {id,secret,mode,supabaseUrl,adminKey,configured:!!(id&&secret&&supabaseUrl&&adminKey)};
}
type Order={id:string;guest_token:string;total_paise:number;status:string;payment_status:string;restaurant_id:string;customer_name:string|null;table_id:string};
function api(mode:string){return mode==="production"?"https://api.cashfree.com/pg":"https://sandbox.cashfree.com/pg"}
function headers(id:string,secret:string){return {"content-type":"application/json","x-client-id":id,"x-client-secret":secret,"x-api-version":"2025-01-01"}}
async function gateway(url:string,init:RequestInit){
 const r=await fetch(url,init);
 const data=await r.json().catch(()=>({}));
 if(!r.ok)throw new Error("Cashfree returned HTTP "+r.status);
 return data;
}
function randomOrderId(){return "fqr_"+crypto.randomUUID().replaceAll("-","").slice(0,25)}
Deno.serve(async(req)=>{
 const origin=req.headers.get("origin")||"";
 if(origin&&!allowedOrigins.has(origin))return reply({error:"Origin not allowed."},403,origin);
 if(req.method==="OPTIONS")return reply({},200,origin);
 if(req.method!=="POST")return reply({error:"Method not allowed."},405,origin);
 const c=config();
 if(!c.configured)return reply({configured:false,error:"Online payment gateway is not configured. Please pay at the counter."},200,origin);
 try{
  const raw=await req.text();if(raw.length>4000)return reply({error:"Request too large."},413,origin);
  let body:Record<string,unknown>;
  try{const value:unknown=JSON.parse(raw);if(!value||typeof value!=="object"||Array.isArray(value))throw Error();body=value as Record<string,unknown>}catch{return reply({error:"Invalid JSON."},400,origin)}
  const action=body.action;
  const token=typeof body.guest_token==="string"?body.guest_token:"";
  if(!/^[0-9a-f-]{36}$/i.test(token))return reply({error:"Invalid order token."},400,origin);
  const admin=createClient(c.supabaseUrl,c.adminKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const result=await admin.from("orders").select("id,guest_token,total_paise,status,payment_status,restaurant_id,customer_name,table_id").eq("guest_token",token).maybeSingle();
  if(result.error||!result.data)return reply({error:"Order not found."},404,origin);
  const order=result.data as Order;
  if(action==="verify"){
   if(order.payment_status==="paid")return reply({paid:true,configured:true},200,origin);
   const r=await admin.from("payment_attempts").select("id,provider_order_id,amount_paise,status").eq("order_id",order.id).order("created_at",{ascending:false}).limit(1);
   if(r.error)return reply({error:"Could not read payment history."},500,origin);
   const attempt=r.data?.[0];
   if(!attempt)return reply({paid:order.payment_status==="paid",configured:true},200,origin);
   const data=await gateway(api(c.mode)+"/orders/"+encodeURIComponent(attempt.provider_order_id),{method:"GET",headers:headers(c.id,c.secret)});
   if(data.order_status==="PAID"&&Math.round(Number(data.order_amount)*100)===Number(order.total_paise)){
    const paid=await admin.from("orders").update({payment_status:"paid",payment_method:"cashfree",updated_at:new Date().toISOString()}).eq("id",order.id).eq("payment_status","unpaid").select("id");
    if(paid.error)return reply({error:"Unable to record verified payment."},500,origin);
    await admin.from("payment_attempts").update({status:"success",updated_at:new Date().toISOString()}).eq("id",attempt.id);
    return reply({paid:true,configured:true},200,origin);
   }
   return reply({paid:order.payment_status==="paid",configured:true},200,origin);
  }
  if(action!=="create")return reply({error:"Unknown action."},400,origin);
  if(order.payment_status==="paid"||order.status==="cancelled")return reply({error:"This order is already paid or cancelled."},409,origin);
  if(order.total_paise<100||order.total_paise>100000000)return reply({error:"Payment amount out of range."},400,origin);
  const phone=typeof body.customer_phone==="string"?body.customer_phone.trim():"";
  if(!/^[6-9][0-9]{9}$/.test(phone))return reply({error:"Enter a valid 10-digit Indian mobile number to pay online."},400,origin);
  const existing=await admin.from("payment_attempts").select("provider_order_id,payment_session_id,status").eq("order_id",order.id).in("status",["initiated","pending"]).order("created_at",{ascending:false}).limit(1);
  if(existing.error)return reply({error:"Unable to check payment attempts."},500,origin);
  if(existing.data?.[0]?.payment_session_id){
   const last=existing.data[0];
   // Verify the previous attempt before reusing its session.
   const previous=await gateway(api(c.mode)+"/orders/"+encodeURIComponent(last.provider_order_id),{method:"GET",headers:headers(c.id,c.secret)});
   if(previous.order_status==="PAID")return reply({error:"Payment already completed. Click Check payment status."},409,origin);
   if(previous.order_status==="ACTIVE")return reply({configured:true,payment_session_id:last.payment_session_id,mode:c.mode},200,origin);
  }
  const {data:tableRow,error:tableError}=await admin.from("dining_tables").select("qr_token").eq("id",order.table_id).single();
  if(tableError||!tableRow?.qr_token)return reply({error:"Ordering table is no longer available."},409,origin);
  const providerOrderId=randomOrderId();
  const input={order_id:providerOrderId,order_amount:Number((order.total_paise/100).toFixed(2)),order_currency:"INR",customer_details:{customer_id:order.id,customer_phone:phone,customer_name:typeof body.customer_name==="string"?body.customer_name.slice(0,80):order.customer_name||"Guest"},order_meta:{return_url:"https://fqr.shahdhairyah.in/order/"+encodeURIComponent(tableRow.qr_token)+"?payment=return"}};
  const session=await gateway(api(c.mode)+"/orders",{method:"POST",headers:headers(c.id,c.secret),body:JSON.stringify(input)});
  if(!session.payment_session_id)return reply({error:"Payment provider did not return a checkout session."},502,origin);
  const insert=await admin.from("payment_attempts").insert({order_id:order.id,provider_order_id:providerOrderId,payment_session_id:session.payment_session_id,status:"pending",amount_paise:order.total_paise});
  if(insert.error)return reply({error:"Checkout created, but its record could not be saved. Contact staff before retrying."},500,origin);
  return reply({configured:true,payment_session_id:session.payment_session_id,mode:c.mode},200,origin);
 }catch(e){
  console.error("cashfree-payment",e instanceof Error?e.message:"unexpected");
  return reply({error:"Payment service is temporarily unavailable. Please use cash payment or try again."},502,origin);
 }
});
