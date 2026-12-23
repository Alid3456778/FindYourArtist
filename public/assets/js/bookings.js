'use strict';
/* bookings.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'bookings',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead(me?.role==='customer'?(orders):null);
}

const pageView=()=>renderTemplate("bookings-pageview-intro")+renderTemplate("bookings-pageview", {
  content_1: orders.map(o=>renderTemplate("bookings-pageview-item", {
  status_o_status_1: status(o.status),
  o_id_2: esc(o.id),
  o_service_3: esc(o.service),
  content_4: esc(o.artistName||artistBy(o.artist).name),
  o_date_o_time_5: esc(o.date+' · '+o.time),
  content_6: btn('View booking','booking.html?id='+encodeURIComponent(o.id),'')
 })).join('')||renderTemplate("bookings-pageview-item-2")
 });
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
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

async function boot(){
 try{
  await refresh();
  main.removeAttribute('aria-busy');
  if(!me){location.replace('login.html?next='+encodeURIComponent(location.pathname.split('/').at(-1)+location.search));return;}
  if(me?.role!=='customer'){renderShell();main.innerHTML=renderTemplate("bookings-boot-intro");return;}
  renderShell();render();

 }catch(error){main.removeAttribute('aria-busy');renderShell();main.innerHTML=renderTemplate("bookings-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
