'use strict';
/* admin-orders.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'admin-orders',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead(me?.role==='admin'?(q.has('id')?orders.filter(o=>o.id===bookingId(q.get('id'))):orders):null);
}

const bookingRows=(items=orders,context='admin')=>items.map(o=>[context==='partner'?renderTemplate("admin-orders-bookingrows", {
  encodeURIComponent_o_id_1: encodeURIComponent(o.id),
  o_id_2: esc(o.id)
 }):esc(o.id),context==='partner'?(o.customer?.name?renderTemplate("admin-orders-bookingrows-2", {
  o_customer_name_1: esc(o.customer.name),
  content_2: o.customer.address?renderTemplate("admin-orders-bookingrows-item", {
  o_customer_address_1: esc(o.customer.address)
 }):''
 }):'Hidden until confirmed'):esc(o.name),esc(o.service),esc(o.date+' · '+o.time),money(o.total),...(context==='admin'?[money(advancePaid(o)),money(balanceRemaining(o))]:[]),status(context==='admin'?adminOrderStatus(o.status):o.status),...(context==='admin'?[renderTemplate("admin-orders-bookingrows-3", {
  content_1: renderTemplate("admin-orders-button-details",{action:esc('order:'+o.id)}),
  content_2: o.status==='Completed'&&!o.balance?renderTemplate("admin-orders-button-record-balance",{action:esc('balance:'+o.id)}):''
 })]:[])]);
const pageView=()=>bindPage({
  "order-query": esc('')
 });
function renderAdminOrders(){const k=$('[name=orderStatus]',main).value, s=$('[name=orderQuery]',main).value.trim().toLowerCase();$('#adminRows').innerHTML=table(adminOrderHeads,bookingRows(orders.filter(o=>(k==='All'||adminOrderStatus(o.status)===k)&&[o.id,o.name,o.service].join(' ').toLowerCase().includes(s))));}
const staffDateTime=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'});
function refundReview(o){
 if(o.cancelRejected&&!o.cancelRequestedAt&&['Confirmed','Completed'].includes(o.status))return renderTemplate("admin-orders-rejection-notice");
 const requestedAt=o.cancelRequestedAt||o.cancelledAt;
 const confirmed=new Date(o.confirmedAt||0),cancelled=new Date(requestedAt||0);
 const max=Math.max(0,advancePaid(o)-(o.refundAmount||0));
 // Use the server's immutable request-time entitlement, not browser time.
 const policy=o.cancellationPolicy;
 const share=Number.isInteger(policy?.percent)&&Number.isSafeInteger(policy?.amountPaise)?policy.percent:null;
 const suggestion=share===null?null:Math.max(0,policy.amountPaise-Math.round((o.refundAmount||0)*100))/100;
 const legacy=policy?.version==='confirmation-v1';
 if(o.refundStatus==='Requested')return renderTemplate("admin-orders-refundreview-2", {
  content_1: renderTemplate("admin-orders-button-retry-this-refund",{action:esc('retry-refund:'+o.id)})
 });
 if(['Confirmed','Cancelled'].includes(o.status)&&o.cancelRequestedAt&&(!o.refundStatus||o.refundStatus==='review')&&policy?.amountPaise===0)return renderTemplate("admin-orders-refundreview", {
  policy_hint: legacy?'This request is being reviewed under the previous confirmation-based policy. No refund is due.':'The cancellation request was received within 48 hours of the appointment start. No refund is due.',
  content_1: renderTemplate("admin-orders-button-approve-cancellation-without-refund",{action:esc('approve-cancellation:'+o.id)})
 });
 const hint=share===null?'Review the cancellation before entering a refund amount.':legacy?`Previous policy at time of request: ${share}% of the advance. The amount is fixed by the recorded request.`:`The appointment-based policy at time of request calls for ${share}% of the advance. The amount is fixed by the recorded request.`;
 return (o.confirmedAt||o.cancelledAt?renderTemplate("admin-orders-refundreview-3", {
  content_1: o.confirmedAt?'Confirmed: '+esc(staffDateTime.format(confirmed))+' IST':'',
  content_2: o.cancelledAt?renderTemplate("admin-orders-refundreview-item")+esc(staffDateTime.format(cancelled))+' IST':''
 }):'')+
  (max>0&&(!o.refundStatus||o.refundStatus==='review')&&(share===null||suggestion>0)?renderTemplate("admin-orders-refundreview-4", {
  o_id_1: esc(o.id),
  hint_2: hint,
  content_3: field('Refund amount (₹)','refundAmount','number',suggestion>0?suggestion:'',share===null?`required min="0.01" max="${max}" step="0.01"`:`required readonly min="${suggestion}" max="${suggestion}" step="0.01"`)
 }):'');
}
function showOrder(id){
 const o=orders.find(x=>x.id===bookingId(id));if(!o)return;const p=$('#orderPanel');if(!p){location.href='admin-orders.html?id='+encodeURIComponent(o.id);return}
 const customer=personFor(o),partner=artistBy(o.artist);p.hidden=false;
 p.innerHTML=renderTemplate("admin-orders-showorder", {
  o_id_1: esc(o.id),
  o_service_2: esc(o.service),
  status_adminOrderStatus_o_status_3: status(adminOrderStatus(o.status)),
  content_4: o.status==='Confirmed'&&o.cancelRequested?renderTemplate("admin-orders-showorder-item"):'',
  content_5: o.requiresAdminReview?renderTemplate("admin-orders-showorder-item-2"):'',
  customer_name_o_name_6: esc(customer.name||o.name),
  content_7: esc(customer.phone||'Not on record'),
  content_8: esc(customer.email||'Not on record'),
  content_9: esc(customer.address||'Address not recorded'),
  partner_name_10: esc(partner.name),
  content_11: esc(partner.phone||'Not on record'),
  content_12: esc(partner.email||'Not on record'),
  partner_category_partner_area_13: esc(partner.category+' · '+partner.area),
  o_service_14: esc(o.service),
  item_details: serviceBreakdown(o,'admin-orders-service-line'),
  surcharge_details: o.surcharge?renderTemplate('admin-orders-surcharge-line',{surcharge:money(o.surcharge)}):'',
  o_dateKey_o_date_15: esc(o.dateKey||o.date),
  o_time_16: esc(o.time),
  o_paymentStatus_Pending_17: esc(o.paymentStatus||'Pending'),
  o_total_18: money(o.total),
  advancePaid_o_19: money(advancePaid(o)),
  balanceRemaining_o_20: money(balanceRemaining(o)),
  content_21: o.refundAmount!=null?renderTemplate("admin-orders-showorder-item-3", {
  o_refundAmount_1: money(o.refundAmount)
 }):'',
  content_22: o.refundStatus?renderTemplate("admin-orders-showorder-item-4", {
  content_1: esc(o.refundStatus==='Pending'?'Processing':o.refundStatus)
 }):'',
  refundReview_o_23: refundReview(o),
  statusForm_24: renderTemplate("admin-orders-status-form", {
   o_id_1: esc(o.id),
   statusControl_2: select('Order status','newOrderStatus',bookingStatuses,o.status),
   balance_note: o.balanceResetOnReopen?'Reopening this order as Confirmed clears the balance claim made during partner completion.':o.balance?'The separately recorded balance is retained.':''
  }),
  rejectCancellation_25: o.canRejectCancellation?renderTemplate("admin-orders-reject-cancellation",{o_id_1:esc(o.id)}):''
 });
 p.scrollIntoView({block:'nearest'});
}
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='order'){showOrder(val);return;}
 if(act==='approve-cancellation'&&(o?.cancelRequested||o?.cancelRequestedAt)&&confirm('Approve this cancellation without issuing a refund?')){await api('/bookings/'+encodeURIComponent(val)+'/approve-cancellation','POST',o.cancelRequestedAt?{expectedCancelRequestedAt:o.cancelRequestedAt}:{});await reloadState('Cancellation approved.');return;}
 if(act==='retry-refund'&&o?.refundStatus==='Requested'&&confirm('Retry the same refund request?')){await api('/bookings/'+encodeURIComponent(val)+'/refund','POST',{reason:'Retry recorded refund'});await reloadState('Refund checked.');return;}
 if(act==='balance'&&o&&confirm('Record that the remaining balance was paid directly to the partner?')){await api('/bookings/'+encodeURIComponent(val)+'/balance','POST');await reloadState('Balance payment recorded.');return;}
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
 if(f.dataset.form==='reject-cancellation'){
  const order=orders.find(o=>o.id===f.dataset.id);
  if(!order?.canRejectCancellation)throw Error('This cancellation request cannot be rejected.');
  if(confirm('Reject this cancellation and keep the appointment confirmed? No refund will be issued.')){
   await api('/bookings/'+encodeURIComponent(order.id)+'/reject-cancellation','POST',{reason:v('rejectReason')});
   await reloadState('Cancellation rejected. Booking remains confirmed.');
  }
  return;
 }
 if(f.dataset.form==='order-status'){
  const order=orders.find(o=>o.id===f.dataset.id),next=v('newOrderStatus');
  if(!order||!bookingStatuses.includes(next))throw Error('Choose a valid order status.');
  if(order.status===next){
   if(next==='Confirmed'&&order.canRejectCancellation){
    if(confirm('Reject this cancellation and keep the appointment confirmed? No refund will be issued.')){
     await api('/bookings/'+encodeURIComponent(order.id)+'/reject-cancellation','POST',{reason:v('statusReason')});
     await reloadState('Cancellation rejected. Booking remains confirmed.');
    }
   }else toast('That is already the order status.');
   return;
  }
  const prompt=next==='Cancelled'?'Cancel this order and release the slot? No refund is issued by this action.':next==='Confirmed'&&order.balanceResetOnReopen?'Reopen this order and clear the offline balance claim made during partner completion? Verified online payments are unchanged.':`Change this order to ${next}? This does not issue a refund or collect money.`;
  const rejectNote=next!=='Cancelled'&&order.cancelRequestedAt?' The pending customer cancellation will be rejected.':'';
  if(confirm(prompt+rejectNote)){
   await api('/bookings/'+encodeURIComponent(order.id)+'/status','POST',{status:next,reason:v('statusReason')});
   await reloadState('Order status updated to '+next+'.');
  }
  return;
 }
 if(f.dataset.form==='refund'){
  const amount=Number(v('refundAmount')),amountPaise=Math.round(amount*100);
  if(!Number.isSafeInteger(amountPaise)||amountPaise<1)throw Error('Enter a valid refund amount.');
  const order=orders.find(o=>o.id===f.dataset.id);
  if(!order)throw Error('Order not found. Reload and review it again.');
  if(confirm('Issue a '+money(amount)+' refund through Razorpay?')){await api('/bookings/'+encodeURIComponent(f.dataset.id)+'/refund','POST',{reason:v('reason'),amountPaise,...(order.cancelRequestedAt?{expectedCancelRequestedAt:order.cancelRequestedAt}:{})});await reloadState('Refund requested.');}
  return;
 }
}
main.addEventListener('change',e=>{
const name=e.target.name;
if(name==='orderStatus')renderAdminOrders();
});
main.addEventListener('input',e=>{if(e.target.name==='orderQuery')renderAdminOrders();});

function render(){
 if(!pageView())return;
 $('[name=orderStatus]').value='All';
 const panel=$('#orderPanel');panel.hidden=true;panel.replaceChildren();
 renderAdminOrders();
}
async function reloadState(msg){
 const activeId=$('#orderPanel h2')?.textContent.split(' · ')[0];
 await refresh();render();if(activeId)showOrder(activeId);if(msg)toast(msg);
}

main.addEventListener('click',e=>{
 const preview=e.target.closest('[data-preview-photo]');
 if(preview){showPhoto(preview);return;}
 perform(e).catch(err=>toast(err.message));
});
$('#header').addEventListener('click',e=>perform(e).catch(err=>toast(err.message)));
main.addEventListener('submit',async e=>{
 const f=e.target;if(!f.dataset.form)return;e.preventDefault();
 const b=f.querySelector('button[type=submit],button:not([type])');if(b)b.disabled=true;
 try{await submit(f);}catch(err){toast(err.message);}finally{if(b)b.disabled=false;}
});

async function boot(){
 try{
  await refresh();
  main.removeAttribute('aria-busy');
  if(!me){location.replace('login.html?next='+encodeURIComponent(location.pathname.split('/').at(-1)+location.search));return;}
  if(me?.role!=='admin'){renderShell();showPageMessage(renderTemplate("admin-orders-boot-intro"));return;}
  renderShell();render();
  if(q.get('id'))showOrder(bookingId(q.get('id')));
 }catch(error){main.removeAttribute('aria-busy');renderShell();showPageMessage(renderTemplate("admin-orders-boot-intro-3")+renderTemplate("admin-orders-link-reload-page",{url:esc(location.pathname+location.search)}));}
}
boot();
