'use strict';
/* about.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'about',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}

const pageView=()=>renderTemplate("about-pageview-intro")+renderTemplate("about-pageview", {
  content_1: img('team','A professional kit of makeup brushes and tools','profile-art')
 });
const legacyContact=()=>{
 if(location.hash!=='#contact')return false;
 location.replace('contact.html');return true;
};
window.addEventListener('hashchange',legacyContact);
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
 if(legacyContact())return;
 try{
  await refresh();
  main.removeAttribute('aria-busy');
  renderShell();render();
  if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();

 }catch(error){main.removeAttribute('aria-busy');renderShell();main.innerHTML=renderTemplate("about-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
