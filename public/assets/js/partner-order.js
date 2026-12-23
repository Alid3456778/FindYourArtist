'use strict';
/* partner-order.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'partner-order',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead(me?.role==='partner'?(q.has('id')?orders.filter(o=>o.id===bookingId(q.get('id'))):orders.slice(0,1)):null);
}

const pageView=()=>{
 const o=currentOrder();
 if(!o||o.artist!==me?.artistId)return missingPageView();
 const form=o.status==='Confirmed'&&o.canComplete&&!o.cancelRequested?renderTemplate("partner-order-form", {
  o_id_1: esc(o.id)
 }):'';
 return renderTemplate("partner-order-pageview-intro", {
  Order_esc_o_id_1: 'Order '+esc(o.id)
 })+renderTemplate("partner-order-pageview", {
  o_service_1: esc(o.service),
  item_details: serviceBreakdown(o,'partner-order-service-line'),
  surcharge_details: o.surcharge?renderTemplate('partner-order-surcharge-line',{surcharge:money(o.surcharge)}):'',
  status_o_status_2: status(o.status),
  o_date_o_time_3: esc(o.date+' · '+o.time),
  content_4: personFor(o).address?renderTemplate("partner-order-pageview-item", {
  o_name_1: esc(o.name),
  personFor_o_address_2: esc(personFor(o).address)
 }):'',
  balanceRemaining_o_5: money(balanceRemaining(o)),
  content_6: o.status==='Confirmed'&&o.cancelRequested?renderTemplate("partner-order-pageview-item-2"):'',
  content_7: o.status==='Confirmed'&&!o.canComplete&&!o.cancelRequested?renderTemplate("partner-order-pageview-item-3"):'',
  form_8: form
 })+renderTemplate("partner-order-complete-dialog");
};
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
  if(me?.role!=='partner'){renderShell();main.innerHTML=renderTemplate("partner-order-boot-intro");return;}
  renderShell();render();

 }catch(error){main.removeAttribute('aria-busy');renderShell();main.innerHTML=renderTemplate("partner-order-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
