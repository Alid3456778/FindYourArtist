'use strict';
/* admin-partner-form.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'admin-partner-form',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}

// Partner creation/edit owns its map state; no customer booking logic here.
let partnerPinState=null;
const partnerPicker=createMapBinding();
function setPartnerPin(lat,lng){
 const point=pointOf(lat,lng);if(!point)return;
 partnerPinState={lat:Number(point.lat.toFixed(6)),lng:Number(point.lng.toFixed(6))};
 partnerPicker.set(partnerPinState);
 $('#partnerPinLabel').textContent='Partner base location selected.';
}
function bindMap(){
 partnerPicker.bind($('#partnerMap'),()=>partnerPinState,setPartnerPin,$('#partnerPinLabel'),$('#partnerCenter'),{
  selected:()=>partnerPinState?'Partner base location selected.':'Select the partner’s base location on the map.',
  unavailable:()=>partnerPinState?'Map imagery is unavailable. Your saved partner location is retained.':'Map imagery is unavailable. Please try again when the map loads to select the partner’s base location.'
 });
}
const serviceFields=(s=['',''])=>renderTemplate("admin-partner-form-servicefields", {
  s_1: esc(s[0]),
  s_2: esc(s[1]),
  s_3: esc(s[2]??1),
  s_4: esc(s[3]??'')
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
function categoryOptions(artist){
 const names=categories.map(c=>c.name);
 if(artist?.category&&!names.includes(artist.category))names.unshift([artist.category,artist.category+' (deleted — reassign or restore)']);
 return names;
}
// ID-proof UI and upload belong only to this admin page.
const proofTypes=['Aadhaar (masked)','Driving licence','Other identity document'];
const proofMaxBytes=5*1024*1024;
const proofMime={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',pdf:'application/pdf'};
let removeProof=false;
function identityProofValues(a){
 const proof=a?.idProof;
 const details=proof?((proof.mime==='application/pdf'?'PDF':'Image')+' · '+Math.max(1,Math.round(proof.size/1024))+' KB · Saved '+new Date(proof.uploadedAt).toLocaleDateString('en-IN')):'';
 return {
  "saved-proof":proof?renderTemplate("admin-partner-form-saved-proof",{
   type:esc(proof.type),details:esc(details),url:'/api/admin/partners/'+encodeURIComponent(a.id)+'/id-proof',
   view_label:proof.mime==='application/pdf'?'Download PDF':'View document'
  }):renderTemplate("admin-partner-form-no-proof"),
  "proof-options":'<option value="">Choose a type</option>'+proofTypes.map(type=>'<option value="'+esc(type)+'" '+(proof?.type===type?'selected':'')+'>'+esc(type)+'</option>').join('')
 };
}
function checkProofFile(file){
 const mime=file?.type||proofMime[file?.name.split('.').at(-1).toLowerCase()];
 if(!Object.values(proofMime).includes(mime)||!file.size||file.size>proofMaxBytes)throw Error('Choose a JPG, PNG, WebP or PDF file up to 5 MB.');
 return mime;
}
async function proofForSave(form){
 const file=form.elements.idProofFile.files[0];
 if(!file)return removeProof?{idProof:null}:{};
 const type=form.elements.idProofType.value;
 if(!proofTypes.includes(type))throw Error('Select the identity document type.');
 const mime=checkProofFile(file);
 const base64=await new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Could not read the ID proof file.'));
  reader.readAsDataURL(file);
 });
 return {idProof:{type,data:'data:'+mime+';base64,'+base64}};
}
function updateDisplayPriceFields(){
 const mode=$('#displayPriceMode').value,custom=mode!=='auto',range=mode==='range';
 $('#displayPriceFields').hidden=!custom;
 $('#displayPriceMaxField').hidden=!range;
 const min=$('[name=displayPriceMin]'),max=$('[name=displayPriceMax]');
 min.disabled=!custom;min.required=custom;
 max.disabled=!range;max.required=range;
}
main.addEventListener('change',e=>{
 if(e.target.name==='displayPriceMode'){updateDisplayPriceFields();return;}
 if(e.target.name!=='idProofFile')return;
 const file=e.target.files[0];if(!file)return;
 const message=$('#idProofStatus');
 // Selecting a replacement cancels a pending removal, even if the file is invalid.
 removeProof=false;
 const removeButton=$('[data-action=remove-id-proof]',main);
 if(removeButton){removeButton.classList.remove('is-pending');removeButton.textContent='Remove proof';removeButton.setAttribute('aria-pressed','false');}
 try{
  checkProofFile(file);
  message.textContent='Document selected. Save the partner to upload it securely.';
 }catch(error){e.target.value='';message.textContent=error.message+' The existing document, if any, will be kept.';}
});
const pageView=()=>{const a=artists.find(x=>x.id===q.get('id'));return bindPage({
  "heading": a?'Edit partner':'Add partner',
  "partner-code": a?.partnerCode?renderTemplate("admin-partner-form-partner-code",{code:esc(a.partnerCode)}):''
 ,
  "artist-id": esc(a?.id||''),
  "name": esc(a?.name),
  "email": esc(a?.email||''),
  "phone": esc(a?.phone||''),
  "category-options": categoryOptions(a).map(o=>{
   const [value,label]=Array.isArray(o)?o:[o,o];
   return renderTemplate("admin-partner-form-category-option",{value:esc(value),label:esc(label),selected:value===a?.category?"selected":""});
  }).join(''),
  "area": esc(a?.area||''),
  "radius": esc(a?.radius||10),
  "experience": esc(a?.years||1),
  "location-message": partnerPinState?"Partner base location selected.":"Select the partner’s base location on the map.",
  "biography": esc(a?.bio||''),
  ...identityProofValues(a),
  "service-rows": (a?a.services:[undefined]).map(serviceFields).join(''),
  "slot-rows": (a?hoursFor(a):[undefined]).map(slotFields).join('')
 })};
function inlineSlotError(text){const el=$('#inlineSlotError');el.hidden=false;el.textContent=text;el.focus();}
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act]=b.dataset.action.split(':');
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='remove-id-proof'){
  if(!removeProof&&!confirm('Remove the saved private ID proof when you save this partner?'))return;
  removeProof=!removeProof;
  if(removeProof)$('[name=idProofFile]',main).value='';
  b.textContent=removeProof?'Keep saved proof':'Remove proof';b.classList.toggle('is-pending',removeProof);b.setAttribute('aria-pressed',String(removeProof));
  $('#idProofStatus').textContent=removeProof?'The stored document will be removed when you save.':'The saved document will be kept.';return;
 }
 if(act==='add-service'){$('#serviceRows').insertAdjacentHTML('beforeend',serviceFields());$$('#serviceRows [name=svc]').at(-1).focus();return;}
 if(act==='drop-service'){if($$('.service-row').length>1)b.closest('.service-row').remove();else toast('Keep at least one service.');return;}
 if(act==='add-slot'){$('#inlineSlots').insertAdjacentHTML('beforeend',slotFields());$$('#inlineSlots [name=slotStartHour]').at(-1).focus();return;}
 if(act==='drop-slot'){b.closest('.slot-row').remove();return;}
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
 if(f.dataset.form==='partner'){
  if(!v('category'))throw Error('Add a category in Admin → Categories first.');
  const services=d.getAll('svc').map((name,i)=>[name.trim(),Number(d.getAll('price')[i]),Number(d.getAll('maxQuantity')[i]),String(d.getAll('serviceDescription')[i]??'').trim()]);
  const priceMode=v('displayPriceMode'),min=Number(v('displayPriceMin')),max=Number(v('displayPriceMax'));
  if(priceMode==='range'&&max<min)throw Error('Ending price must be greater than or equal to starting price.');
  const displayPrice=priceMode==='starting'?{mode:'starting',min}:priceMode==='range'?{mode:'range',min,max}:null;
  const days=d.getAll('day'),starts=readSlotClock(d,'slotStart'),ends=readSlotClock(d,'slotEnd'),periods=d.getAll('slotPeriod'),ids=d.getAll('slotId');
  const slots=starts.map((start,i)=>({id:ids[i]||('slot-'+Date.now()+'-'+i),start,end:ends[i],period:PERIODS.includes(periods[i])?periods[i]:'',surcharge:Number(d.getAll('slotSurcharge')[i]||0)})).sort((a,b)=>minOf(a.start)-minOf(b.start));
  $('#inlineSlotError').hidden=true;
  if(days.length&&!slots.length){inlineSlotError('Add at least one start and end time, or uncheck all working days.');return;}
  if(slots.some(w=>!Number.isFinite(minOf(w.start))||!Number.isFinite(minOf(w.end))||minOf(w.end)<=minOf(w.start))){inlineSlotError('Each slot needs a start time and a later end time.');return;}
  if(slots.some((w,i)=>i>0&&minOf(w.start)<minOf(slots[i-1].end))){inlineSlotError('Two slots overlap. Adjust the times before saving.');return;}
  if(!partnerPinState){const label=$('#partnerPinLabel');label.textContent='Select the partner’s base location on the map before saving.';label.scrollIntoView({block:'center'});throw Error(label.textContent);}
  const photoData=window.FYAPhotos?.data(f)||{};
  const privateProof=await proofForSave(f);
  const body={...photoData,...privateProof,name:v('name'),email:v('email'),phone:v('phone'),password,bio:v('bio'),category:v('category'),area:v('area'),radius:Number(v('radius')),years:Number(v('years')),lat:partnerPinState.lat,lng:partnerPinState.lng,days,services,slots,displayPrice};
  const id=f.dataset.id;await api('/admin/partners'+(id?'/'+encodeURIComponent(id):''),id?'PUT':'POST',body);
  location.href='admin-partners.html';
 }
}

function render(){
 const artist=artists.find(x=>x.id===q.get('id'));
 removeProof=false;
 partnerPinState=pointOf(artist?.lat,artist?.lng);
 if(!pageView())return;
 $('[name=password]',main).required=!artist;
 $('[name=password]',main).value='';
 $('#partner-password-edit-hint').hidden=!artist;
 $('[name=password]',main).setAttribute('aria-describedby','partner-password-hint'+(artist?' partner-password-edit-hint':''));
 $$('[name=day]',main).forEach(input=>input.checked=(artist?workdays(artist):DEFAULT_DAYS).includes(input.value));
 $('#displayPriceMode').value=artist?.displayPrice?.mode||'auto';
 $('[name=displayPriceMin]').value=artist?.displayPrice?.min??'';
 $('[name=displayPriceMax]').value=artist?.displayPrice?.max??'';
 updateDisplayPriceFields();
 window.FYAPhotos?.initialize(main,artist);
 bindMap();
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
  if(me?.role!=='admin'){renderShell();showPageMessage(renderTemplate("admin-partner-form-boot-intro"));return;}
  renderShell();render();

 }catch(error){main.removeAttribute('aria-busy');renderShell();showPageMessage(renderTemplate("admin-partner-form-boot-intro-3")+renderTemplate("admin-partner-form-link-reload-page",{url:esc(location.pathname+location.search)}));}
}
boot();
