import {useCallback,useEffect,useMemo,useState,type FormEvent} from 'react';
import {supabase} from './supabase';
type Dish={id:string;category_id:string;name:string;description:string;price_paise:number;image_url:string|null;is_vegetarian:boolean};
type Category={id:string;name:string;sort_order:number};
type Catalog={table:{id:string;label:string;capacity:number};restaurant:{name:string;slug:string;gst_bps:number};outlet:{name:string;address:string|null};categories:Category[];items:Dish[]};
type GuestOrder={id:string;order_no:number;guest_token:string;status:string;payment_status:string;payment_method:string|null;subtotal_paise:number;tax_paise:number;roundoff_paise:number;total_paise:number;gst_bps:number;created_at:string;table_label:string;restaurant_name:string;items:{name:string;quantity:number;line_total_paise:number}[]};
const amount=(p:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(p/100);
const fmt=(v:string)=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(new Date(v));
const guestKey=(token:string)=>'fqr-guest-'+token;
const follow=['placed','accepted','preparing','ready','served'];
const safeString=(e:unknown)=>e instanceof Error?e.message:'Could not complete this request. Please try again.';
declare global{interface Window{Cashfree?:(config:{mode:'sandbox'|'production'})=>{checkout:(config:{paymentSessionId:string;redirectTarget?:string})=>Promise<unknown>}}}
async function getCashfreeSdk(){if(window.Cashfree)return;await new Promise<void>((resolve,reject)=>{
 const existing=document.getElementById('fqr-cashfree-sdk') as HTMLScriptElement|null;
 if(existing){existing.addEventListener('load',()=>resolve(),{once:true});existing.addEventListener('error',()=>reject(new Error('Checkout unavailable')),{once:true});return}
 const tag=document.createElement('script');tag.id='fqr-cashfree-sdk';tag.src='https://sdk.cashfree.com/js/v3/cashfree.js';tag.onload=()=>resolve();tag.onerror=()=>reject(new Error('Unable to load Cashfree checkout'));document.head.appendChild(tag);
})}
export default function GuestMenu({token}:{token:string}){
 const [catalog,setCatalog]=useState<Catalog|null>(null);
 const [filter,setFilter]=useState('all');const [search,setSearch]=useState('');
 const [cart,setCart]=useState<Record<string,number>>({});
 const [name,setName]=useState('');const [notes,setNotes]=useState('');const [phone,setPhone]=useState('');
 const [guestToken,setGuestToken]=useState(()=>sessionStorage.getItem(guestKey(token))||'');
 const [order,setOrder]=useState<GuestOrder|null>(null);
 const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [message,setMessage]=useState('');
 const [cartOpen,setCartOpen]=useState(false);
 const [,setGatewayReady]=useState<boolean|null>(null);
 const loadCatalog=useCallback(async()=>{
  if(!supabase){setError('Ordering is temporarily unavailable.');setLoading(false);return}
  const {data,error:e}=await supabase.rpc('table_catalog',{p_qr_token:token});
  if(e)setError(e.message);
  else if(!data)setError('This table link is not active. Ask the restaurant for an updated QR code.');
  else setCatalog(data as Catalog);
  setLoading(false);
 },[token]);
 const updateOrder=useCallback(async()=>{
  if(!supabase||!guestToken)return;
  const {data,error:e}=await supabase.rpc('guest_order_status',{p_guest_token:guestToken});
  if(e){setError(e.message);return}
  if(data)setOrder(data as GuestOrder);
 },[guestToken]);
 useEffect(()=>{void loadCatalog()},[loadCatalog]);
 useEffect(()=>{void updateOrder();const timer=setInterval(()=>{if(document.visibilityState==='visible')void updateOrder()},8000);return()=>clearInterval(timer)},[updateOrder]);
 useEffect(()=>{if(!guestToken||!supabase)return;const params=new URLSearchParams(window.location.search);if(params.get('payment')==='return'){setMessage('Checking payment status with the server…');void checkPayment()}},[guestToken]);
 const display=useMemo(()=>catalog?.items.filter(d=>(filter==='all'||d.category_id===filter)&&(d.name.toLowerCase().includes(search.toLowerCase())||d.description?.toLowerCase().includes(search.toLowerCase())))||[],[catalog,filter,search]);
 const chosen=useMemo(()=>catalog?.items.filter(d=>cart[d.id]>0)||[],[cart,catalog]);
 const count=Object.values(cart).reduce((a,b)=>a+b,0);
 const subtotal=chosen.reduce((a,d)=>a+d.price_paise*cart[d.id],0);
 const tax=Math.floor(subtotal*(catalog?.restaurant.gst_bps||0)/10000+.5);
 const preRounded=subtotal+tax;
 const roundedTotal=Math.floor((preRounded+50)/100)*100;
 const roundoff=roundedTotal-preRounded;
 function qty(id:string,delta:number){setCart(c=>({...c,[id]:Math.max(0,Math.min(30,(c[id]||0)+delta))}));setError('')}
 async function submit(e:FormEvent){e.preventDefault();if(!supabase||!catalog||!count||busy)return;
  setBusy(true);setError('');setMessage('');
  try{
   const {data,error:e}=await supabase.rpc('place_table_order',{p_qr_token:token,p_items:chosen.map(d=>({id:d.id,quantity:cart[d.id]})),p_name:name.trim()||null,p_notes:notes.trim()||null});
   if(e)throw new Error(e.message);if(!data?.guest_token)throw new Error('Order reference was not returned.');
   sessionStorage.setItem(guestKey(token),data.guest_token);setGuestToken(data.guest_token);
   setCart({});setCartOpen(false);setMessage('Order created. Complete online payment or pay at the counter to send it to the kitchen.');await updateOrder();
  }catch(err){setError(safeString(err))}
  finally{setBusy(false)}
 }
 async function checkPayment(){if(!supabase||!guestToken)return;try{
  const {data,error:e}=await supabase.functions.invoke('cashfree-payment',{body:{action:'verify',guest_token:guestToken}});
  if(e)throw new Error((data as {error?:string}|null)?.error||e.message);
  if(data?.paid){setMessage('Payment confirmed! Your order has been sent to the kitchen.');await updateOrder()}
  else if(data?.configured===false){setGatewayReady(false);setMessage('Online payment setup is pending. Please pay at the counter.')}
  else setMessage('Payment is not yet marked successful. If you paid, check again or ask the cashier.');
 }catch(e){setError(safeString(e))}}
 async function payOnline(){if(!supabase||!guestToken||busy)return;setBusy(true);setError('');
  try{
   const {data,error:e}=await supabase.functions.invoke('cashfree-payment',{body:{action:'create',guest_token:guestToken,customer_name:name.trim()||'Guest',customer_phone:phone,table_token:token}});
   if(e){if(data?.error)throw new Error(data.error);throw new Error(e.message)}
   if(data?.configured===false){setGatewayReady(false);setMessage('Online payments are not configured yet. Pay at the counter.');return}
   if(!data?.payment_session_id)throw new Error(data?.error||'Could not create checkout.');
   setGatewayReady(true);
   await getCashfreeSdk();if(!window.Cashfree)throw new Error('Cashfree checkout did not load.');
   const sdk=window.Cashfree({mode:data.mode==='production'?'production':'sandbox'});
   await sdk.checkout({paymentSessionId:data.payment_session_id,redirectTarget:'_self'});
  }catch(err){setError(safeString(err))}
  finally{setBusy(false)}
 }
 if(loading)return <div className="guest-loading"><div className="ws-spinner"/><span>Preparing your menu…</span></div>;
 if(!catalog)return <main className="guest-no-table"><h1>Table not found</h1><p>{error||'Please scan a valid table QR code.'}</p><a href="/">Back to FQR</a></main>;
 return <div className="guest-app"><header className="guest-header"><div className="guest-brand"><span className="guest-brand-symbol">✳</span><span>FQR<span className="guest-green">.</span></span></div><div className="guest-table-tag">{catalog.table.label}</div></header>
 <section className="guest-banner"><div className="guest-kicker">GOOD FOOD. GREAT MOMENTS.</div><h1>{catalog.restaurant.name}</h1><p>{catalog.outlet.name}{catalog.outlet.address?' · '+catalog.outlet.address:''}</p><span>Welcome to your table — explore, order, enjoy.</span></section>
 {error&&<div role="alert" className="guest-notice guest-error">{error}<button onClick={()=>setError('')} aria-label="Dismiss">×</button></div>}
 {message&&<div role="status" className="guest-notice">{message}<button onClick={()=>setMessage('')} aria-label="Dismiss">×</button></div>}
 {guestToken&&order?<main className="guest-progress"><span className="guest-kicker">{order.payment_status==='paid'?'PAYMENT CONFIRMED · KITCHEN NOTIFIED':'ORDER RECEIVED · AWAITING PAYMENT'}</span><h2>Order #{order.order_no}</h2><p>{order.restaurant_name} · {order.table_label} · {fmt(order.created_at)}</p><div className="guest-track">{follow.map((status,i)=><div key={status} className={order.payment_status==='paid'&&follow.indexOf(order.status)>=i?'done':''}><span>{order.payment_status==='paid'&&follow.indexOf(order.status)>=i?'✓':String(i+1)}</span><small>{status.toUpperCase()}</small></div>)}</div>{order.payment_status!=='paid'&&order.status!=='cancelled'&&<div className="guest-payment-gate"><strong>Payment required before preparation</strong><p>Your order is saved. The kitchen receives it only after Cashfree verifies online payment or a cashier confirms cash received.</p></div>}<section className="guest-bill"><div className="guest-bill-head"><h3>Order receipt</h3><span className={'op-stage '+order.status}>{order.status.toUpperCase()}</span></div>{order.items.map((it,i)=><div className="guest-bill-line" key={i}><span>{it.quantity} × {it.name}</span><strong>{amount(it.line_total_paise)}</strong></div>)}<div className="guest-bill-line"><span>Subtotal</span><strong>{amount(order.subtotal_paise)}</strong></div><div className="guest-bill-line"><span>GST ({order.gst_bps/100}%)</span><strong>{amount(order.tax_paise)}</strong></div>{order.roundoff_paise!==0&&<div className="guest-bill-line"><span>Round-off</span><strong>{order.roundoff_paise>0?'+':'−'}{amount(Math.abs(order.roundoff_paise))}</strong></div>}<div className="guest-bill-total"><b>Total</b><b>{amount(order.total_paise)}</b></div><div className="guest-payment-status"><span>{order.payment_status==='paid'?'✓ PAID':'● PAYMENT PENDING'}</span><small>{order.payment_method||'Pay online or at counter'}</small></div>{order.payment_status!=='paid'&&order.status!=='cancelled'&&<><label className="guest-phone">Phone number for online payment <input type="tel" inputMode="numeric" maxLength={10} placeholder="10-digit mobile number" value={phone} onChange={e=>setPhone(e.target.value.replace(/\D/g,''))}/></label><button className="guest-main-button" onClick={payOnline} disabled={busy}>{busy?'Opening checkout…':'Pay online & send to kitchen ↗'}</button><button className="guest-alt-button" onClick={()=>void checkPayment()}>Check payment status</button><p className="guest-fine-print">Online payments are processed through Cashfree when configured. Cash is collected by restaurant staff.</p></>}{order.payment_status==='paid'&&<p className="guest-thanks">Thank you! Your payment is recorded.</p>}</section><button className="guest-alt-button" onClick={()=>{sessionStorage.removeItem(guestKey(token));setGuestToken('');setOrder(null);setMessage('');setCart({})}}>Start a new order</button></main>:<main className="guest-content"><div className="guest-menu-head"><div><span className="guest-kicker">FRESHLY PREPARED</span><h2>Discover the menu.</h2></div><span>{catalog.items.length} dishes</span></div><input className="guest-search" aria-label="Search menu" placeholder="⌕ Search your favourites…" value={search} onChange={e=>setSearch(e.target.value)}/><div className="guest-categories"><button className={filter==='all'?'active':''} onClick={()=>setFilter('all')}>All dishes</button>{catalog.categories.map(c=><button key={c.id} className={filter===c.id?'active':''} onClick={()=>setFilter(c.id)}>{c.name}</button>)}</div>
 <div className="guest-dishes">{display.map(d=><article key={d.id} className="guest-dish"><div className="guest-dish-photo">{d.image_url?<img src={d.image_url} alt={d.name} loading="lazy"/>:d.is_vegetarian?'🍵':'🍽️'}</div><div className="guest-dish-copy"><span className="guest-food-type">{d.is_vegetarian?'🟢 VEG':'🔴 NON-VEG'}</span><h3>{d.name}</h3><p>{d.description||'Made fresh for your table.'}</p><strong>{amount(d.price_paise)}</strong></div><div className="guest-add">{cart[d.id]?<><button aria-label={'Remove '+d.name} onClick={()=>qty(d.id,-1)}>−</button><span>{cart[d.id]}</span><button aria-label={'Add '+d.name} onClick={()=>qty(d.id,1)}>+</button></>:<button aria-label={'Add '+d.name} onClick={()=>qty(d.id,1)}>＋ Add</button>}</div></article>)}</div>
 {!display.length&&<p className="guest-no-items">No dishes match. Try another category or search.</p>}
 {count>0&&<button className="guest-cart-bar" onClick={()=>setCartOpen(true)}><span>{count} {count===1?'item':'items'} selected</span><strong>{amount(roundedTotal)} · View cart ↗</strong></button>}
 {cartOpen&&<div className="guest-modal-backdrop" role="presentation" onClick={()=>setCartOpen(false)}><div className="guest-cart-sheet" role="dialog" aria-modal="true" aria-label="Your order" onClick={e=>e.stopPropagation()}><div className="guest-cart-heading"><div><span className="guest-kicker">READY TO ORDER?</span><h2>Your cart.</h2></div><button onClick={()=>setCartOpen(false)} aria-label="Close cart">×</button></div>{chosen.map(d=><div className="guest-cart-item" key={d.id}><div><strong>{d.name}</strong><small>{amount(d.price_paise)} each</small></div><div><button onClick={()=>qty(d.id,-1)}>−</button><span>{cart[d.id]}</span><button onClick={()=>qty(d.id,1)}>+</button></div></div>)}<div className="guest-bill-line"><span>Subtotal</span><strong>{amount(subtotal)}</strong></div><div className="guest-bill-line"><span>Estimated GST ({catalog.restaurant.gst_bps/100}%)</span><strong>{amount(tax)}</strong></div>{roundoff!==0&&<div className="guest-bill-line"><span>Round-off</span><strong>{roundoff>0?'+':'−'}{amount(Math.abs(roundoff))}</strong></div>}<div className="guest-bill-total"><span>Total</span><b>{amount(roundedTotal)}</b></div><form onSubmit={submit}><label>Your name (optional)<input maxLength={80} value={name} onChange={e=>setName(e.target.value)} placeholder="Name for the order"/></label><label>Special request (optional)<textarea maxLength={500} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Less sugar, extra hot…"/></label><button disabled={!count||busy} className="guest-main-button">{busy?'Sending order…':'Place order · '+amount(roundedTotal)+' ↗'}</button></form><p className="guest-fine-print">Order will go directly to the kitchen. You can pay after ordering.</p></div></div>}
 </main>}
 <footer className="guest-footer">POWERED BY <strong>FQR.</strong> · SCAN. ORDER. ENJOY.</footer></div>;
}
