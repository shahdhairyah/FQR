import {useEffect,type ReactNode} from 'react';

export type InvoiceOrder={
 id:string;order_no:number;customer_name:string|null;notes:string|null;
 status:string;payment_status:string;payment_method:string|null;
 subtotal_paise:number;tax_paise:number;roundoff_paise:number;gst_bps:number;total_paise:number;created_at:string;
};
export type InvoiceLine={order_id:string;name:string;quantity:number;unit_price_paise:number;line_total_paise:number};

const money=(paise:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:2,maximumFractionDigits:2}).format(paise/100);
const date=(value:string)=>new Intl.DateTimeFormat('en-IN',{dateStyle:'long',timeStyle:'short'}).format(new Date(value));
const formatMethod=(method:string|null)=>method==='cashfree'?'Cashfree / Online':method==='cash'?'Cash':'Not recorded';
function Detail({label,children}:{label:string;children:ReactNode}){return <div className="fqr-invoice-detail"><span>{label}</span><strong>{children}</strong></div>}

export default function InvoicePreview({order,items,restaurant,outlet,table,gstin,onClose}:{
 order:InvoiceOrder;items:InvoiceLine[];restaurant:string;outlet:string;table:string;gstin:string;onClose:()=>void;
}){
 const paid=order.payment_status==='paid';
 const taxable=order.gst_bps>0;
 const hasGstin=Boolean(gstin.trim());
 const isTaxInvoice=taxable&&hasGstin;
 const totalUnits=items.reduce((n,item)=>n+item.quantity,0);
 const totalItems=items.reduce((n,item)=>n+item.line_total_paise,0);
 const correctTotal=totalItems===order.subtotal_paise;
 useEffect(()=>{
  const onKey=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose()};
  document.addEventListener('keydown',onKey);
  return()=>document.removeEventListener('keydown',onKey);
 },[onClose]);
 return <div className="fqr-invoice-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)onClose()}}>
  <div className="fqr-invoice-shell" role="dialog" aria-modal="true" aria-label={'Invoice for order '+order.order_no}>
   <div className="fqr-invoice-controls">
    <div><span className="fqr-invoice-controls-kicker">FQR / BILLING STUDIO</span><strong>Invoice preview</strong></div>
    <div className="fqr-invoice-control-actions">
     <button type="button" className="fqr-invoice-control-secondary" onClick={onClose}>Close</button>
     <button type="button" className="fqr-invoice-control-primary" onClick={()=>window.print()}>Print / Save PDF <span aria-hidden="true">↗</span></button>
    </div>
   </div>
   <article className="fqr-invoice-paper" id="fqr-invoice-paper">
    <div className="fqr-invoice-topline"><span>FQR <b>✳</b></span><span>INTELLIGENT DINING SYSTEM</span></div>
    <header className="fqr-invoice-header">
     <div><span className="fqr-invoice-eyebrow">PREPARED WITH CARE</span><h1>{restaurant}</h1><p>{outlet}</p>{hasGstin&&<p className="fqr-invoice-gstin">GSTIN · {gstin}</p>}</div>
     <div className="fqr-invoice-title"><span>{isTaxInvoice?'TAX INVOICE':'ORDER RECEIPT'}</span><strong>#{String(order.order_no).padStart(5,'0')}</strong><small>FQR ORDER REFERENCE</small></div>
    </header>
    <div className={'fqr-invoice-status '+(paid?'fqr-invoice-paid':'fqr-invoice-unpaid')}>
     <span className="fqr-invoice-status-icon">{paid?'✓':'◷'}</span>
     <div><strong>{paid?'Payment received':'Payment pending'}</strong><span>{paid?'This order is marked paid in FQR.':'This is not proof of payment. Please collect payment.'}</span></div>
     <span>{paid?'PAID':'UNPAID'}</span>
    </div>
    <div className="fqr-invoice-metadata">
     <Detail label="ISSUED FOR">Order #{order.order_no}</Detail>
     <Detail label="ORDER DATE">{date(order.created_at)}</Detail>
     <Detail label="TABLE">{table}</Detail>
     <Detail label="CUSTOMER">{order.customer_name||'Walk-in guest'}</Detail>
     <Detail label="PAYMENT METHOD">{formatMethod(order.payment_method)}</Detail>
     <Detail label="ORDER STATUS">{order.status.toUpperCase()}</Detail>
    </div>
    <section className="fqr-invoice-items">
     <div className="fqr-invoice-sectiontitle"><h2>Order summary</h2><span>{totalUnits} {totalUnits===1?'ITEM':'ITEMS'}</span></div>
     <table>
      <thead><tr><th>ITEM DESCRIPTION</th><th>QTY</th><th>RATE</th><th>AMOUNT</th></tr></thead>
      <tbody>{items.map((item,index)=><tr key={index}><td><span className="fqr-invoice-item-number">{String(index+1).padStart(2,'0')}</span><strong>{item.name}</strong></td><td>{item.quantity}</td><td>{money(item.unit_price_paise)}</td><td>{money(item.line_total_paise)}</td></tr>)}</tbody>
     </table>
     {items.length===0&&<p className="fqr-invoice-empty">Order items are not available. Itemized invoice cannot be verified.</p>}
     {!correctTotal&&<p className="fqr-invoice-alert">Line items do not match the stored subtotal. Please verify before issuing this document.</p>}
    </section>
    <div className="fqr-invoice-total-section">
     <div className="fqr-invoice-note"><span>ORDER NOTE</span><p>{order.notes||'Thank you for visiting. We hope you enjoyed your experience.'}</p><span className="fqr-invoice-operator">Prepared digitally with FQR</span></div>
     <div className="fqr-invoice-totals">
      <div><span>Subtotal</span><strong>{money(order.subtotal_paise)}</strong></div>
      <div><span>{taxable?'GST ('+(order.gst_bps/100)+'%)':'Tax'}</span><strong>{money(order.tax_paise)}</strong></div>
      {order.roundoff_paise!==0&&<div><span>Round-off adjustment</span><strong>{order.roundoff_paise>0?'+':'−'}{money(Math.abs(order.roundoff_paise))}</strong></div>}
      <div className="fqr-invoice-grand-total"><span>TOTAL AMOUNT</span><strong>{money(order.total_paise)}</strong></div>
      <div className="fqr-invoice-total-caption">INCLUSIVE OF SHOWN TAXES · INR</div>
     </div>
    </div>
    <footer className="fqr-invoice-footer"><div><span>THANK YOU FOR DINING WITH US</span><strong>Great food. Great moments.</strong></div><div className="fqr-invoice-footer-brand">POWERED BY <strong>FQR.</strong><small>SCAN · ORDER · ENJOY</small></div></footer>
   </article>
   <p className="fqr-invoice-preview-disclaimer">Print or choose “Save as PDF” in your browser. Review tax details and local invoicing requirements before issuing an official tax invoice.</p>
  </div>
 </div>;
}
