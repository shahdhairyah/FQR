import Operations from './Operations';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

type Role = 'owner' | 'manager' | 'cashier' | 'kitchen' | 'server';
type Restaurant = {id:string;name:string;slug:string;created_at:string};
type Member = {restaurant_id:string;user_id:string;role:Role;created_at:string};
type Profile = {id:string;email:string;display_name:string;email_confirmed:boolean};
type Outlet = {id:string;restaurant_id:string;name:string;address:string|null;created_at:string};
type Log = {id:number;action:string;entity_type:string;details:Record<string,unknown>;created_at:string;actor_id:string|null};
type Section = 'overview'|'menu'|'tables'|'orders'|'kitchen'|'pos'|'outlets'|'team'|'activity'|'settings';

const initialSection=():Section=>{
 const segment=window.location.pathname.split('/')[2];
 return (['menu','tables','orders','kitchen','pos','outlets','team','activity','settings'].includes(segment)?segment:'overview') as Section;
};
const readable=(error:unknown)=> error instanceof Error?error.message:'Request failed. Please retry.';
const niceDate=(date:string)=>new Intl.DateTimeFormat('en-IN',{day:'2-digit',month:'short',year:'numeric'}).format(new Date(date));
const slugify=(name:string)=>name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/(^-|-$)/g,'').slice(0,75);
const getName=(email?:string)=>email?.split('@')[0].replace(/[._-]/g,' ')||'Team member';
const roleLabel=(role:Role)=>role[0].toUpperCase()+role.slice(1);

function Mark(){return <a href="/" className="workspace-brand"><img src="/fqr.svg" alt="" width="38" height="38"/><strong>FQR<span>.</span></strong></a>}
function Notice({children,kind='info'}:{children:ReactNode;kind?:'info'|'danger'|'success'}){return <div className={'ws-notice ws-'+kind} role="status">{children}</div>}
function Empty({icon,title,description,action}:{icon:string;title:string;description:string;action?:ReactNode}){return <div className="ws-empty"><div className="ws-empty-icon" aria-hidden>{icon}</div><h3>{title}</h3><p>{description}</p>{action}</div>}
function Field({label,children}:{label:string;children:ReactNode}){return <label className="ws-field"><span>{label}</span>{children}</label>}
function Loader(){return <div className="ws-screen-loader"><div className="ws-spinner"/> <span>Preparing your workspace…</span></div>}

function Login({onLogin}:{onLogin:(s:Session)=>void}){
 const [email,setEmail]=useState(''); const [password,setPassword]=useState('');
 const [show,setShow]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState('');const [reset,setReset]=useState(false);const [sent,setSent]=useState(false);
 async function submit(e:FormEvent){e.preventDefault();if(!supabase)return;setBusy(true);setError('');
  try{if(reset){const {error:e}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+'/reset-password'});if(e)throw e;setSent(true)}
  else{const {data,error:e}=await supabase.auth.signInWithPassword({email,password});if(e)throw e;if(data.session)onLogin(data.session);}}
  catch{setError(reset?'Could not send reset link. Check your email and try again.':'Email or password is incorrect, or the account is not authorized.');}
  finally{setBusy(false)}
 }
 return <main className="ws-auth-shell"><aside className="ws-auth-story"><Mark/><div className="ws-auth-headline"><div className="ws-kicker">FQR / INTELLIGENT DINING SYSTEM</div><h1>Run your restaurant.<br/><em>Beautifully.</em></h1><p>One calm, connected workspace for every team, table and service.</p><div className="ws-auth-steps"><span>01&nbsp; ORGANIZE</span><span>02&nbsp; COLLABORATE</span><span>03&nbsp; GROW</span></div></div><div className="ws-auth-foot">SCAN. ORDER. ENJOY. <span>© FQR</span></div></aside><section className="ws-auth-form-shell"><a href="/" className="ws-back">← Back to website</a><div className="ws-login-panel"><div className="ws-login-icon">↗</div><div className="ws-kicker">STAFF PORTAL</div><h2>{reset?'Reset your password':'Welcome back.'}</h2><p>{reset?'Enter the email linked to your staff account.':'Sign in to manage your restaurant and team.'}</p>{sent?<><Notice kind="success">If this email belongs to an account, a recovery link has been sent.</Notice><button className="ws-link-button" onClick={()=>{setReset(false);setSent(false)}}>Return to sign in</button></>:<form onSubmit={submit}>{error&&<Notice kind="danger">{error}</Notice>}<Field label="Work email"><input autoComplete="username" required type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="admin@restaurant.com"/></Field>{!reset&&<Field label="Password"><div className="ws-password"><input required type={show?'text':'password'} autoComplete="current-password" minLength={6} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Enter your password"/><button type="button" aria-label={show?'Hide password':'Show password'} onClick={()=>setShow(v=>!v)}>{show?'Hide':'Show'}</button></div></Field>}<button className="ws-button ws-accent ws-full" disabled={!supabase||busy}>{busy?'Please wait…':reset?'Send recovery link →':'Sign in to workspace →'}</button><button className="ws-link-button" type="button" onClick={()=>{setError('');setReset(v=>!v)}}>{reset?'← Back to sign in':'Forgot password?'}</button></form>}</div><div className="ws-auth-bottom">Private staff access · Powered by Supabase Auth</div></section></main>
}
function ResetPassword(){
 const [password,setPassword]=useState('');const [confirm,setConfirm]=useState('');const [busy,setBusy]=useState(false);const [message,setMessage]=useState('');const [authorized,setAuthorized]=useState(false);
 useEffect(()=>{if(!supabase)return;const client=supabase;const {data:{subscription}}=client.auth.onAuthStateChange((event)=>{if(event==='PASSWORD_RECOVERY')setAuthorized(true)});client.auth.getSession().then(({data})=>{if(data.session)setAuthorized(true)});return ()=>subscription.unsubscribe()},[]);
 async function change(e:FormEvent){e.preventDefault();if(!supabase)return;if(password!==confirm){setMessage('Passwords do not match.');return}if(password.length<12){setMessage('Use at least 12 characters.');return}setBusy(true);const {error}=await supabase.auth.updateUser({password});setBusy(false);setMessage(error?error.message:'Password updated successfully. You can now sign in.');if(!error)await supabase.auth.signOut()}
 return <main className="ws-auth-shell"><aside className="ws-auth-story"><Mark/><div className="ws-auth-headline"><div className="ws-kicker">SECURE ACCESS</div><h1>A fresh start.<br/><em>Same FQR.</em></h1></div></aside><section className="ws-auth-form-shell"><a className="ws-back" href="/login">← Back to sign in</a><div className="ws-login-panel"><h2>Create a new password.</h2><p>Choose a unique password with at least 12 characters.</p>{message&&<Notice>{message}</Notice>}{!authorized?<p>Open the link from your recovery email to continue.</p>:<form onSubmit={change}><Field label="New password"><input required type="password" autoComplete="new-password" minLength={12} value={password} onChange={e=>setPassword(e.target.value)}/></Field><Field label="Confirm password"><input required type="password" autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)}/></Field><button className="ws-button ws-accent" disabled={busy}>{busy?'Saving…':'Update password'}</button></form>}</div></section></main>
}

function Bootstrap({reload}:{reload:()=>Promise<void>}){
 const [name,setName]=useState('');const [slug,setSlug]=useState('');const [outlet,setOutlet]=useState('Main Branch');const [address,setAddress]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const validSlug=/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug);
 async function submit(e:FormEvent){e.preventDefault();if(!supabase||busy)return;setBusy(true);setError('');
  const {error:setupError}=await supabase.rpc('bootstrap_restaurant',{p_name:name.trim(),p_slug:slug,p_outlet_name:outlet.trim(),p_address:address.trim()});
  if(setupError)setError(setupError.message);else await reload();setBusy(false)}
 return <section className="ws-bootstrap"><div className="ws-bootstrap-illustration"><div className="ws-preview-shop">✦<span>YOUR SPACE</span></div><h2>Every great restaurant<br/>starts somewhere.</h2><p>Let's bring yours into FQR. This initial setup is available only to the verified FQR administrator.</p><div className="ws-kicker">SETUP / STEP 01 OF 01</div></div><div className="ws-bootstrap-form"><span className="ws-kicker">CREATE YOUR WORKSPACE</span><h2>Make it yours.</h2><p>Start with your restaurant and first outlet. You can add more locations later.</p>{error&&<Notice kind="danger">{error}</Notice>}<form onSubmit={submit}><Field label="Restaurant name"><input required minLength={2} maxLength={120} value={name} onChange={e=>{setName(e.target.value);setSlug(slugify(e.target.value))}} placeholder="e.g. The Green Table"/></Field><Field label="Restaurant URL identifier"><input required maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*" value={slug} onChange={e=>setSlug(slugify(e.target.value))} placeholder="the-green-table"/></Field><Field label="First outlet name"><input required minLength={2} maxLength={120} value={outlet} onChange={e=>setOutlet(e.target.value)}/></Field><Field label="Outlet address (optional)"><textarea rows={3} value={address} onChange={e=>setAddress(e.target.value)} placeholder="Street, area, city"/></Field><button disabled={busy||!validSlug} className="ws-button ws-accent ws-full">{busy?'Creating your space…':'Create restaurant →'}</button></form></div></section>
}

const navItems:{key:Section;icon:string;label:string}[]=[
 {key:'menu',icon:'☷',label:'Menu studio'},{key:'tables',icon:'▦',label:'QR tables'},{key:'orders',icon:'≡',label:'Orders'},{key:'kitchen',icon:'♨',label:'Kitchen display'},{key:'pos',icon:'₹',label:'POS & payments'},
 {key:'overview',icon:'◫',label:'Overview'},{key:'outlets',icon:'▤',label:'Outlets'},{key:'team',icon:'♙',label:'Team & roles'},{key:'activity',icon:'◷',label:'Activity log'},{key:'settings',icon:'⚙',label:'Settings'}];
function Workspace({session,signOut}:{session:Session;signOut:()=>Promise<void>}){
 const [section,setSection]=useState<Section>(initialSection);
 const [restaurants,setRestaurants]=useState<Restaurant[]>([]);
 const [memberships,setMemberships]=useState<Member[]>([]);
 const [activeId,setActiveId]=useState('');
 const [outlets,setOutlets]=useState<Outlet[]>([]);
 const [members,setMembers]=useState<Member[]>([]);
 const [profiles,setProfiles]=useState<Profile[]>([]);
 const [logs,setLogs]=useState<Log[]>([]);
 const [tableCount,setTableCount]=useState(0);const [menuCount,setMenuCount]=useState(0);const [liveOrderCount,setLiveOrderCount]=useState(0);
 const [ready,setReady]=useState(false);const [loading,setLoading]=useState(false);
 const [error,setError]=useState('');const [success,setSuccess]=useState('');
 const [showOutlet,setShowOutlet]=useState(false);const [showStaff,setShowStaff]=useState(false);
 const [outletName,setOutletName]=useState('');const [outletAddress,setOutletAddress]=useState('');
 const [staffEmail,setStaffEmail]=useState('');const [staffRole,setStaffRole]=useState<Role>('server');
 const [newRestaurantName,setNewRestaurantName]=useState('');
 const [busy,setBusy]=useState(false);
 const current=useMemo(()=>restaurants.find(r=>r.id===activeId) ?? restaurants[0]!,[restaurants,activeId]);
 const role=memberships.find(m=>m.restaurant_id===activeId)?.role;
 const canManage=role==='owner'||role==='manager';
 const isOwner=role==='owner';
 const isAdmin=session.user.email?.toLowerCase()==='admin@shahdhairyah.in';

 async function reload(){
  if(!supabase)return;
  setError('');
  const {data:allMemberships,error:memError}=await supabase.from('restaurant_members').select('restaurant_id,user_id,role,created_at').eq('user_id',session.user.id);
  if(memError){setError(memError.message);setReady(true);return}
  const list=(allMemberships||[]) as Member[];
  setMemberships(list);
  if(list.length===0){setRestaurants([]);setActiveId('');setReady(true);return}
  const {data:allRestaurants,error:restaurantError}=await supabase.from('restaurants').select('id,name,slug,created_at').in('id',list.map(m=>m.restaurant_id));
  if(restaurantError){setError(restaurantError.message);setReady(true);return}
  const r=(allRestaurants||[]) as Restaurant[];
  setRestaurants(r);setActiveId(prev=>r.some(item=>item.id===prev)?prev:r[0]?.id||'');
  setReady(true);
 }
 useEffect(()=>{void reload()},[session.user.id]);
 useEffect(()=>{if(!supabase||!activeId)return;let alive=true;setLoading(true);const client=supabase;
  async function fetchData(){
   const results=await Promise.all([
    client.from('outlets').select('id,restaurant_id,name,address,created_at').eq('restaurant_id',activeId).order('created_at'),
    client.from('restaurant_members').select('restaurant_id,user_id,role,created_at').eq('restaurant_id',activeId),
    client.from('dining_tables').select('id',{count:'exact',head:true}).eq('restaurant_id',activeId),
    client.from('menu_items').select('id',{count:'exact',head:true}).eq('restaurant_id',activeId),
    client.from('activity_logs').select('id,action,entity_type,details,created_at,actor_id').eq('restaurant_id',activeId).order('created_at',{ascending:false}).limit(30)
   ]);
   if(!alive)return;
   if(results[0].error)setError(results[0].error.message);
   if(results[1].error)setError(results[1].error.message);
   setOutlets((results[0].data||[]) as Outlet[]);
   const m=(results[1].data||[]) as Member[];setMembers(m);
   setTableCount(results[2].count||0);setMenuCount(results[3].count||0);
   setLogs((results[4].data||[]) as Log[]);
   const orderTotal=await client.from('orders').select('id',{head:true,count:'exact'}).eq('restaurant_id',activeId).not('status','in','(served,cancelled)');if(alive)setLiveOrderCount(orderTotal.count||0);
   if(m.length){
    const p=await client.from('staff_profiles').select('id,email,display_name,email_confirmed').in('id',m.map(x=>x.user_id));
    if(alive)setProfiles((p.data||[]) as Profile[]);
   }else setProfiles([]);
   if(alive)setLoading(false);
  }
  void fetchData();
  return()=>{alive=false};
 },[activeId,session.user.id]);

 async function refreshCurrent(){await reload();if(!supabase||!activeId)return;const client=supabase;const [a,b,c]=await Promise.all([
  client.from('outlets').select('id,restaurant_id,name,address,created_at').eq('restaurant_id',activeId).order('created_at'),
  client.from('restaurant_members').select('restaurant_id,user_id,role,created_at').eq('restaurant_id',activeId),
  client.from('activity_logs').select('id,action,entity_type,details,created_at,actor_id').eq('restaurant_id',activeId).order('created_at',{ascending:false}).limit(30)
 ]);setOutlets((a.data||[]) as Outlet[]);setMembers((b.data||[]) as Member[]);setLogs((c.data||[]) as Log[]);
 if(b.data?.length){const p=await client.from('staff_profiles').select('id,email,display_name,email_confirmed').in('id',b.data.map(x=>x.user_id));setProfiles((p.data||[]) as Profile[])}
 }
 function navigate(next:Section){setSection(next);setSuccess('');setError('');window.history.pushState(null,'',next==='overview'?'/dashboard':'/dashboard/'+next)}
 useEffect(()=>{const onPop=()=>setSection(initialSection());window.addEventListener('popstate',onPop);return()=>window.removeEventListener('popstate',onPop)},[]);
 async function mutate(action:()=>Promise<{error?:{message:string}|null}>,message:string):Promise<boolean>{
  setBusy(true);setError('');setSuccess('');
  try{const result=await action();if(result.error)throw new Error(result.error.message);setSuccess(message);await refreshCurrent();return true}
  catch(err){setError(readable(err));return false}
  finally{setBusy(false)}
 }
 async function addOutlet(e:FormEvent){e.preventDefault();if(!supabase||!canManage)return;const ok=await mutate(async()=>supabase!.from('outlets').insert({restaurant_id:activeId,name:outletName.trim(),address:outletAddress.trim()||null}),'Outlet created successfully.');if(ok){setShowOutlet(false);setOutletName('');setOutletAddress('')}}
 async function addStaff(e:FormEvent){
  e.preventDefault();
  if(!supabase||!isOwner||busy)return;
  setBusy(true);setError('');setSuccess('');
  try{
   const {data,error:inviteError}=await supabase.functions.invoke('invite-restaurant-staff',{
     body:{restaurant_id:activeId,email:staffEmail.trim().toLowerCase(),role:staffRole}
   });
   if(inviteError){
     let detail=inviteError.message;
     if(inviteError.context instanceof Response){
       try{
         const payload=await inviteError.context.json();
         if(typeof payload?.error==='string')detail=payload.error;
       }catch{}
     }
     throw new Error(detail);
   }
   setSuccess(typeof data?.message==='string'?data.message:'Staff member added.');
   setShowStaff(false);setStaffEmail('');
   await refreshCurrent();
  }catch(err){setError(readable(err))}
  finally{setBusy(false)}
 }
 async function updateRole(userId:string,next:Role){if(!supabase||!isOwner)return;await mutate(async()=>supabase!.rpc('change_restaurant_staff_role',{p_restaurant:activeId,p_user:userId,p_role:next}),'Staff role updated.')}
 async function removeStaff(userId:string){if(!supabase||!isOwner||!window.confirm('Remove this staff member from the restaurant?'))return;await mutate(async()=>supabase!.rpc('remove_restaurant_staff',{p_restaurant:activeId,p_user:userId}),'Staff member removed.')}
 async function deleteOutlet(id:string){if(!supabase||!canManage||!window.confirm('Delete this outlet? Associated tables will also be deleted.'))return;await mutate(async()=>supabase!.from('outlets').delete().eq('id',id).eq('restaurant_id',activeId),'Outlet deleted.')}
 async function rename(e:FormEvent){e.preventDefault();if(!supabase||!isOwner||!current)return;await mutate(async()=>supabase!.rpc('rename_restaurant',{p_restaurant:activeId,p_name:newRestaurantName.trim()}),'Restaurant name updated.')}
 if(!ready)return <Loader/>;
 if(!restaurants.length)return <div className="ws-app"><header className="ws-setup-nav"><Mark/><button className="ws-quiet" onClick={signOut}>Sign out ↗</button></header>{isAdmin?<Bootstrap reload={reload}/>:<div className="ws-awaiting"><Empty icon="◷" title="Waiting for restaurant access" description="Your account is authenticated, but it has not been added to a restaurant. Ask the restaurant owner to invite your registered email address." action={<><p className="ws-subtle">Signed in as {session.user.email}</p><button className="ws-button ws-outline" onClick={()=>void reload()}>Check again ↻</button></>}/></div>}{error&&<div className="ws-banner"><Notice kind="danger">{error}</Notice></div>}</div>;
 const pageTitle:Record<Section,string>={overview:'Good to see you.',menu:'Your menu, beautifully.',tables:'Tables & QR codes.',orders:'Live guest orders.',kitchen:'Kitchen display.',pos:'Billing & payments.',outlets:'Your locations.',team:'People make the place.',activity:'Every change, accounted for.',settings:'Workspace settings.'};
 const getProfile=(id:string)=>profiles.find(p=>p.id===id);
 return <div className="ws-app"><aside className="ws-sidebar"><Mark/><div className="ws-side-location"><div className="ws-side-location-label">YOUR RESTAURANT</div><select aria-label="Restaurant" value={activeId} onChange={e=>setActiveId(e.target.value)}>{restaurants.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select><span>{role?roleLabel(role):'Staff'} workspace</span></div><div className="ws-side-head">WORKSPACE</div><nav className="ws-side-nav">{navItems.map(n=><button key={n.key} className={section===n.key?'active':''} onClick={()=>navigate(n.key)} aria-current={section===n.key?'page':undefined}><span aria-hidden>{n.icon}</span>{n.label}</button>)}</nav><div className="ws-side-bottom"><div className="ws-version">FQR INTELLIGENT DINING<br/>Phase 02 · Foundation workspace</div><div className="ws-profile-small"><div className="ws-avatar">{session.user.email?.charAt(0).toUpperCase()}</div><div><strong>{getName(session.user.email)}</strong><span>{session.user.email}</span></div></div><button className="ws-quiet" onClick={signOut}>Sign out ↗</button></div></aside>
 <div className="ws-main">
 <header className="ws-topbar"><div><span className="ws-breadcrumb">WORKSPACE / {section.toUpperCase()}</span></div><div className="ws-top-actions"><span className="ws-online"><i/> Secure workspace</span><div className="ws-top-avatar">{session.user.email?.charAt(0).toUpperCase()}</div></div></header>
 <div className="ws-mobile-nav">{navItems.map(n=><button key={n.key} className={section===n.key?'active':''} onClick={()=>navigate(n.key)}>{n.label}</button>)}<button onClick={signOut}>Sign out ↗</button></div>
 <main className="ws-main-content">
 <div className="ws-page-heading"><div><div className="ws-kicker">{current.name.toUpperCase()} / {section.toUpperCase()}</div><h1>{pageTitle[section]}</h1><p>{section==='overview'?'Here is your restaurant at a glance.':section==='outlets'?'Manage where your team serves.':section==='team'?'Give the right people the right access.':section==='activity'?'A clear record of important workspace changes.':section==='menu'?'Build your categories and dishes.':section==='tables'?'Manage the table QR codes.':section==='orders'?'Every table order, live.':section==='kitchen'?'Prepare, ready, serve.':section==='pos'?'Manage billing and settlement.':'Manage the essentials for your restaurant.'}</p></div><span className="ws-role-pill">{role?roleLabel(role):'Staff'}</span></div>
 {error&&<Notice kind="danger">{error}</Notice>}{success&&<Notice kind="success">{success}</Notice>}{loading&&<p className="ws-subtle">Updating workspace…</p>}
 {(['menu','tables','orders','kitchen','pos'] as Section[]).includes(section)&&<Operations restaurantId={activeId} restaurantName={current.name} section={section as 'menu'|'tables'|'orders'|'kitchen'|'pos'} outlets={outlets} role={role||'server'}/>}
 {section==='overview'&&<><div className="ws-welcome-card"><div><div className="ws-kicker">YOUR SERVICE HQ</div><h2>Better service starts here.</h2><p>Foundation ready. Build your menu and table flow in the next development phases.</p><button className="ws-button ws-light" onClick={()=>navigate('outlets')}>Manage your locations ↗</button></div><div className="ws-welcome-art"><span>✳</span><span>FQR</span></div></div><div className="ws-stats"><div><span>RESTAURANT OUTLETS</span><strong>{outlets.length.toString().padStart(2,'0')}</strong><small>Registered locations</small></div><div><span>TEAM MEMBERS</span><strong>{members.length.toString().padStart(2,'0')}</strong><small>Including yourself</small></div><div><span>DINING TABLES</span><strong>{tableCount.toString().padStart(2,'0')}</strong><small>Guest ordering enabled</small></div><div><span>MENU ITEMS</span><strong>{menuCount.toString().padStart(2,'0')}</strong><small>Live menu builder</small></div></div><div className="ws-grid-two"><section className="ws-card"><div className="ws-card-title"><h3>Quick actions</h3><span>START HERE</span></div><div className="ws-actions-list"><button onClick={()=>navigate('menu')}><span>☷</span><div><strong>Build your menu</strong><small>Add dishes and categories</small></div><b>↗</b></button><button onClick={()=>navigate('tables')}><span>▦</span><div><strong>QR tables</strong><small>Create table codes</small></div><b>↗</b></button><button onClick={()=>navigate('orders')}><span>≡</span><div><strong>Live orders</strong><small>Track incoming guest orders</small></div><b>↗</b></button></div></section><section className="ws-card"><div className="ws-card-title"><h3>Building next</h3><span>ROADMAP</span></div><div className="ws-roadmap"><div><span className="ws-road-index">03</span><strong>Menu & QR management</strong><small>Create categories and table links</small></div><div><span className="ws-road-index">04</span><strong>Orders in motion</strong><small>{liveOrderCount} active orders</small></div><div><span className="ws-road-index">05</span><strong>Kitchen & POS</strong><small>Prepare food and record cash payments</small></div></div></section></div></>}
 {section==='outlets'&&<section className="ws-card ws-table-card"><div className="ws-card-title"><div><h3>Restaurant outlets</h3><p>{outlets.length} location{outlets.length===1?'':'s'} connected</p></div>{canManage&&<button className="ws-button ws-accent" onClick={()=>setShowOutlet(v=>!v)}>{showOutlet?'Close':'＋ Add outlet'}</button>}</div>{showOutlet&&canManage&&<form className="ws-inline-form" onSubmit={addOutlet}><Field label="Outlet name"><input required minLength={2} maxLength={120} value={outletName} onChange={e=>setOutletName(e.target.value)} placeholder="e.g. City Centre"/></Field><Field label="Address (optional)"><input value={outletAddress} onChange={e=>setOutletAddress(e.target.value)} placeholder="Full address"/></Field><button disabled={busy} className="ws-button ws-accent">Save outlet</button></form>}{outlets.length?<div className="ws-list">{outlets.map((o,i)=><div key={o.id} className="ws-item"><div className="ws-list-icon">⌂</div><div><strong>{o.name}</strong><small>{o.address||'No address set'} · Added {niceDate(o.created_at)}</small></div>{i===0&&<span className="ws-status">PRIMARY</span>}{canManage&&<button className="ws-text-danger" disabled={busy} onClick={()=>deleteOutlet(o.id)}>Delete</button>}</div>)}</div>:<Empty icon="⌂" title="No outlets yet" description="Create a location to start managing tables and menus."/>}</section>}
 {section==='team'&&<section className="ws-card ws-table-card"><div className="ws-card-title"><div><h3>Team & permissions</h3><p>{members.length} members · Owner-managed access</p></div>{isOwner&&<button className="ws-button ws-accent" onClick={()=>setShowStaff(v=>!v)}>{showStaff?'Close':'＋ Invite staff'}</button>}</div>{showStaff&&isOwner&&<form className="ws-inline-form" onSubmit={addStaff}><div className="ws-form-help">A new staff member receives an email invitation to set a password. Existing verified users are added instantly.</div><Field label="Staff email"><input type="email" required value={staffEmail} onChange={e=>setStaffEmail(e.target.value)} placeholder="colleague@restaurant.com"/></Field><Field label="Role"><select value={staffRole} onChange={e=>setStaffRole(e.target.value as Role)}>{(['manager','cashier','kitchen','server'] as Role[]).map(r=><option key={r} value={r}>{roleLabel(r)}</option>)}</select></Field><button disabled={busy} className="ws-button ws-accent">Send invitation</button></form>}{members.length?<div className="ws-list">{members.map(m=>{const p=getProfile(m.user_id);return <div key={m.user_id} className="ws-item"><div className="ws-list-icon">{(p?.display_name||p?.email||'?')[0].toUpperCase()}</div><div className="ws-member-label"><strong>{p?.display_name||getName(p?.email)||'Team member'} {m.user_id===session.user.id&&<small>(you)</small>}</strong><small>{p?.email||'Registered staff'}</small></div><span className={p?.email_confirmed?'ws-status':'ws-status ws-pending'}>{p?.email_confirmed?'ACTIVE':'INVITED'}</span>{isOwner&&m.role!=='owner'?<><select aria-label={'Change role for '+(p?.email||m.user_id)} value={m.role} disabled={busy} onChange={e=>updateRole(m.user_id,e.target.value as Role)}>{(['manager','cashier','kitchen','server'] as Role[]).map(r=><option value={r} key={r}>{roleLabel(r)}</option>)}</select><button disabled={busy} className="ws-text-danger" onClick={()=>removeStaff(m.user_id)}>Remove</button></>:<span className="ws-role-pill">{roleLabel(m.role)}</span>}</div>})}</div>:<Empty icon="♙" title="Your team is empty" description="Staff will appear once they are given restaurant access."/>}<p className="ws-footnote">Only owners can manage roles. The owner role is protected against reassignment and removal.</p></section>}
 {section==='activity'&&<section className="ws-card ws-table-card"><div className="ws-card-title"><div><h3>Activity timeline</h3><p>Recent audited restaurant changes</p></div><button className="ws-button ws-outline" onClick={refreshCurrent}>Refresh ↻</button></div>{canManage?(logs.length?<div className="ws-list">{logs.map(log=><div className="ws-item" key={log.id}><div className="ws-list-icon">↺</div><div><strong>{log.action.replaceAll('.',' · ').replaceAll('_',' ')}</strong><small>{log.entity_type} · {typeof log.details?.name==='string'?log.details.name+' · ':''}{niceDate(log.created_at)} · {new Date(log.created_at).toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})}</small></div></div>)}</div>:<Empty icon="◷" title="No activity yet" description="Restaurant and staff changes appear here as they happen."/>):<Empty icon="⌁" title="Restricted view" description="Only owners and managers can view the activity timeline."/>}</section>}
 {section==='settings'&&<div className="ws-grid-two"><section className="ws-card"><div className="ws-card-title"><h3>Restaurant details</h3></div><div className="ws-settings-details"><div><span>Restaurant slug</span><strong>{current.slug}</strong></div><div><span>Restaurant ID</span><code>{current.id}</code></div><div><span>Joined as</span><strong>{role&&roleLabel(role)}</strong></div></div>{isOwner&&<form onSubmit={rename} className="ws-settings-form"><Field label="Change restaurant name"><input minLength={2} maxLength={120} required placeholder={current.name} value={newRestaurantName} onChange={e=>setNewRestaurantName(e.target.value)}/></Field><button className="ws-button ws-accent" disabled={busy||!newRestaurantName.trim()}>Save name</button></form>}</section><section className="ws-card"><div className="ws-card-title"><h3>Account & security</h3></div><div className="ws-settings-details"><div><span>Signed-in email</span><strong>{session.user.email}</strong></div><div><span>Authentication</span><strong>Supabase Auth</strong></div><div><span>Member role</span><strong>{role&&roleLabel(role)}</strong></div></div><button className="ws-button ws-outline" onClick={signOut}>Sign out securely ↗</button></section></div>}
 </main></div></div>;
}

export default function StaffPortal(){
 const [session,setSession]=useState<Session|null>(null);
 const [checked,setChecked]=useState(!supabase);
 useEffect(()=>{if(!supabase)return;let live=true;const client=supabase;
  client.auth.getSession().then(async ({data,error})=>{if(!live)return;if(error||!data.session){setSession(null);setChecked(true);return}const {data:{user}}=await client.auth.getUser();if(live){setSession(user?data.session:null);setChecked(true)}});
  const {data:{subscription}}=client.auth.onAuthStateChange((_event,s)=>{if(live){setSession(s);setChecked(true)}});
  return()=>{live=false;subscription.unsubscribe()}
 },[]);
 async function signOut(){if(supabase)await supabase.auth.signOut();setSession(null);window.history.replaceState(null,'','/login')}
 if(window.location.pathname==='/reset-password')return <ResetPassword/>;
 if(!checked)return <Loader/>;
 if(!session)return <Login onLogin={s=>{setSession(s);window.history.replaceState(null,'','/dashboard')}}/>;
 return <Workspace session={session} signOut={signOut}/>;
}
