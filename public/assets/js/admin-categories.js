'use strict';
/* admin-categories.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'admin-categories',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}

const pageView=()=>renderTemplate("admin-categories-pageview-intro")+renderTemplate("admin-categories-pageview", {
  content_1: esc(''),
  content_2: table(['Category','Status','Actions'],categories.map((c,i)=>[esc(c.name),status(c.visible?'Visible':'Hidden'),'<div class="category-actions">'+action(c.visible?'Hide':'Show','category:'+i)+action('Delete','delete-category:'+i,'category-delete')+'</div>']))
 });
let categoryBusy=false;
async function categoryMutation(work){
 if(categoryBusy)return;
 categoryBusy=true;
 const controls=$$('button, input',main);
 controls.forEach(b=>b.disabled=true);
 try{await work();}finally{categoryBusy=false;controls.forEach(b=>{if(b.isConnected)b.disabled=false;});}
}
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(categoryBusy)return;
 if((act==='category'||act==='delete-category')&&categories[n]){
  const c=categories[n],url='/admin/categories/'+encodeURIComponent(c.name);
  if(act==='delete-category'){
   if(!confirm('Delete '+c.name+'? Artists in this category will stop receiving new bookings. Existing partners and bookings will stay. You can restore it by adding the same category again.'))return;
   await categoryMutation(async()=>{await api(url,'DELETE');await reloadState('Category deleted.');});
  }else{
   await categoryMutation(async()=>{await api(url,'PATCH',{visible:!c.visible});await reloadState('Category updated.');});
  }
  return;
 }
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim();
 if(f.dataset.form==='category')await categoryMutation(async()=>{await api('/admin/categories','POST',{name:v('category')});await reloadState('Category added.');});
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
  if(!me){location.replace('login.html?next='+encodeURIComponent(location.pathname.split('/').at(-1)+location.search));return;}
  if(me?.role!=='admin'){renderShell();main.innerHTML=renderTemplate("admin-categories-boot-intro");return;}
  renderShell();render();

 }catch(error){main.removeAttribute('aria-busy');renderShell();main.innerHTML=renderTemplate("admin-categories-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
