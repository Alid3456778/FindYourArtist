'use strict';
/* booking.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'booking',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead(me?.role==='customer'?(q.has('id')?orders.filter(o=>o.id===bookingId(q.get('id'))):orders.slice(0,1)):null);
}

function paymentReference(){
 try{
  const ref=sessionStorage.getItem('fya-payment-ref:'+bookingId(q.get('id')))||'';
  return /^[a-f0-9-]{12}$/i.test(ref)?renderTemplate("booking-paymentreference", {
  ref_1: esc(ref)
 }):'';
 }catch{return '';}
}
const checkingBooking=q.get('check')==='1'&&/^FYA-\d{8}$/.test(bookingId(q.get('id')));
let bookingCheckExpired=false,bookingCheckMessage='';
const checkingBookingView=()=>bookingCheckExpired?
 renderTemplate("booking-checkingbookingview", {
  content_1: esc(bookingCheckMessage||'If you paid, don’t pay again yet. Check My bookings or contact support with the reference below.'),
  bookingId_q_get_id_2: esc(bookingId(q.get('id'))),
  paymentReference_3: paymentReference(),
  content_4: renderTemplate("booking-link-check-again",{url:esc('booking.html?id='+encodeURIComponent(bookingId(q.get('id')))+'&check=1')}),
  supportBlock_5: supportBlock()
 }):
 renderTemplate("booking-checkingbookingview-2", {
  content_1: brushLoader('Checking for booking confirmation…'),
  paymentReference_2: paymentReference()
 });
const cancellationText=p=>p&&Number.isInteger(p.percent)&&Number.isSafeInteger(p.amountPaise)?(p.amountPaise===0?'No refund is due.':'Policy refund: '+p.percent+'% of your advance ('+money(p.amountPaise/100)+').'): '';
const pageView=()=>{const o=currentOrder();if(!o)return showPageMessage(checkingBooking?checkingBookingView():missingPageView());const done=o.status==='Completed';return bindPage({
  "confirmation-symbol": o.status==='Confirmed'?renderTemplate("booking-pageview-item"):'',
  "booking-number": esc(o.id),
  "heading": o.status==='Confirmed'?renderTemplate("booking-pageview-item-2"):'Booking details',
  "status": status(o.status),
  "cancellation-notice": o.status==='Confirmed'&&o.cancelRequested?renderTemplate("booking-pageview-item-3",{policy_text:esc(cancellationText(o.cancellationPolicy))}):'',
  "cancellation-estimate": o.cancellationEstimate?esc("Estimate at page load: "+cancellationText(o.cancellationEstimate)+" Final eligibility is fixed when you submit."):"",
  "artist-portrait": artistPortrait({name:o.artistName||artistBy(o.artist).name,profilePhoto:o.artistPhoto},'booking-portrait',false,false),
  "services": esc(o.service),
  "service-lines": serviceBreakdown(o,'booking-service-line'),
  "surcharge": o.surcharge?renderTemplate('booking-surcharge-line',{surcharge:money(o.surcharge)}):'',
  "artist-name": esc(o.artistName||artistBy(o.artist).name),
  "appointment-time": esc(o.date+' · '+o.time),
  "service-address": esc(personFor(o).address||'Address not recorded'),
  "total": money(o.total),
  "advance": money(advancePaid(o)),
  "balance": money(balanceRemaining(o)),
  "refund-line": o.refundAmount!=null?renderTemplate("booking-pageview-item-4", {
  o_refundAmount_1: money(o.refundAmount)
 }):'',
  "booking-support": supportBlock(),
  "receipt-url": '/api/bookings/'+encodeURIComponent(o.id)+'/receipt',
  "cancel-action": 'cancel:'+o.id,
  "review-section": done?renderTemplate("booking-pageview-item-5", {
  content_1: (o.reviewed||reviews.some(r=>r.order===o.id||r.bookingId===o.id))?renderTemplate("booking-pageview-item-item"):renderTemplate("booking-pageview-item-item-2", {
  o_id_1: esc(o.id)
 })
 }):''
 })};
function pollBooking(){
 if(!checkingBooking||currentOrder())return;
 const until=Date.now()+120000;
 let busy=false;
 const check=async()=>{
  if(Date.now()>=until){clearInterval(timer);bookingCheckExpired=true;render();return;}
  if(document.hidden||busy)return;
  busy=true;
  try{
   const reply=await api('/bookings/'+encodeURIComponent(bookingId(q.get('id')))+ '/payment-status','POST');
   await refresh();
   if(currentOrder()){clearInterval(timer);render();}
   else if(reply.status==='Cancelled'&&reply.refundStatus){
    clearInterval(timer);bookingCheckExpired=true;
    bookingCheckMessage=reply.refundStatus==='Processed'?'The payment was refunded because the appointment was not confirmed.':'The appointment was not confirmed. Contact support for the latest on your refund before paying again.';
    render();
   }
  }catch{}finally{busy=false;}
 };
 const timer=setInterval(check,6500);check();
}
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='cancel'&&o?.status==='Confirmed'&&!o.cancelRequested&&o.canRequestCancellation!==false&&confirm('Request cancellation? '+(o.cancellationEstimate?cancellationText(o.cancellationEstimate)+' Final eligibility is fixed when you submit. ':'')+'The booking stays confirmed while an admin reviews it.')){await api('/bookings/'+encodeURIComponent(val)+'/cancel','POST');await reloadState('Cancellation requested.');return;}
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
 if(f.dataset.form==='review'){await api('/bookings/'+encodeURIComponent(f.dataset.id)+'/review','POST',{rating:Number(v('rating')),text:v('text')});await reloadState('Review saved.');return;}
}

function render(){
 if(!pageView())return;
 const o=currentOrder();
 $('#downloadReceipt').hidden=advancePaid(o)<=0;
 $('#requestCancellation').hidden=o.status!=='Confirmed'||!!o.cancelRequested||o.canRequestCancellation===false;
 $('#cancellationTerms').hidden=o.status!=='Confirmed';
}
async function reloadState(msg){
 await refresh();render();if(msg)toast(msg);
}

main.addEventListener('click',e=>{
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
  if(me?.role!=='customer'){renderShell();showPageMessage(renderTemplate("booking-boot-intro"));return;}
  renderShell();render();pollBooking();

 }catch(error){main.removeAttribute('aria-busy');renderShell();showPageMessage(renderTemplate("booking-boot-intro-3")+renderTemplate("booking-link-reload-page",{url:esc(location.pathname+location.search)}));}
}
boot();
