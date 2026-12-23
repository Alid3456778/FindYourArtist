'use strict';
/* partner-order.html: page-specific rendering, actions and state. */
const pageView=()=>{
 const o=currentOrder();
 if(!o||o.artist!==me?.artistId)return views['404']();
 const form=o.status==='Confirmed'&&o.canComplete&&!o.cancelRequested?renderTemplate("partner-order-form", {
  o_id_1: esc(o.id)
 }):'';
 return renderTemplate("partner-order-pageview-intro", {
  Order_esc_o_id_1: 'Order '+esc(o.id)
 })+renderTemplate("partner-order-pageview", {
  o_service_1: esc(o.service),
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
 });
};
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
 if(f.dataset.form==='complete-order'){
  const order=orders.find(o=>o.id===f.dataset.id);
  if(!order?.canComplete||d.get('balanceReceived')!=='yes')throw Error('Confirm the appointment and balance before marking it completed.');
  await api('/bookings/'+encodeURIComponent(order.id)+'/status','POST',{status:'Completed',balanceReceived:true});
  await reloadState('Booking marked completed.');return;
 }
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
  if((isInternal&&me?.role!==role)||(!isInternal&&restricted&&me?.role!=='customer')){renderShell();main.innerHTML=renderTemplate("partner-order-boot-intro");return;}
  renderShell();render();
  if(['index','policy','about'].includes(page)&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();

 }catch(error){main.removeAttribute('aria-busy');renderShell();if(page==='contact'){main.innerHTML=renderTemplate("partner-order-boot-intro-2")+contactChannels();return;}main.innerHTML=renderTemplate("partner-order-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
