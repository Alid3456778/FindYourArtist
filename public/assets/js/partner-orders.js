'use strict';
/* partner-orders.html: page-specific rendering, actions and state. */
const bookingRows=(items=orders,context='admin')=>items.map(o=>[context==='partner'?renderTemplate("partner-orders-bookingrows", {
  encodeURIComponent_o_id_1: encodeURIComponent(o.id),
  o_id_2: esc(o.id)
 }):esc(o.id),context==='partner'?(o.customer?.name?renderTemplate("partner-orders-bookingrows-2", {
  o_customer_name_1: esc(o.customer.name),
  content_2: o.customer.address?renderTemplate("partner-orders-bookingrows-item", {
  o_customer_address_1: esc(o.customer.address)
 }):''
 }):'Hidden until confirmed'):esc(o.name),esc(o.service),esc(o.date+' · '+o.time),money(o.total),...(context==='admin'?[money(advancePaid(o)),money(balanceRemaining(o))]:[]),status(context==='admin'?adminOrderStatus(o.status):o.status),...(context==='admin'?[renderTemplate("partner-orders-bookingrows-3", {
  content_1: action('Details','order:'+o.id),
  content_2: o.status==='Completed'&&!o.balance?action('Record balance','balance:'+o.id):''
 })]:[])]);
const pageView=()=>renderTemplate("partner-orders-pageview-intro")+renderTemplate("partner-orders-pageview", {
  content_1: ['All',...bookingStatuses].map(s=>renderTemplate("partner-orders-pageview-item", {
  s_1: s,
  s_All_2: s==='All',
  s_3: s
 })).join('')
 });
const renderPartner=(filter='All')=>{$('#partnerRows').innerHTML=table(orderHeads,bookingRows(orders.filter(o=>o.artist===me?.artistId&&(filter==='All'||o.status===filter)),'partner'));};
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='partner-filter'){$$('#partnerFilters button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));renderPartner(val);return;}
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
}

function render(){
 main.innerHTML=pageView();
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
 try{await submit(f);}catch(err){toast(err.message);}finally{if(b)b.disabled=false;}
});

async function boot(){

 try{
  
  await refresh();
  main.removeAttribute('aria-busy');
  if(me&&['login','register'].includes(page)){location.replace(postAuthRoute());return;}
  const restricted=isInternal||['account','book','booking','bookings'].includes(page);
  if(restricted&&!me){location.replace('login.html?next='+encodeURIComponent(location.pathname.split('/').at(-1)+location.search));return;}
  if((isInternal&&me?.role!==role)||(!isInternal&&restricted&&me?.role!=='customer')){renderShell();main.innerHTML=renderTemplate("partner-orders-boot-intro");return;}
  renderShell();render();
  if(['index','policy','about'].includes(page)&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();

 }catch(error){main.removeAttribute('aria-busy');renderShell();if(page==='contact'){main.innerHTML=renderTemplate("partner-orders-boot-intro-2")+contactChannels();return;}main.innerHTML=renderTemplate("partner-orders-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
