'use strict';
/* admin-reviews.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'admin-reviews',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}

const pageView=()=>bindPage({
  "reviews-table": table(['Customer','Artist','Rating','Review','Status','Actions'],reviews.map((r,i)=>[esc(r.name),esc(r.artist),'★ '+r.rating,esc(r.text),status(r.hidden?'Hidden':'Visible'),renderTemplate("admin-reviews-pageview-item", {
  content_1: action(r.hidden?'Show':'Hide','hide-review:'+i),
  content_2: renderTemplate("admin-reviews-button-delete",{action:esc('delete-review:'+i)})
 })]))
 });
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='hide-review'&&reviews[n]){const r=reviews[n];await api('/admin/reviews/'+encodeURIComponent(r.id)+'/visibility','POST',{hidden:!r.hidden});await reloadState('Review visibility updated.');return;}
 if(act==='delete-review'&&reviews[n]&&confirm('Permanently delete this review?')){await api('/admin/reviews/'+encodeURIComponent(reviews[n].id),'DELETE');await reloadState('Review deleted.');return;}
}

function render(){
 if(!pageView())return;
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
  if(me?.role!=='admin'){renderShell();showPageMessage(renderTemplate("admin-reviews-boot-intro"));return;}
  renderShell();render();

 }catch(error){main.removeAttribute('aria-busy');renderShell();showPageMessage(renderTemplate("admin-reviews-boot-intro-3")+renderTemplate("admin-reviews-link-reload-page",{url:esc(location.pathname+location.search)}));}
}
boot();
