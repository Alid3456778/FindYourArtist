'use strict';
/* partner-profile.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'partner-profile',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}

let leaveMonth=new Date(new Date().getFullYear(),new Date().getMonth(),1);
let pendingDays=new Set();
const leaveWidget=()=>renderTemplate("partner-profile-leavewidget");
function renderLeaveCalendar(){
 const node=$('#leaveCalendar');if(!node)return;
 const year=leaveMonth.getFullYear(),month=leaveMonth.getMonth(),today=puneDate(),blank=(leaveMonth.getDay()+6)%7,last=new Date(year,month+1,0).getDate();
 const inMonth=Array.from({length:last},(_,i)=>{
  const d=new Date(year,month,i+1),key=dateISO(d),selected=pendingDays.has(key);
  return renderTemplate("partner-profile-inmonth", {
  key_1: key,
  content_2: esc(d.toLocaleDateString('en-IN',{dateStyle:'full'})),
  selected_3: selected,
  key_today_disabled_4: key<today?'disabled':'',
  i_5: i+1
 });
 }).join('');
 const chosen=[...pendingDays].filter(k=>k>=today).sort();
 node.innerHTML=renderTemplate("partner-profile-renderleavecalendar", {
  content_1: esc(leaveMonth.toLocaleDateString('en-IN',{month:'long',year:'numeric'})),
  content_2: ['Mo','Tu','We','Th','Fr','Sa','Su'].map(d=>renderTemplate("partner-profile-renderleavecalendar-item", {
  d_1: d
 })).join(''),
  content_3: renderTemplate("partner-profile-renderleavecalendar-item-2").repeat(blank),
  inMonth_4: inMonth,
  chosen_length_5: chosen.length,
  content_6: chosen.map(k=>renderTemplate("partner-profile-renderleavecalendar-item-3", {
  k_1: esc(k)
 })).join('')
 });
}
const pageView=()=>{const a=artistBy(me?.artistId);return renderTemplate("partner-profile-pageview-intro")+renderTemplate("partner-profile-pageview", {
  content_1: profileImage(a,'Photo for '+a.name,'profile-art',true),
  a_name_2: esc(a.name),
  partner_code: esc(a.partnerCode||'Not available'),
  a_category_a_area_3: esc(a.category+' · '+a.area),
  a_years_4: esc(a.years||0),
  a_bio_5: esc(a.bio||''),
  content_6: workdays(a).join(', ')||'None · unavailable',
  content_7: hoursFor(a).map(w=>renderTemplate("partner-profile-pageview-item", {
  slotText_w_1: slotText(w)
 })).join('')||renderTemplate("partner-profile-pageview-item-2"),
  portfolioImages_a_8: portfolioImages(a),
  partnerIncome_a_id_9: money(partnerIncome(a.id)),
  content_10: a.services.map(s=>renderTemplate("partner-profile-pageview-item-3", {
  s_1: esc(s[0]),
  s_2: money(s[1])
 })).join(''),
  content_11: reviews.filter(r=>r.artist===a.name&&!r.hidden).map(r=>renderTemplate("partner-profile-pageview-item-4", {
  r_text_1: esc(r.text)
 })).join('')||renderTemplate("partner-profile-pageview-item-5"),
  leaveWidget_12: leaveWidget()
 })};
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='leave-prev'||act==='leave-next'){leaveMonth=new Date(leaveMonth.getFullYear(),leaveMonth.getMonth()+(act==='leave-next'?1:-1),1);renderLeaveCalendar();return;}
 if(act==='leave-day'&&val>=puneDate()){if(pendingDays.has(val))pendingDays.delete(val);else pendingDays.add(val);renderLeaveCalendar();$('[data-action="leave-day:'+val+'"]')?.focus();return;}
 if(act==='leave-save'){await api('/partner/leave','PATCH',{days:[...pendingDays].filter(d=>d>=puneDate()).sort()});toast('Days off saved. Existing bookings remain.');return;}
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

async function boot(){
 try{
  await refresh();
  main.removeAttribute('aria-busy');
  if(!me){location.replace('login.html?next='+encodeURIComponent(location.pathname.split('/').at(-1)+location.search));return;}
  if(me?.role!=='partner'){renderShell();main.innerHTML=renderTemplate("partner-profile-boot-intro");return;}
  renderShell();pendingDays=new Set(leaveSetFor(me?.artistId));render();

 }catch(error){main.removeAttribute('aria-busy');renderShell();main.innerHTML=renderTemplate("partner-profile-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
