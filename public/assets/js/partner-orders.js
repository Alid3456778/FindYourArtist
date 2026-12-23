'use strict';
/* partner-orders.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'partner-orders',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead(me?.role==='partner'?(orders):null);
}

const bookingRows=(items=orders)=>items.map(o=>[
 renderTemplate("partner-orders-bookingrows", {
  encodeURIComponent_o_id_1: encodeURIComponent(o.id),
  o_id_2: esc(o.id)
 }),
 o.customer?.name?renderTemplate("partner-orders-bookingrows-2", {
  o_customer_name_1: esc(o.customer.name),
  content_2: o.customer.address?renderTemplate("partner-orders-bookingrows-item", {
  o_customer_address_1: esc(o.customer.address)
 }):''
 }):'Hidden until confirmed',
 esc(o.service),esc(o.date+' · '+o.time),money(o.total),status(o.status),
 o.status==='Confirmed'&&o.canComplete&&!o.cancelRequested?action('Complete order','complete:'+o.id,'primary'):'—'
]);
const pageView=()=>renderTemplate("partner-orders-pageview-intro")+renderTemplate("partner-orders-pageview", {
  content_1: ['All',...bookingStatuses].map(s=>renderTemplate("partner-orders-pageview-item", {
  s_1: s,
  s_All_2: s==='All',
  s_3: s
 })).join('')
 })+renderTemplate('partner-orders-complete-dialog');
const renderPartner=(filter='All')=>{$('#partnerRows').innerHTML=table([...orderHeads,'Actions'],bookingRows(orders.filter(o=>o.artist===me?.artistId&&(filter==='All'||o.status===filter))));};
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='dismiss-complete'){const dlg=$('#completeOrderDialog');if(dlg&&!$('button[type=submit]',dlg)?.disabled)dlg.close();return;}
 if(act==='complete'){
  if(!o||o.status!=='Confirmed'||!o.canComplete||o.cancelRequested||o.artist!==me?.artistId)throw Error('This order is not eligible for completion.');
  const dlg=$('#completeOrderDialog'),form=$('form',dlg);form.reset();form.dataset.id=o.id;const error=$('.completion-error',form);error.hidden=true;error.textContent='';
  dlg.showModal();return;
 }
 if(act==='partner-filter'){$$('#partnerFilters button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));renderPartner(val);return;}
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
 if(f.dataset.form==='complete-order'){
  const order=orders.find(o=>o.id===f.dataset.id);
  if(!order?.canComplete||d.get('balanceReceived')!=='yes')throw Error('Confirm the appointment and balance before marking it completed.');
  await api('/bookings/'+encodeURIComponent(order.id)+'/status','POST',{status:'Completed',balanceReceived:true});
  $('#completeOrderDialog')?.close();await reloadState('Booking marked completed.');return;
 }
}

function render(){
 main.innerHTML=pageView();
 $('#completeOrderDialog')?.addEventListener('cancel',e=>{if($('button[type=submit]',e.currentTarget)?.disabled)e.preventDefault();});
 renderPartner();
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
 try{await submit(f);}catch(err){const inline=$('.completion-error',f);if(inline){inline.textContent=err.message;inline.hidden=false;}else toast(err.message);}finally{if(b)b.disabled=false;}
});

async function boot(){
 try{
  await refresh();
  main.removeAttribute('aria-busy');
  if(!me){location.replace('login.html?next='+encodeURIComponent(location.pathname.split('/').at(-1)+location.search));return;}
  if(me?.role!=='partner'){renderShell();main.innerHTML=renderTemplate("partner-orders-boot-intro");return;}
  renderShell();render();

 }catch(error){main.removeAttribute('aria-busy');renderShell();main.innerHTML=renderTemplate("partner-orders-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
