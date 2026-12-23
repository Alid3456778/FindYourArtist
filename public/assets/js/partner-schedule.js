'use strict';
/* partner-schedule.html: page-specific rendering, actions and state. */
let leaveMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1);
let pendingDays=new Set();
const leaveWidget=()=>renderTemplate("partner-schedule-leavewidget");
function renderLeaveCalendar(){
 const node=$('#leaveCalendar');if(!node)return;
 const year=leaveMonth.getFullYear(),month=leaveMonth.getMonth(),today=puneDate(),blank=(leaveMonth.getDay()+6)%7,last=new Date(year,month+1,0).getDate();
 const inMonth=Array.from({length:last},(_,i)=>{
  const d=new Date(year,month,i+1),key=dateISO(d),selected=pendingDays.has(key);
  return renderTemplate("partner-schedule-inmonth", {
  key_1: key,
  content_2: esc(d.toLocaleDateString('en-IN',{dateStyle:'full'})),
  selected_3: selected,
  key_today_disabled_4: key<today?'disabled':'',
  i_5: i+1
 });
 }).join('');
 const chosen=[...pendingDays].filter(k=>k>=today).sort();
 node.innerHTML=renderTemplate("partner-schedule-renderleavecalendar", {
  content_1: esc(leaveMonth.toLocaleDateString('en-IN',{month:'long',year:'numeric'})),
  content_2: ['Mo','Tu','We','Th','Fr','Sa','Su'].map(d=>renderTemplate("partner-schedule-renderleavecalendar-item", {
  d_1: d
 })).join(''),
  content_3: renderTemplate("partner-schedule-renderleavecalendar-item-2").repeat(blank),
  inMonth_4: inMonth,
  chosen_length_5: chosen.length,
  content_6: chosen.map(k=>renderTemplate("partner-schedule-renderleavecalendar-item-3", {
  k_1: esc(k)
 })).join('')
 });
}
const pageView=()=>renderTemplate("partner-schedule-pageview-intro")+renderTemplate("partner-schedule-pageview", {
  content_1: orders.filter(o=>o.artist===me?.artistId&&o.dateKey>=puneDate()&&o.status==='Confirmed').map(o=>renderTemplate("partner-schedule-pageview-item", {
  encodeURIComponent_o_id_1: encodeURIComponent(o.id),
  o_service_2: esc(o.service),
  o_date_o_time_3: esc(o.date+' · '+o.time)
 })).join('')||renderTemplate("partner-schedule-pageview-item-2"),
  leaveWidget_2: leaveWidget()
 });
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='leave-prev'||act==='leave-next'){leaveMonth=new Date(leaveMonth.getFullYear(),leaveMonth.getMonth()+(act==='leave-next'?1:-1),1);renderLeaveCalendar();return;}
 if(act==='leave-day'&&val>=puneDate()){if(pendingDays.has(val))pendingDays.delete(val);else pendingDays.add(val);renderLeaveCalendar();$('[data-action="leave-day:'+val+'"]')?.focus();return;}
 if(act==='leave-save'){await api('/partner/leave','PATCH',{days:[...pendingDays].filter(d=>d>=puneDate()).sort()});toast('Days off saved. Existing bookings remain.');return;}
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
}

function render(){
 main.innerHTML=pageView();
 renderLeaveCalendar();
 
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
  if((isInternal&&me?.role!==role)||(!isInternal&&restricted&&me?.role!=='customer')){renderShell();main.innerHTML=renderTemplate("partner-schedule-boot-intro");return;}
  renderShell();pendingDays=new Set(leaveSetFor(me?.artistId));render();
  if(['index','policy','about'].includes(page)&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();

 }catch(error){main.removeAttribute('aria-busy');renderShell();if(page==='contact'){main.innerHTML=renderTemplate("partner-schedule-boot-intro-2")+contactChannels();return;}main.innerHTML=renderTemplate("partner-schedule-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
