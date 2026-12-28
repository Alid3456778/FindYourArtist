'use strict';
/* admin-slots.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'admin-slots',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}

const pageView=()=>{
  const a=artists.find(x=>x.id===q.get('id'));
  return bindPage({"edit-slots-link":a?btn('Edit '+esc(a.name)+' slots',artistLink(a,'admin-partner-form')+'#partner-slots'):renderTemplate("admin-slots-pageview-link")});
};
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act]=b.dataset.action.split(':');
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
}

function render(){
 if(!pageView())return;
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
  if(me?.role!=='admin'){renderShell();showPageMessage(renderTemplate("admin-slots-boot-intro"));return;}
  renderShell();render();

 }catch(error){main.removeAttribute('aria-busy');renderShell();showPageMessage(renderTemplate("admin-slots-boot-intro-3")+renderTemplate("admin-slots-link-reload-page",{url:esc(location.pathname+location.search)}));}
}
boot();
