import InvoicePreview from './InvoicePreview';
import {useCallback,useEffect,useMemo,useState,type FormEvent} from 'react';
import {supabase} from './supabase';

type Section='menu'|'tables'|'orders'|'kitchen'|'pos';
type Outlet={id:string;name:string};
type Category={id:string;name:string;sort_order:number};
type Dish={id:string;category_id:string;name:string;description:string;price_paise:number;available:boolean;image_url:string|null;is_vegetarian:boolean};
type DiningTable={id:string;outlet_id:string;label:string;capacity:number;active:boolean;qr_token:string};
type Order={id:string;order_no:number;restaurant_id:string;outlet_id:string;table_id:string;customer_name:string|null;notes:string|null;status:string;payment_status:string;payment_method:string|null;subtotal_paise:number;tax_paise:number;roundoff_paise:number;gst_bps:number;total_paise:number;created_at:string};
type OrderItem={order_id:string;name:string;quantity:number;unit_price_paise:number;line_total_paise:number};
type Role='owner'|'manager'|'cashier'|'kitchen'|'server';
const inr=(p:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(p/100);
const stamp=(s:string)=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short'}).format(new Date(s));
const tidy=(err:unknown)=>err instanceof Error?err.message:'Something went wrong.';
const statuses=['placed','accepted','preparing','ready','served','cancelled'];
const workflow:Record<string,string>={placed:'accepted',accepted:'preparing',preparing:'ready',ready:'served'};
const steps:Record<string,string>={placed:'Accept order',accepted:'Start preparing',preparing:'Mark ready',ready:'Mark served'};

export default function Operations({restaurantId,restaurantName,section,outlets,role}:{restaurantId:string;restaurantName:string;section:Section;outlets:Outlet[];role:Role}){
 const [categories,setCategories]=useState<Category[]>([]);
 const [dishes,setDishes]=useState<Dish[]>([]);
 const [tables,setTables]=useState<DiningTable[]>([]);
 const [orders,setOrders]=useState<Order[]>([]);
 const [orderItems,setOrderItems]=useState<OrderItem[]>([]);
 const [outletId,setOutletId]=useState('');
 const [error,setError]=useState('');const [message,setMessage]=useState('');const [busy,setBusy]=useState(false);
 const [categoryName,setCategoryName]=useState('');
 const [dish,setDish]=useState({name:'',description:'',price:'',category_id:'',image_url:'',is_vegetarian:true});
 const [editingDish,setEditingDish]=useState<string|null>(null);
 const [tableLabel,setTableLabel]=useState('');const [tableCapacity,setTableCapacity]=useState(2);
 const [gstRate,setGstRate]=useState(0);const [gstin,setGstin]=useState('');
 const [selectedOrder,setSelectedOrder]=useState<string|null>(null);
 const canManage=role==='owner'||role==='manager';
 const canCash=canManage||role==='cashier';
 const listedOrders=useMemo(()=>orders.filter(o=>!outletId||o.outlet_id===outletId),[orders,outletId]);
 const listDishes=useMemo(()=>[...dishes].sort((a,b)=>a.name.localeCompare(b.name)),[dishes]);
 const selected=orders.find(o=>o.id===selectedOrder);
 const getItems=(id:string)=>orderItems.filter(x=>x.order_id===id);
 const outletName=(id:string)=>outlets.find(x=>x.id===id)?.name||'Outlet';
 const tableName=(id:string)=>tables.find(x=>x.id===id)?.label||'Table';
 const refresh=useCallback(async()=>{
  if(!supabase||!restaurantId)return;
  const client=supabase;
  const results=await Promise.all([
   client.from('menu_categories').select('id,name,sort_order').eq('restaurant_id',restaurantId).order('sort_order'),
   client.from('menu_items').select('id,category_id,name,description,price_paise,available,image_url,is_vegetarian').eq('restaurant_id',restaurantId).order('name'),
   client.from('dining_tables').select('id,outlet_id,label,capacity,active,qr_token').eq('restaurant_id',restaurantId).order('label'),
   client.from('orders').select('id,order_no,restaurant_id,outlet_id,table_id,customer_name,notes,status,payment_status,payment_method,subtotal_paise,tax_paise,roundoff_paise,gst_bps,total_paise,created_at').eq('restaurant_id',restaurantId).order('created_at',{ascending:false}).limit(200)
  ]);
  const failed=results.find(x=>x.error);
  if(failed?.error){setError(failed.error.message);return}
  setCategories(results[0].data as Category[]||[]);
  setDishes(results[1].data as Dish[]||[]);
  setTables(results[2].data as DiningTable[]||[]);
  const foundOrders=results[3].data as Order[]||[];
  setOrders(foundOrders);
  if(foundOrders.length){
   const items=await client.from('order_items').select('order_id,name,quantity,unit_price_paise,line_total_paise')
    .in('order_id',foundOrders.map(x=>x.id));
   if(items.error)setError(items.error.message);
   else setOrderItems(items.data as OrderItem[]);
  }else setOrderItems([]);
 },[restaurantId]);
 useEffect(()=>{setError('');setMessage('');void refresh()},[refresh]);
 useEffect(()=>{if(!outletId||!outlets.some(x=>x.id===outletId))setOutletId(outlets[0]?.id||'')},[outlets,outletId]);
 useEffect(()=>{if(!supabase||!restaurantId)return;const client=supabase;const subscription=client.channel('fqr-operational-'+restaurantId)
  .on('postgres_changes',{event:'*',schema:'public',table:'orders',filter:'restaurant_id=eq.'+restaurantId},()=>{void refresh()})
  .subscribe();const interval=window.setInterval(()=>{if(document.visibilityState==='visible')void refresh()},20000);
  return()=>{window.clearInterval(interval);void client.removeChannel(subscription)}
 },[restaurantId,refresh]);
 useEffect(()=>{if(!supabase)return;void supabase.from('restaurants').select('gst_bps,gstin').eq('id',restaurantId).single().then(({data})=>{if(data){setGstRate(Number(data.gst_bps||0)/100);setGstin(data.gstin||'')}})},[restaurantId]);
 async function run(action:()=>PromiseLike<{error?:{message:string}|null}>,success:string){
  if(busy)return false;setBusy(true);setError('');setMessage('');
  try{const res=await action();if(res.error)throw new Error(res.error.message);setMessage(success);await refresh();return true}
  catch(e){setError(tidy(e));return false}finally{setBusy(false)}
 }
 async function createCategory(e:FormEvent){e.preventDefault();if(!supabase||!canManage)return;
  const ok=await run(()=>supabase!.from('menu_categories').insert({restaurant_id:restaurantId,name:categoryName.trim(),sort_order:categories.length}),'Menu category created.');
  if(ok)setCategoryName('');
 }
 async function createDish(e:FormEvent){e.preventDefault();if(!supabase||!canManage)return;
  const price=Math.round(Number(dish.price)*100);
  if(!dish.category_id||!Number.isFinite(price)||price<0||price>100000000){setError('Choose a category and a valid price.');return}
  const payload={restaurant_id:restaurantId,category_id:dish.category_id,name:dish.name.trim(),description:dish.description.trim(),price_paise:price,image_url:dish.image_url.trim()||null,is_vegetarian:dish.is_vegetarian};
  const ok=await run(()=>editingDish?supabase!.from('menu_items').update(payload).eq('id',editingDish).eq('restaurant_id',restaurantId):supabase!.from('menu_items').insert(payload),editingDish?'Dish updated.':'Dish added.');
  if(ok){setEditingDish(null);setDish({name:'',description:'',price:'',category_id:categories[0]?.id||'',image_url:'',is_vegetarian:true})}
 }
 function editDish(i:Dish){setEditingDish(i.id);setDish({name:i.name,description:i.description||'',price:String(i.price_paise/100),category_id:i.category_id,image_url:i.image_url||'',is_vegetarian:i.is_vegetarian});window.scrollTo({top:0,behavior:'smooth'})}
 async function toggleDish(i:Dish){if(!supabase||!canManage)return;await run(()=>supabase!.from('menu_items').update({available:!i.available}).eq('id',i.id).eq('restaurant_id',restaurantId),i.available?'Dish marked unavailable.':'Dish is available.')}
 async function addTable(e:FormEvent){e.preventDefault();if(!supabase||!canManage||!outletId)return;
  const ok=await run(()=>supabase!.from('dining_tables').insert({restaurant_id:restaurantId,outlet_id:outletId,label:tableLabel.trim(),capacity:tableCapacity}),'Table created; QR code is ready.');
  if(ok)setTableLabel('');
 }
 async function changeStatus(o:Order,next:string){if(!supabase||busy)return;await run(()=>supabase!.rpc('update_order_status',{p_order:o.id,p_status:next}),'Order updated to '+next+'.')}
 async function payCash(o:Order){if(!supabase||!canCash||busy||!window.confirm('Confirm cash collected for '+inr(o.total_paise)+'?'))return;
  await run(()=>supabase!.rpc('record_cash_payment',{p_order:o.id}),'Cash payment confirmed. Order released to the kitchen.')}
 async function changeTax(e:FormEvent){e.preventDefault();if(!supabase||role!=='owner')return;const bps=Math.round(gstRate*100);
  if(!Number.isInteger(bps)||bps<0||bps>2800){setError('Enter a valid GST percentage.');return}
  await run(()=>supabase!.rpc('configure_restaurant_tax',{p_restaurant:restaurantId,p_gst_bps:bps,p_gstin:gstin.trim().toUpperCase()||null}),'Tax settings saved for future orders.')}
 function printBill(o:Order){setSelectedOrder(o.id)}
 function qrUrl(t:DiningTable){return location.origin+'/order/'+t.qr_token}
 const qrImage=(t:DiningTable)=>'https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=12&data='+encodeURIComponent(qrUrl(t));
 const activeOrders=listedOrders.filter(o=>o.payment_status==='paid'&&!['served','cancelled'].includes(o.status));
 const awaitingPayment=listedOrders.filter(o=>o.payment_status!=='paid'&&o.status!=='cancelled');
 const paid=listedOrders.filter(x=>x.payment_status==='paid').reduce((sum,o)=>sum+o.total_paise,0);
 return <div className="op-page">
 {error&&<div className="op-alert op-error" role="alert">{error}</div>}
 {message&&<div className="op-alert op-success" role="status">{message}</div>}
 {(section==='tables'||section==='kitchen'||section==='orders'||section==='pos')&&<div className="op-toolbar"><label>Outlet <select value={outletId} onChange={e=>setOutletId(e.target.value)}>{outlets.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label><button className="ws-button ws-outline" onClick={()=>void refresh()}>↻ Refresh</button></div>}
 {section==='menu'&&<><div className="op-heading"><div><span className="ws-kicker">PHASE 03 / MENU BUILDER</span><h2>Craft the menu.</h2><p>Real dishes, live availability, beautiful guest-facing menus.</p></div><div className="op-stat">{dishes.length}<small>DISHES</small></div></div>
 {canManage&&<div className="op-panels"><section className="op-card"><h3>01 / Create category</h3><form onSubmit={createCategory} className="op-form"><label>Category name<input value={categoryName} onChange={e=>setCategoryName(e.target.value)} required maxLength={100} placeholder="Tea & Coffee"/></label><button className="ws-button ws-accent" disabled={busy}>＋ Add category</button></form><div className="op-chips">{categories.map(c=><span key={c.id}>{c.name}</span>)}</div></section><section className="op-card"><h3>02 / {editingDish?'Edit dish':'Add menu item'}</h3><form onSubmit={createDish} className="op-form"><label>Dish name<input required maxLength={120} value={dish.name} onChange={e=>setDish(d=>({...d,name:e.target.value}))} placeholder="Masala Tea"/></label><label>Category<select required value={dish.category_id} onChange={e=>setDish(d=>({...d,category_id:e.target.value}))}><option value="">Choose category</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Price (₹)<input required min="0" step=".01" type="number" value={dish.price} onChange={e=>setDish(d=>({...d,price:e.target.value}))}/></label><label>Description<input maxLength={500} value={dish.description} onChange={e=>setDish(d=>({...d,description:e.target.value}))}/></label><label>Photo URL (optional)<input type="url" value={dish.image_url} onChange={e=>setDish(d=>({...d,image_url:e.target.value}))} placeholder="https://..."/></label><label className="op-checkbox"><input type="checkbox" checked={dish.is_vegetarian} onChange={e=>setDish(d=>({...d,is_vegetarian:e.target.checked}))}/> Vegetarian</label><div className="op-actionrow"><button disabled={busy||!categories.length} className="ws-button ws-accent">{editingDish?'Save changes':'＋ Add dish'}</button>{editingDish&&<button type="button" className="ws-button ws-outline" onClick={()=>{setEditingDish(null);setDish({name:'',description:'',price:'',category_id:'',image_url:'',is_vegetarian:true})}}>Cancel</button>}</div></form></section></div>}
 <section className="op-card"><h3>Live menu items</h3>{listDishes.length===0?<div className="op-empty">Add a category and your first dish to build the menu.</div>:<div className="op-menu-grid">{listDishes.map(i=><article className="op-dish" key={i.id}><div className="op-dish-art">{i.image_url?<img loading="lazy" src={i.image_url} alt={i.name}/>:i.is_vegetarian?'🥬':'🍽️'}</div><div className="op-dish-body"><span className="op-category">{categories.find(c=>c.id===i.category_id)?.name||'Menu'}</span><h4>{i.name}</h4><p>{i.description}</p><strong>{inr(i.price_paise)}</strong><span className={i.available?'op-availability':'op-availability unavailable'}>{i.available?'Available':'Unavailable'}</span>{canManage&&<div className="op-actionrow"><button onClick={()=>editDish(i)}>Edit</button><button onClick={()=>toggleDish(i)} disabled={busy}>{i.available?'Pause':'Activate'}</button></div>}</div></article>)}</div>}</section></>}
 {section==='tables'&&<><div className="op-heading"><div><span className="ws-kicker">PHASE 03 / QR TABLES</span><h2>Every table, connected.</h2><p>Each table gets its own scannable, live ordering link.</p></div><div className="op-stat">{tables.filter(t=>t.outlet_id===outletId).length}<small>TABLES</small></div></div>
 {canManage&&<section className="op-card"><h3>Create a dining table</h3><form className="op-inline" onSubmit={addTable}><label>Table label<input required maxLength={40} value={tableLabel} onChange={e=>setTableLabel(e.target.value)} placeholder="Table 01"/></label><label>Seats<input type="number" min={1} max={100} value={tableCapacity} onChange={e=>setTableCapacity(+e.target.value)}/></label><button disabled={busy||!outletId} className="ws-button ws-accent">＋ Create QR table</button></form></section>}
 <div className="op-table-grid">{tables.filter(t=>t.outlet_id===outletId).map(t=><article key={t.id} className="op-card op-table-card"><div className="op-table-head"><div><span className="ws-kicker">{outletName(t.outlet_id)}</span><h3>{t.label}</h3><p>{t.capacity} seats</p></div><span className={t.active?'op-availability':'op-availability unavailable'}>{t.active?'Active':'Inactive'}</span></div><img className="op-qr" src={qrImage(t)} alt={'QR for '+t.label}/><div className="op-actionrow"><a href={qrUrl(t)} target="_blank" rel="noreferrer" className="ws-button ws-accent">Open menu ↗</a><button className="ws-button ws-outline" onClick={()=>void navigator.clipboard.writeText(qrUrl(t))}>Copy link</button><button className="ws-button ws-outline" onClick={()=>{const w=window.open(qrImage(t),'_blank');if(!w)setError('Allow pop-ups to view the QR image.')}}>QR image</button></div>{canManage&&<button className="op-text-action" disabled={busy} onClick={()=>void run(()=>supabase!.from('dining_tables').update({active:!t.active}).eq('id',t.id).eq('restaurant_id',restaurantId),t.active?'Table disabled.':'Table activated.')}>{t.active?'Disable table':'Activate table'}</button>}</article>)}</div>
 {!tables.some(t=>t.outlet_id===outletId)&&<div className="op-empty">No tables in this outlet yet. Create one above to generate a QR code.</div>}</>}
 {(section==='orders'||section==='kitchen')&&<><div className="op-heading"><div><span className="ws-kicker">{section==='kitchen'?'PHASE 05 / KITCHEN DISPLAY':'PHASE 04 / LIVE ORDERS'}</span><h2>{section==='kitchen'?'The kitchen is calling.':'Orders in motion.'}</h2><p>{section==='kitchen'?'Only payment-confirmed orders enter the kitchen queue.':'Review incoming orders, collect payment, then release to the kitchen.'}</p></div><div className="op-stat">{activeOrders.length}<small>ACTIVE ORDERS</small></div></div>
 <div className="op-order-grid">{listedOrders.filter(o=>section==='orders'||(o.payment_status==='paid'&&!['served','cancelled'].includes(o.status))).map(o=><article className={'op-card op-order-card '+(o.status==='ready'?'ready':'')} key={o.id}><div className="op-order-head"><div><span className="ws-kicker">ORDER #{o.order_no}</span><h3>{tableName(o.table_id)}</h3><p>{o.customer_name||'Guest'} · {stamp(o.created_at)}</p></div><span className={'op-stage '+o.status}>{o.status.toUpperCase()}</span></div><div className="op-order-dishes">{getItems(o.id).map((it,ix)=><div key={ix}><strong>{it.quantity} × {it.name}</strong><span>{inr(it.line_total_paise)}</span></div>)}</div>{o.notes&&<p className="op-order-notes">📝 {o.notes}</p>}<div className="op-order-bottom"><b>{inr(o.total_paise)}</b><span className={'op-availability '+(o.payment_status==='paid'?'':'unavailable')}>{o.payment_status==='paid'?'PAID':'UNPAID'}</span></div><div className="op-actionrow">{workflow[o.status]&&o.payment_status==='paid'&&<button disabled={busy} className="ws-button ws-accent" onClick={()=>changeStatus(o,workflow[o.status])}>{steps[o.status]} →</button>}{section==='orders'&&o.payment_status!=='paid'&&o.status!=='cancelled'&&<span className="op-awaiting-tag">Awaiting payment before kitchen</span>}{section==='orders'&&canCash&&o.payment_status!=='paid'&&o.status!=='cancelled'&&<button disabled={busy} className="ws-button ws-accent" onClick={()=>payCash(o)}>Confirm cash &amp; send to kitchen</button>}{canManage&&['placed','accepted'].includes(o.status)&&o.payment_status!=='paid'&&<button disabled={busy} className="ws-button ws-outline" onClick={()=>changeStatus(o,'cancelled')}>Cancel order</button>}{section==='orders'&&<button className="ws-button ws-outline" onClick={()=>printBill(o)}>Receipt</button>}</div></article>)}</div>
 {section==='orders'&&awaitingPayment.length>0&&<p className="op-payment-gate-note">{awaitingPayment.length} order{awaitingPayment.length===1?' is':'s are'} awaiting payment. Only confirmed online or cash payments enter the kitchen queue.</p>}{!listedOrders.length&&<div className="op-empty">No orders yet. Create a table and place a sample order using its QR link.</div>}
 {section==='kitchen'&&activeOrders.length===0&&<div className="op-empty">Kitchen queue clear. Orders appear here automatically after successful online payment or cash confirmation.</div>}</>}
 {section==='pos'&&<><div className="op-heading"><div><span className="ws-kicker">PHASES 06–07 / BILLING & PAYMENTS</span><h2>Closer to checkout.</h2><p>Invoice breakdown, payment status and cashier controls.</p></div><div className="op-stat">{inr(paid)}<small>COLLECTED</small></div></div>
 {role==='owner'&&<section className="op-card"><h3>GST configuration</h3><p className="op-muted">Applied to new orders only. Verify the correct GST treatment for your restaurant with your tax professional.</p><form className="op-inline" onSubmit={changeTax}><label>GST rate (%)<input type="number" step="0.01" min="0" max="28" value={gstRate} onChange={e=>setGstRate(+e.target.value)}/></label><label>GSTIN (optional)<input maxLength={15} value={gstin} onChange={e=>setGstin(e.target.value)} placeholder="22AAAAA0000A1Z5"/></label><button className="ws-button ws-accent" disabled={busy}>Save tax settings</button></form></section>}
 <section className="op-card"><h3>Payment ledger</h3><div className="op-ledger">{listedOrders.map(o=><div className="op-ledger-line" key={o.id}><div><strong>#{o.order_no} · {tableName(o.table_id)}</strong><small>{stamp(o.created_at)} · {o.payment_method||'Not paid'}</small></div><span className={'op-stage '+(o.payment_status==='paid'?'served':'placed')}>{o.payment_status.toUpperCase()}</span><b>{inr(o.total_paise)}</b><div className="op-actionrow"><button className="ws-button ws-outline" onClick={()=>printBill(o)}>Invoice</button>{canCash&&o.payment_status!=='paid'&&o.status!=='cancelled'&&<button className="ws-button ws-accent" disabled={busy} onClick={()=>payCash(o)}>Mark cash received</button>}</div></div>)}</div>{!listedOrders.length&&<div className="op-empty">No orders available for billing.</div>}</section><div className="op-hint">Online Cashfree payments are enabled only after valid gateway credentials are configured. Guest checkout will display configuration status instead of collecting payment prematurely.</div></>}
 {selected&&<InvoicePreview key={selected.id} order={selected} items={getItems(selected.id)} restaurant={restaurantName} outlet={outletName(selected.outlet_id)} table={tableName(selected.table_id)} gstin={gstin} onClose={()=>setSelectedOrder(null)}/>}

 </div>;
}
