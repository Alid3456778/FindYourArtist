'use strict';
/* admin-reviews.html: page-specific rendering, actions and state. */
const pageView=()=>renderTemplate("admin-reviews-pageview-intro")+renderTemplate("admin-reviews-pageview", {
  content_1: table(['Customer','Artist','Rating','Review','Status','Actions'],reviews.map((r,i)=>[esc(r.name),esc(r.artist),'★ '+r.rating,esc(r.text),status(r.hidden?'Hidden':'Visible'),renderTemplate("admin-reviews-pageview-item", {
  content_1: action(r.hidden?'Show':'Hide','hide-review:'+i),
  content_2: action('Delete','delete-review:'+i)
 })]))
 });
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='hide-review'&&reviews[n]){const r=reviews[n];await api('/admin/reviews/'+encodeURIComponent(r.id)+'/visibility','POST',{hidden:!r.hidden});await reloadState('Review visibility updated.');return;}
 if(act==='delete-review'&&reviews[n]&&confirm('Permanently delete this review?')){await api('/admin/reviews/'+encodeURIComponent(reviews[n].id),'DELETE');await reloadState('Review deleted.');return;}
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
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
  if((isInternal&&me?.role!==role)||(!isInternal&&restricted&&me?.role!=='customer')){renderShell();main.innerHTML=renderTemplate("admin-reviews-boot-intro");return;}
  renderShell();render();
  if(['index','policy','about'].includes(page)&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();

 }catch(error){main.removeAttribute('aria-busy');renderShell();if(page==='contact'){main.innerHTML=renderTemplate("admin-reviews-boot-intro-2")+contactChannels();return;}main.innerHTML=renderTemplate("admin-reviews-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
