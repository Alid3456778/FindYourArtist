'use strict';
/* booking.html: page-specific rendering, actions and state. */
function paymentReference(){
 try{
  const ref=sessionStorage.getItem('fya-payment-ref:'+bookingId(q.get('id')))||'';
  return /^[a-f0-9-]{12}$/i.test(ref)?renderTemplate("booking-paymentreference", {
  ref_1: esc(ref)
 }):'';
 }catch{return '';}
}
const checkingBooking=page==='booking'&&q.get('check')==='1'&&/^FYA-\d{8}$/.test(bookingId(q.get('id')));
let bookingCheckExpired=false,bookingCheckMessage='';
const checkingBookingView=()=>bookingCheckExpired?
 renderTemplate("booking-checkingbookingview", {
  content_1: esc(bookingCheckMessage||'If you paid, don’t pay again yet. Check My bookings or contact support with the reference below.'),
  bookingId_q_get_id_2: esc(bookingId(q.get('id'))),
  paymentReference_3: paymentReference(),
  content_4: btn('Check again','booking.html?id='+encodeURIComponent(bookingId(q.get('id')))+'&check=1',''),
  supportBlock_5: supportBlock()
 }):
 renderTemplate("booking-checkingbookingview-2", {
  content_1: brushLoader('Checking for booking confirmation…'),
  paymentReference_2: paymentReference()
 });
const pageView=()=>{const o=currentOrder();if(!o)return checkingBooking?checkingBookingView():views['404']();const done=o.status==='Completed';return renderTemplate("booking-pageview", {
  content_1: o.status==='Confirmed'?renderTemplate("booking-pageview-item"):'',
  o_id_2: esc(o.id),
  content_3: o.status==='Confirmed'?renderTemplate("booking-pageview-item-2"):'Booking details',
  status_o_status_4: status(o.status),
  content_5: o.status==='Confirmed'&&o.cancelRequested?renderTemplate("booking-pageview-item-3"):'',
  content_6: artistPortrait({name:o.artistName||artistBy(o.artist).name,profilePhoto:o.artistPhoto},'booking-portrait',false,true),
  o_service_7: esc(o.service),
  content_8: esc(o.artistName||artistBy(o.artist).name),
  o_date_o_time_9: esc(o.date+' · '+o.time),
  content_10: esc(personFor(o).address||'Address not recorded'),
  o_total_11: money(o.total),
  advancePaid_o_12: money(advancePaid(o)),
  balanceRemaining_o_13: money(balanceRemaining(o)),
  content_14: o.refundAmount!=null?renderTemplate("booking-pageview-item-4", {
  o_refundAmount_1: money(o.refundAmount)
 }):'',
  supportBlock_15: supportBlock(),
  content_16: advancePaid(o)>0?btn('Download receipt','/api/bookings/'+encodeURIComponent(o.id)+'/receipt',''):'',
  content_17: o.status==='Confirmed'&&!o.cancelRequested?action('Request cancellation','cancel:'+o.id):'',
  content_18: done?renderTemplate("booking-pageview-item-5", {
  content_1: (o.reviewed||reviews.some(r=>r.order===o.id||r.bookingId===o.id))?renderTemplate("booking-pageview-item-item"):renderTemplate("booking-pageview-item-item-2", {
  o_id_1: esc(o.id),
  select_Rating_rating_2: select('Rating','rating',['5','4','3','2','1'],'5')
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
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='cancel'&&o?.status==='Confirmed'&&!o.cancelRequested&&confirm('Request cancellation? The booking stays confirmed while an admin reviews it.')){await api('/bookings/'+encodeURIComponent(val)+'/cancel','POST');await reloadState('Cancellation requested.');return;}
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
 if(f.dataset.form==='review'){await api('/bookings/'+encodeURIComponent(f.dataset.id)+'/review','POST',{rating:Number(v('rating')),text:v('text')});await reloadState('Review saved.');return;}
}

function render(){
 main.innerHTML=pageView();
 
}
async function reloadState(msg){
 await refresh();render();if(msg)toast(msg);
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
  if(me&&['login','register'].includes(page)){location.replace(postAuthRoute());return;}
  const restricted=isInternal||['account','book','booking','bookings'].includes(page);
  if(restricted&&!me){location.replace('login.html?next='+encodeURIComponent(location.pathname.split('/').at(-1)+location.search));return;}
  if((isInternal&&me?.role!==role)||(!isInternal&&restricted&&me?.role!=='customer')){renderShell();main.innerHTML=renderTemplate("booking-boot-intro");return;}
  renderShell();render();pollBooking();
  if(['index','policy','about'].includes(page)&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();

 }catch(error){main.removeAttribute('aria-busy');renderShell();if(page==='contact'){main.innerHTML=renderTemplate("booking-boot-intro-2")+contactChannels();return;}main.innerHTML=renderTemplate("booking-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
