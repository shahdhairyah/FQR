import GuestMenu from './GuestMenu';
import StaffPortal from './Workspace';
import { useState } from 'react';

const items = [
 {id:1,name:'Garden toast',desc:'Sourdough · avocado · herbs',price:249,emoji:'🥑'},
 {id:2,name:'Basil pesto pasta',desc:'Fresh basil · parmesan',price:329,emoji:'🍝'},
 {id:3,name:'Citrus cooler',desc:'Orange · mint · sparkling water',price:149,emoji:'🍊'}
];
const modules = [
 ['01','QR ordering','A digital menu right at the table.'],
 ['02','Kitchen display','Connect the dining room and kitchen.'],
 ['03','Point of sale','A streamlined billing workspace.'],
 ['04','Inventory','Keep ingredients and stock organized.'],
 ['05','Restaurant insights','Understand the numbers behind every service.'],
 ['06','Staff access','Give each team member the right permissions.']
];
const money = (n:number) => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(n);
function Brand(){return <a className="brand" href="/"><img src="/fqr.svg" alt="" width="39" height="39"/><span>FQR<span className="brand-dot">.</span></span></a>}
function Header(){return <header className="nav wrap"><Brand/><nav aria-label="Main navigation"><a href="/#experience">Experience</a><a href="/#modules">Modules</a><a href="/#about">About</a></nav><a className="button outline small" href="/login">Staff login <span aria-hidden>↗</span></a></header>}
function Footer(){return <footer className="wrap footer"><Brand/><span>Intelligent Dining System · Phases 03–07</span><a href="https://shahdhairyah.in">Developed by Shah Dhairya ↗</a></footer>}
function MenuDemo(){
 const [cart,setCart]=useState<Record<number,number>>({});
 const [notice,setNotice]=useState(false);
 const total=items.reduce((sum,i)=>sum+i.price*(cart[i.id]||0),0);
 const count=Object.values(cart).reduce((sum,n)=>sum+n,0);
 function change(id:number,delta:number){setNotice(false);setCart(c=>({...c,[id]:Math.max(0,(c[id]||0)+delta)}))}
 return <section className="demo" aria-label="Interactive sample menu"><div className="demo-top"><div><span className="eyebrow muted">FQR / INTERACTIVE PREVIEW</span><h2>Good food, good mood.</h2></div><span className="table-tag">Table 04</span></div>
 <div className="demo-list">{items.map(i=><article className="dish" key={i.id}><span className="dish-icon" aria-hidden>{i.emoji}</span><div className="dish-info"><strong>{i.name}</strong><small>{i.desc}</small><b>{money(i.price)}</b></div><div className="quantity">{!!cart[i.id]&&<><button aria-label={'Remove '+i.name} onClick={()=>change(i.id,-1)}>−</button><span>{cart[i.id]}</span></>}<button aria-label={'Add '+i.name} onClick={()=>change(i.id,1)}>+</button></div></article>)}</div>
 <div className="cart"><div><small>{count} {count===1?'item':'items'} · Sample menu</small><strong>{money(total)}</strong></div><button className="button dark" disabled={!count} onClick={()=>setNotice(true)}>Preview order ↗</button></div>
 <p className="demo-note" role="status">{notice?'Demo order previewed. No order or payment was submitted.':'Try adding a dish. This is a local demo only.'}</p></section>
}
function Home(){return <><Header/><main><section className="hero wrap"><div className="hero-copy"><div className="kicker"><span/> THE NEXT TABLE EXPERIENCE</div><h1>Great dining.<br/>Less <em>friction.</em></h1><p className="lead">One connected experience for guests, kitchens and restaurant teams. From the first scan to the final bill.</p><div className="actions"><a className="button primary" href="#experience">Explore FQR ↗</a><a className="button outline" href="/login">Open workspace</a></div><div className="hero-meta"><span>01 / SCAN</span><span>02 / ORDER</span><span>03 / ENJOY</span></div></div><MenuDemo/></section>
 <section className="strip"><div className="wrap strip-inner"><span>DESIGNED FOR REAL SERVICE.</span><b>One table.</b><b>One connected team.</b><b>One FQR.</b></div></section>
 <section id="experience" className="wrap section"><div className="section-heading"><div><span className="eyebrow">01 / THE EXPERIENCE</span><h2>From hello to<br/>the last bite.</h2></div><p>FQR brings the essential restaurant workflows into a single product. The interactive preview above demonstrates the intended guest experience.</p></div><div className="steps">{[['01','Scan','Open the menu on your own device.'],['02','Choose','Explore dishes and customize your selection.'],['03','Enjoy','A smoother experience from ordering to checkout.']].map(([n,t,d])=><article key={n}><span>{n} /</span><h3>{t}</h3><p>{d}</p></article>)}</div></section>
 <section id="modules" className="module-section"><div className="wrap section"><div className="section-heading"><div><span className="eyebrow">02 / PRODUCT ROADMAP</span><h2>Built around<br/>your restaurant.</h2></div><p>Menu management, QR table ordering, kitchen workflows and cash billing are available in the live staff workspace. Cashfree checkout requires gateway setup.</p></div><div className="modules">{modules.map(([n,t,d])=><article key={n}><span className="module-no">{n}</span><h3>{t}</h3><p>{d}</p><small>{['QR ordering','Kitchen display','Point of sale','Staff access'].includes(t)?'Available ↗':'Planned ↗'}</small></article>)}</div></div></section>
 <section id="about" className="wrap section about"><span className="eyebrow">03 / THE PHILOSOPHY</span><h2>Hospitality first.<br/><em>Technology second.</em></h2><p>Independent by design. FQR is a restaurant management system without subscription tiers or paywalled modules.</p><a className="button primary" href="/login">Staff workspace ↗</a></section></main><Footer/></>}
export default function App(){const path=window.location.pathname.replace(/\/$/,'');if(path==='/login'||path.startsWith('/dashboard')||path==='/reset-password')return <StaffPortal/>;if(/^\/order\/[0-9a-fA-F-]{36}$/.test(path))return <GuestMenu token={path.split('/')[2]}/>;if(path==='')return <Home/>;return <><Header/><main className="wrap section"><h1>Page not found.</h1><a className="button primary" href="/">Back to FQR</a></main><Footer/></>}
