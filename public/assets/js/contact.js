'use strict';
/* contact.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'contact',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}

const pageView=()=>renderTemplate("contact-pageview-intro")+renderTemplate("contact-pageview", {
  profile_name_1: esc(profile.name),
  profile_email_2: esc(profile.email),
  icon_email_3: icon('email'),
  contactChannels_4: contactChannels()
 });
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
 if(f.dataset.form==='contact'){
  const result=f.querySelector('.contact-result');result.hidden=true;
  try{
   await api('/contact','POST',{name:v('name'),email:v('email'),message:v('message'),website:v('website')});
   f.reset();result.textContent='Thanks. Your message was sent.';result.classList.remove('is-error');
  }catch(err){result.textContent=err.status===403?'Your form session expired. Copy your message before refreshing, or email us directly.':err.message;result.classList.add('is-error');}
  result.hidden=false;result.focus({preventScroll:true});return;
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
  renderShell();render();

 }catch(error){main.removeAttribute('aria-busy');renderShell();main.innerHTML=renderTemplate("contact-boot-intro-2")+contactChannels();}
}
boot();
