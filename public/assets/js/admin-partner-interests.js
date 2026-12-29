'use strict';
/* admin-partner-interests.html: private lead listing and disposition. */
async function refresh(){
 const params=new URLSearchParams({page:'admin-partner-interests'});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}
const leadFilter=$('#lead-filter');
const dateFormat=new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'});
const statusLabels={new:'New',contacted:'Contacted',closed:'Closed'};
let leadPage=0,hasMore=false,loadingLeads=false;
function leadCard(x){
 const created=new Date(x.createdAt),updated=new Date(x.updatedAt||x.createdAt);
 return renderTemplate('interest-lead-card',{
  id:esc(x.id),name:esc(x.name),phone:esc(x.phone),email:esc(x.email),address:esc(x.address),
  status:esc(x.status),statusLabel:esc(statusLabels[x.status]||'New'),
  createdISO:esc(created.toISOString()),createdLabel:esc(dateFormat.format(created)),
  updatedISO:esc(updated.toISOString()),updatedLabel:esc(dateFormat.format(updated)),
  newSelected:x.status==='new'?'selected':'',contactedSelected:x.status==='contacted'?'selected':'',closedSelected:x.status==='closed'?'selected':''
 });
}
function paintLeadControls(){
 $('[data-action=previous-page]').disabled=loadingLeads||leadPage===0;
 $('[data-action=next-page]').disabled=loadingLeads||!hasMore;
 $('[data-action=refresh-leads]').disabled=loadingLeads;
 leadFilter.disabled=loadingLeads;
 $('#lead-page-number').textContent='Page '+(leadPage+1);
}
async function loadLeads(next=leadPage){
 if(loadingLeads)return;
 loadingLeads=true;paintLeadControls();
 main.setAttribute('aria-busy','true');
 try{
  const params=new URLSearchParams({page:String(next)});
  if(leadFilter.value)params.set('status',leadFilter.value);
  let data=await api('/admin/partner-interests?'+params);
  // A disposition change can remove the last row on a filtered page.
  if(!data.interests.length&&next>0){
   params.set('page',String(next-1));data=await api('/admin/partner-interests?'+params);
  }
  leadPage=data.page;hasMore=!!data.hasMore;
  bindPage({'lead-list':data.interests.map(leadCard).join('')||renderTemplate('interest-empty')});
 }catch(err){
  if(err.status===401||err.status===403){showPageMessage(renderTemplate('interest-denied'));return;}
  if($('#page-content').hidden)showPageMessage(renderTemplate('interest-unavailable'));
  else toast(err.message);
 }finally{
  loadingLeads=false;main.removeAttribute('aria-busy');paintLeadControls();
 }
}
leadFilter.addEventListener('change',()=>loadLeads(0));
main.addEventListener('click',e=>{
 const b=e.target.closest('[data-action]');if(!b)return;
 if(b.dataset.action==='previous-page'&&leadPage>0)loadLeads(leadPage-1);
 if(b.dataset.action==='next-page'&&hasMore)loadLeads(leadPage+1);
 if(b.dataset.action==='refresh-leads')loadLeads();
});
main.addEventListener('submit',async e=>{
 const f=e.target;if(f.dataset.form!=='interest-status')return;
 e.preventDefault();
 if(loadingLeads)return;
 const b=f.querySelector('button');if(b.disabled)return;
 b.disabled=true;
 try{
  await api('/admin/partner-interests/'+encodeURIComponent(f.dataset.id),'PATCH',{status:f.elements.status.value});
  toast('Lead status updated.');await loadLeads();
 }catch(err){toast(err.message);}
 finally{b.disabled=false;}
});
$('#header').addEventListener('click',async e=>{
 if(!e.target.closest('[data-action=logout]'))return;
 try{await api('/auth/logout','POST');location.href='index.html';}catch(err){toast(err.message);}
});
async function boot(){
 try{
  await refresh();
  if(!me){location.replace('login.html');return;}
  renderShell();
  if(me.role!=='admin'){showPageMessage(renderTemplate('interest-denied'));return;}
  await loadLeads();
 }catch{renderShell();showPageMessage(renderTemplate('interest-unavailable'));}
}
boot();
