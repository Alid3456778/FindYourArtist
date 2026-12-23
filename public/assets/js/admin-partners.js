'use strict';
/* admin-partners.html: page-specific rendering, actions and state. */
const historyItems=(items,isPartner)=>items.map(o=>{
 const url='admin-orders.html?id='+encodeURIComponent(o.id);
 return renderTemplate("admin-partners-historyitems", {
  o_service_1: esc(o.service),
  o_id_2: esc(o.id),
  content_3: esc(isPartner?o.name:artistBy(o.artist).name),
  icon_calendar_4: icon('calendar'),
  o_date_5: esc(o.date),
  o_time_6: esc(o.time),
  o_total_7: money(o.total),
  status_adminOrderStatus_o_status_8: status(adminOrderStatus(o.status)),
  url_9: url,
  o_id_10: esc(o.id)
 });
}).join('');
function directory(heads,rows,isPartner){
 const itemName=isPartner?'orders':'bookings', title=isPartner?'Order history':'Booking history';
 const body=rows.map(({name,cells,items,actions},i)=>{
  const id='history-'+i, label=items.length+(items.length===1?(isPartner?' order':' booking'):' '+itemName);
  return renderTemplate("admin-partners-body", {
  name_1: esc(name),
  content_2: cells.map(([heading,content])=>renderTemplate("admin-partners-body-item", {
  heading_1: heading,
  content_2: content
 })).join(''),
  id_3: id,
  itemName_4: itemName,
  name_5: esc(name),
  label_6: label,
  itemName_7: itemName,
  items_length_8: items.length,
  chevron_9: chevron,
  actions_10: actions,
  heads_length_11: heads.length,
  id_12: id,
  id_13: id,
  id_14: id,
  title_15: title,
  name_16: esc(name),
  label_17: label,
  content_18: items.length?renderTemplate("admin-partners-body-item-2", {
  historyItems_items_isPartner_1: historyItems(items,isPartner)
 }):renderTemplate("admin-partners-body-item-3", {
  itemName_1: itemName
 })
 });
 }).join('');
 return renderTemplate("admin-partners-directory", {
  content_1: isPartner?'Artist directory':'Customer directory',
  content_2: heads.map(h=>renderTemplate("admin-partners-directory-item", {
  h_1: h
 })).join(''),
  content_3: body||renderTemplate("admin-partners-directory-item-2", {
  heads_length_1: heads.length
 })
 });
}
const pageView=()=>renderTemplate("admin-partners-pageview-intro")+renderTemplate("admin-partners-pageview", {
  content_1: directory(['Artist','Category','Base area','Status','Total earnings','Orders','Action'],artists.map(a=>({
 name:a.name,
 cells:[['Category',esc(a.category)],['Base area',esc(a.area)],['Status',status(availabilityStatus(a))],['Total earnings',renderTemplate("admin-partners-pageview-item", {
  partnerIncome_a_id_1: money(partnerIncome(a.id))
 })]],
 items:orders.filter(o=>o.artist===a.id),
 actions:renderTemplate("admin-partners-pageview-item-2", {
  content_1: btn('Edit',artistLink(a,'admin-partner-form'),''),
  content_2: action(a.banned?'Unban':'Ban','ban:'+a.id),
  a_featured_primary_3: a.featured?'primary':'',
  featured_a_id_4: esc('featured:'+a.id),
  a_featured_true_5: a.featured===true,
  a_name_6: esc(a.name),
  content_7: a.featured?'Featured on home':'Feature on home'
 })
})),true),
  content_2: table(['Partner','Day off','Status'],artists.flatMap(a=>[...leaveSetFor(a.id)].sort().map(day=>[esc(a.name),esc(day),status('Approved')])))
 });
async function perform(e){
 const toggle=e.target.closest('[data-history]');
 if(toggle){
  const panel=document.getElementById(toggle.getAttribute('aria-controls'));
  const open=toggle.getAttribute('aria-expanded')!=='true';
  toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',toggle.getAttribute('aria-label').replace(/^(View|Hide)/,open?'Hide':'View'));
  toggle.querySelector('[data-toggle-copy]').textContent=(open?'Hide ':'View ')+(page==='admin-partners'?'orders':'bookings');
  panel.closest('tr').hidden=!open;return;
 }
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='featured'){
  const a=artists.find(x=>x.id===val);if(!a)return;
  b.disabled=true;
  try{
   await api('/admin/partners/'+encodeURIComponent(val)+'/featured','PATCH',{featured:!a.featured});
   await reloadState(a.featured?'Artist removed from homepage.':'Artist featured on homepage.');
  }finally{
   b.disabled=false;
   [...main.querySelectorAll('[data-action]')].find(x=>x.dataset.action==='featured:'+val)?.focus();
  }
  return;
 }
 if(act==='ban'){
  const a=artistBy(val);
  if(confirm((a.banned?'Unban ':'Ban ')+a.name+'?')){await api('/admin/partners/'+encodeURIComponent(val)+'/ban','POST',{banned:!a.banned});await reloadState('Partner status changed.');}return;
 }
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
  if((isInternal&&me?.role!==role)||(!isInternal&&restricted&&me?.role!=='customer')){renderShell();main.innerHTML=renderTemplate("admin-partners-boot-intro");return;}
  renderShell();render();
  if(['index','policy','about'].includes(page)&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();

 }catch(error){main.removeAttribute('aria-busy');renderShell();if(page==='contact'){main.innerHTML=renderTemplate("admin-partners-boot-intro-2")+contactChannels();return;}main.innerHTML=renderTemplate("admin-partners-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
