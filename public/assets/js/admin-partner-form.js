'use strict';
/* admin-partner-form.html: page-specific rendering, actions and state. */
function partnerMapPanel(){return renderTemplate("admin-partner-form-partnermappanel");}
const serviceFields=(s=['',''])=>renderTemplate("admin-partner-form-servicefields", {
  s_1: esc(s[0]),
  s_2: esc(s[1])
 });
const twoDigits=n=>String(n).padStart(2,'0');
function slotClockFields(label,name,value){
 const n=minOf(value), exists=Number.isFinite(n), hh=exists?Math.floor(n/60):0;
 const opts=(values,selected)=>values.map(v=>renderTemplate("admin-partner-form-opts", {
  v_1: v,
  v_selected_selected_2: v===selected?'selected':'',
  v_3: v
 })).join('');
 return renderTemplate("admin-partner-form-slotclockfields", {
  label_1: label,
  name_2: name,
  content_3: opts(Array.from({length:12},(_,i)=>String(i+1)),exists?String(hh%12||12):''),
  name_4: name,
  content_5: opts(Array.from({length:60},(_,i)=>twoDigits(i)),exists?twoDigits(n%60):''),
  name_6: name,
  content_7: opts(['AM','PM'],exists?(hh<12?'AM':'PM'):'')
 });
}
function readSlotClock(data,name){
 const hours=data.getAll(name+'Hour'),minutes=data.getAll(name+'Minute'),periods=data.getAll(name+'Meridiem');
 return hours.map((h,i)=>{
  const hour=Number(h),minute=minutes[i],period=periods[i];
  if(!Number.isInteger(hour)||hour<1||hour>12||!/^([0-5][0-9])$/.test(minute)||!['AM','PM'].includes(period))return '';
  return twoDigits(hour%12+(period==='PM'?12:0))+':'+minute;
 });
}
const slotFields=(w={})=>renderTemplate("admin-partner-form-slotfields", {
  w_id_1: esc(w.id||''),
  content_2: select('Time of day (optional)','slotPeriod',[['','No label'],...PERIODS],w.period||''),
  content_3: slotClockFields('Start time','slotStart',w.start),
  content_4: slotClockFields('End time','slotEnd',w.end),
  w_surcharge_5: esc(w.surcharge||'')
 });
const pageView=()=>{const a=artists.find(x=>x.id===q.get('id'));return renderTemplate("admin-partner-form-pageview-intro", {
  content_1: a?'Edit partner':'Add partner'
 })+renderTemplate("admin-partner-form-pageview", {
  a_id_1: esc(a?.id||''),
  a_name_2: esc(a?.name),
  a_email_3: esc(a?.email||''),
  a_phone_4: esc(a?.phone||''),
  content_5: field('Password','password','password','',`autocomplete="new-password" minlength="12" ${a?'':'required'}`),
  content_6: select('Category','category',categories.map(c=>c.name),a?.category),
  a_area_7: esc(a?.area||''),
  a_lat_8: esc(a?.lat??''),
  a_lng_9: esc(a?.lng??''),
  a_radius_10: esc(a?.radius||10),
  a_years_11: esc(a?.years||1),
  partnerMapPanel_12: partnerMapPanel(),
  a_bio_13: esc(a?.bio||''),
  window_FYAPhotos_markup_a_14: window.FYAPhotos?.markup(a)||'',
  content_15: ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d=>renderTemplate("admin-partner-form-pageview-item", {
  d_1: d,
  content_2: (a?workdays(a):DEFAULT_DAYS).includes(d)?'checked':'',
  d_3: d
 })).join(''),
  content_16: (a?a.services:[undefined]).map(serviceFields).join(''),
  content_17: (a?hoursFor(a):[undefined]).map(slotFields).join('')
 })};
function inlineSlotError(text){const el=$('#inlineSlotError');el.hidden=false;el.textContent=text;el.focus();}
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='add-service'){$('#serviceRows').insertAdjacentHTML('beforeend',serviceFields());$$('#serviceRows [name=svc]').at(-1).focus();return;}
 if(act==='drop-service'){if($$('.service-row').length>1)b.closest('.service-row').remove();else toast('Keep at least one service.');return;}
 if(act==='add-slot'){$('#inlineSlots').insertAdjacentHTML('beforeend',slotFields());$$('#inlineSlots [name=slotStartHour]').at(-1).focus();return;}
 if(act==='drop-slot'){b.closest('.slot-row').remove();return;}
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
 if(f.dataset.form==='partner'){
  const services=d.getAll('svc').map((name,i)=>[name.trim(),Number(d.getAll('price')[i])]);
  const days=d.getAll('day'),starts=readSlotClock(d,'slotStart'),ends=readSlotClock(d,'slotEnd'),periods=d.getAll('slotPeriod'),ids=d.getAll('slotId');
  const slots=starts.map((start,i)=>({id:ids[i]||('slot-'+Date.now()+'-'+i),start,end:ends[i],period:PERIODS.includes(periods[i])?periods[i]:'',surcharge:Number(d.getAll('slotSurcharge')[i]||0)})).sort((a,b)=>minOf(a.start)-minOf(b.start));
  $('#inlineSlotError').hidden=true;
  if(days.length&&!slots.length){inlineSlotError('Add at least one start and end time, or uncheck all working days.');return;}
  if(slots.some(w=>!Number.isFinite(minOf(w.start))||!Number.isFinite(minOf(w.end))||minOf(w.end)<=minOf(w.start))){inlineSlotError('Each slot needs a start time and a later end time.');return;}
  if(slots.some((w,i)=>i>0&&minOf(w.start)<minOf(slots[i-1].end))){inlineSlotError('Two slots overlap. Adjust the times before saving.');return;}
  const photoData=window.FYAPhotos?.data(f)||{};
  const body={...photoData,name:v('name'),email:v('email'),phone:v('phone'),password,bio:v('bio'),category:v('category'),area:v('area'),radius:Number(v('radius')),years:Number(v('years')),lat:Number(v('lat')),lng:Number(v('lng')),days,services,slots};
  const id=f.dataset.id;await api('/admin/partners'+(id?'/'+encodeURIComponent(id):''),id?'PUT':'POST',body);
  location.href='admin-partners.html';
 }
}
main.addEventListener('change',e=>{
const name=e.target.name;
if(page==='admin-partner-form'&&['lat','lng'].includes(name)){const p=pointOf(partnerLat()?.value,partnerLng()?.value);if(p)partnerPicker?.set(p);}
});

function render(){
 main.innerHTML=pageView();
 window.FYAPhotos?.bind(main);
 bindMap();
 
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
  if((isInternal&&me?.role!==role)||(!isInternal&&restricted&&me?.role!=='customer')){renderShell();main.innerHTML=renderTemplate("admin-partner-form-boot-intro");return;}
  renderShell();render();
  if(['index','policy','about'].includes(page)&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();

 }catch(error){main.removeAttribute('aria-busy');renderShell();if(page==='contact'){main.innerHTML=renderTemplate("admin-partner-form-boot-intro-2")+contactChannels();return;}main.innerHTML=renderTemplate("admin-partner-form-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
