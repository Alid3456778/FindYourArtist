'use strict';
/* book.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'book',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}

// Booking-specific map state and event handlers.
let pinState=readServicePin();
const servicePicker=createMapBinding();
const pinInput=()=>$('#pin');
function persistServicePin(){
 if(!pinState)return;
 const pin=pinInput()?.value.trim();if(pin!=null)pinState.pin=/^\d{6}$/.test(pin)?pin:'';
 saveServicePin(pinState);
}
function setPin(lat,lng){
 const point=pointOf(lat,lng);if(!point)return;
 pinState={...point,pin:pinState?.pin||''};persistServicePin();servicePicker.set(point);
 if($('#pinLabel'))$('#pinLabel').textContent='Service location selected.';
 picked=-1;loadSlots({findNext:true});
}
function bindMap(){
 servicePicker.bind($('#serviceMap'),()=>pinState,setPin,$('#pinLabel'),$('#serviceCenter'),{
  selected:()=>pinState?'Service location selected.':'Select your service address on the map or use your location.',
  unavailable:()=>pinState?'Map imagery is unavailable. Your selected service location is retained. Use your location if needed.':'Map imagery is unavailable. Use my location if you are at the service address, or try again when the map loads.'
 });
}
function pinPanel(){return renderTemplate("book-pinpanel", {
  content_1: pinState?'Service location selected.':'Select your service address on the map or use your location.'
 });}
let bookingDay=puneDate(),picked=-1,availableSlots=[],confirmedSlots=[],slotsRevision=0,checkoutPending=false;
let slotMessage='',nextOpenDate='';
const maxQuantity=item=>Number.isInteger(item?.[2])&&item[2]>0?item[2]:1;
const chosenServices=()=>$$('input[name=bookingService]:checked',main).map(input=>{
 const item=currentArtist().services.find(s=>s[0]===input.value);
 const quantity=Number(input.closest('.booking-service').querySelector('[name=bookingQuantity]').value);
 return item&&Number.isInteger(quantity)&&quantity>=1&&quantity<=maxQuantity(item)?{name:item[0],quantity,unitPaise:Math.round(Number(item[1])*100)}:null;
}).filter(Boolean);
function refreshServiceControls(){
 $$('.booking-service',main).forEach(row=>{
  const state=row.querySelector('[name=bookingService]').checked, qty=row.querySelector('[name=bookingQuantity]');
  const n=Number(qty.value);
  row.querySelector('[data-action=quantity-down]').disabled=checkoutPending||!state||n<=1;
  row.querySelector('[data-action=quantity-up]').disabled=checkoutPending||!state||n>=Number(qty.max);
  qty.disabled=checkoutPending||!state;
  row.querySelector('[name=bookingService]').disabled=checkoutPending;
  row.classList.toggle('is-selected',state);
 });
}
const dayLabel=d=>new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',weekday:'short',day:'numeric',month:'short'}).format(new Date(d+'T12:00:00+05:30'));
async function loadSlots({findNext=false}={}){
 const revision=++slotsRevision;availableSlots=[];confirmedSlots=[];picked=-1;nextOpenDate='';
 if(!$('#slotChoices'))return;
 if(!pinState||!bookingDay){slotMessage='';updateBook();return;}
 slotMessage='Checking available times…';updateBook();
 const pid=encodeURIComponent(currentArtist().id);
 const coordinates={lat:pinState.lat,lng:pinState.lng};
 try{
  if(findNext){
   const cal=await api('/artists/'+pid+'/availability?'+new URLSearchParams(coordinates));
   if(revision!==slotsRevision)return;
   const dateInput=$('[name=appointmentDate]');
   if(cal.minDate)dateInput.min=cal.minDate;
   if(cal.maxDate)dateInput.max=cal.maxDate;
   const available=cal.dates?.find(x=>x.date===bookingDay)||cal.dates?.[0];
   if(available){
    const moved=bookingDay!==available.date;
    bookingDay=available.date;dateInput.value=bookingDay;availableSlots=available.slots||[];confirmedSlots=available.confirmedSlots||[];
    slotMessage=moved?'Showing the next available day: '+dayLabel(bookingDay)+'.':'';
   }else{
    slotMessage=cal.message||'There are no open dates for this address in the next 30 days.';
    const result=await api('/artists/'+pid+'/slots?'+new URLSearchParams({date:bookingDay,...coordinates}));
    if(revision!==slotsRevision)return;
    availableSlots=result.slots||[];confirmedSlots=result.confirmedSlots||[];
   }
  }else{
   const result=await api('/artists/'+pid+'/slots?'+new URLSearchParams({date:bookingDay,...coordinates}));
   if(revision!==slotsRevision)return;
   availableSlots=result.slots||[];confirmedSlots=result.confirmedSlots||[];slotMessage=result.message||'';
   if(!availableSlots.length){
    const cal=await api('/artists/'+pid+'/availability?'+new URLSearchParams(coordinates));
    if(revision!==slotsRevision)return;
    nextOpenDate=(cal.dates?.find(d=>d.date>bookingDay)||cal.dates?.[0])?.date||'';
   }
  }
 }catch(error){if(revision!==slotsRevision)return;slotMessage=availableSlots.length?'':(slotMessage&&slotMessage!=='Checking available times…'?slotMessage:error.message);}
 if(revision===slotsRevision)updateBook();
}
const pageView=()=>{
 const a=currentArtist(),requested=Number(q.get('service')),i=Number.isInteger(requested)&&requested>=0&&requested<a.services.length?requested:0;
 if(!canBook(a)||!a.services.length)return renderTemplate("book-pageview-intro")+renderTemplate("book-pageview-link");
 const max=new Date(bookingDay+'T00:00:00Z');max.setUTCDate(max.getUTCDate()+30);
 return renderTemplate("book-pageview-intro-2")+renderTemplate("book-pageview", {
  content_1: artistPortrait(a,'booking-portrait',false,false),
  a_name_2: esc(a.name),
  a_category_3: esc(a.category),
  a_area_4: esc(a.area),
  profile_address_5: esc(profile.address||''),
  pinState_pin_6: esc(pinState?.pin||''),
  profile_phone_7: esc(profile.phone),
  pinPanel_8: pinPanel(),
  content_9: a.services.map((item,n)=>renderTemplate("book-pageview-item", {
  item_1: esc(item[0]),
  i_n_checked_2: i===n?'checked':'',
  item_3: esc(item[0]),
  item_4: money(item[1]),
  max_5: maxQuantity(item),
  item_6: esc(item[0])
 })).join(''),
  content_10: field('Appointment date','appointmentDate','date',bookingDay,`min="${puneDate()}" max="${max.toISOString().slice(0,10)}"`),
  supportBlock_11: supportBlock()
 });
};
function updateBook(){
 const summary=$('#paymentSummary'), slots=$('#slotChoices'); if(!summary||!slots)return;
 refreshServiceControls();
 const services=chosenServices(), t=availableSlots[picked];
 const surchargePaise=Math.round(Number(t?.surcharge||0)*100);
 const servicePaise=services.reduce((sum,s)=>sum+s.unitPaise*s.quantity,0);
 const totalPaise=servicePaise+surchargePaise;
 const advancePaise=Math.round(totalPaise/5);
 const total=totalPaise/100, advance=advancePaise/100;
 const note=$('#slotNote');note.hidden=!slotMessage||!availableSlots.length;note.textContent=slotMessage;
 const empty=pinState?(bookingDay?slotMessage||'No open times for this date.':'Choose a date.'):'Select the service location first.';
 const choices=[...availableSlots.map((w,i)=>({...w,i})),...confirmedSlots.map(w=>({...w,taken:true}))].sort((a,b)=>a.start.localeCompare(b.start));
 slots.innerHTML=choices.map(w=>w.taken?renderTemplate("book-updatebook", {
  slotText_w_1: slotText(w)
 }):renderTemplate("book-updatebook-2", {
  w_i_1: w.i,
  picked_w_i_2: picked===w.i,
  slotText_w_3: slotText(w)
 })).join('')+
  (!availableSlots.length?renderTemplate("book-updatebook-3", {
  empty_1: esc(empty),
  content_2: nextOpenDate?action('Show '+dayLabel(nextOpenDate),'next-available'):''
 }):'');
 summary.innerHTML=renderTemplate("book-updatebook-4", {
  content_1: services.length?services.map(s=>renderTemplate('book-summary-service',{name_1:esc(s.name),qty_2:s.quantity,unit_3:money(s.unitPaise/100),line_4:money(s.unitPaise*s.quantity/100)})).join('')+(surchargePaise?renderTemplate('book-summary-surcharge',{amount_1:money(surchargePaise/100)}):''):'Choose one or more services.',
  content_2: t?slotText(t):'Choose an available time to continue.',
  total_3: money(total),
  advance_4: money(advance),
  total_advance_5: money((totalPaise-advancePaise)/100),
  t_service_checkoutPending_disabled_6: t&&services.length&&!checkoutPending?'':'disabled',
  checkoutPhase_brushLoader_checkoutPhase_7: checkoutPhase?brushLoader(checkoutPhase):''
 });
}
let checkoutScript=null, checkoutPhase='';
function keepPaymentReference(id,e){
 if(/^[a-f0-9-]{12}$/i.test(e?.reference||'')){
  try{sessionStorage.setItem('fya-payment-ref:'+id,e.reference);}catch{}
 }
}
function loadCheckout(){
 if(window.Razorpay)return Promise.resolve();
 if(!checkoutScript)checkoutScript=new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='https://checkout.razorpay.com/v1/checkout.js';script.async=true;
  const finish=err=>{clearTimeout(timer);if(err){script.remove();checkoutScript=null;reject(Error('Payment checkout is unavailable. Please try again.'));}else resolve();};
  const timer=setTimeout(()=>finish(true),10000);
  script.onload=()=>finish(!window.Razorpay);script.onerror=()=>finish(true);document.head.append(script);
 });
 return checkoutScript;
}
async function checkout(){
 const slot=availableSlots[picked], services=chosenServices();
 const address=$('#street').value.trim(), pin=$('#pin').value.trim(), phone=$('#bookingPhone').value.trim();
 if(!slot||!services.length||!pinState||!address||!/^\d{6}$/.test(pin)||!phone)throw Error('Enter a service address, six-digit PIN code and contact phone, then choose one or more services and a slot.');
 if(checkoutPending)return; checkoutPending=true; checkoutPhase='Opening secure checkout…'; updateBook();
 const problem=$('#checkoutError');if(problem){problem.hidden=true;problem.textContent='';}
 let closeCreatedAttempt=null;
 try{
  await loadCheckout();
  const result=await api('/bookings','POST',{artistId:currentArtist().id,date:bookingDay,slotId:slot.id,services:services.map(({name,quantity})=>({name,quantity})),address,pin,lat:pinState.lat,lng:pinState.lng,phone});
  const bookingUrl='booking.html?id='+encodeURIComponent(result.bookingId)+'&check=1';
  const orderPath='/bookings/'+encodeURIComponent(result.bookingId);
  let finishing=false;
  const release=async()=>{
   if(finishing)return;finishing=true;
   checkoutPhase='Checking this payment attempt…';updateBook();
   try{
    const outcome=await api(orderPath+'/abandon','POST');
    if(outcome.checking){location.href=bookingUrl;return;}
    checkoutPhase='';checkoutPending=false;await loadSlots();
    toast('Checkout closed. No booking was created.');
   }catch(e){
    // The provider could still have a payment. Don't encourage a duplicate attempt.
    keepPaymentReference(result.bookingId,e);location.href=bookingUrl;
   }
  };
  closeCreatedAttempt=release;
  // const gateway=new Razorpay({...result.razorpay,name:'Find Your Artist',description:'Appointment advance',prefill:{name:profile.name,email:profile.email,contact:phone},modal:{ondismiss:release},
  //  handler:async payment=>{finishing=true;checkoutPhase='Verifying your payment…';updateBook();try{await api(orderPath+'/verify','POST',payment);}catch(e){keepPaymentReference(result.bookingId,e);}finally{location.href=bookingUrl;}}
  // });
  // gateway.on('payment.failed',()=>{
  //  try{gateway.close?.();}catch{}
  //  void release();
  // });
  // checkoutPhase='';updateBook();gateway.open();
    const gateway=new Razorpay({...result.razorpay,name:'Find Your Artist',description:'Appointment advance',prefill:{name:profile.name,email:profile.email,contact:phone},modal:{ondismiss:release},
   handler:async payment=>{finishing=true;checkoutPhase='Verifying your payment…';updateBook();try{await api(orderPath+'/verify','POST',payment);}catch(e){keepPaymentReference(result.bookingId,e);}finally{location.href=bookingUrl;}}
  });
  checkoutPhase='';updateBook();gateway.open();
 }catch(e){
  if(closeCreatedAttempt)await closeCreatedAttempt();
  checkoutPhase='';checkoutPending=false;
  if(e.status===409)await loadSlots();else updateBook();
  if(problem){
   problem.textContent=e.message+(e.code?' ('+e.code+')':'')+(e.reference?' Reference: '+e.reference+'.':'');
   problem.hidden=false;problem.focus();
  }else throw e;
 }
}
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='geolocate'){
  if(!navigator.geolocation)throw Error('Location is unavailable. Select the service address on the map.');
  navigator.geolocation.getCurrentPosition(p=>setPin(p.coords.latitude,p.coords.longitude),()=>toast('Location permission unavailable. Select the service address on the map.'),{timeout:8000});return;
 }
 if(act==='next-available'&&nextOpenDate){bookingDay=nextOpenDate;$('[name=appointmentDate]').value=bookingDay;await loadSlots();$('#slotChoices button')?.focus();return;}
 if(act==='quantity-up'||act==='quantity-down'){
  const qty=b.closest('.booking-service').querySelector('[name=bookingQuantity]');
  const next=Number(qty.value)+(act==='quantity-up'?1:-1);
  if(!checkoutPending&&!qty.disabled&&next>=1&&next<=Number(qty.max)){qty.value=String(next);updateBook();}return;
 }
 if(act==='slot'){picked=n;updateBook();$('[data-action="slot:'+n+'"]')?.focus();return;}
 if(act==='pay'){await checkout();return;}
}
main.addEventListener('change',e=>{
const name=e.target.name;
if(name==='appointmentDate'){bookingDay=e.target.value;loadSlots();}
if(name==='bookingService')updateBook();
 if(name==='bookingQuantity'){
  const qty=e.target;qty.value=String(Math.min(Number(qty.max),Math.max(1,Math.trunc(Number(qty.value)||1))));updateBook();
 }
});
main.addEventListener('input',e=>{if(e.target===pinInput())persistServicePin();});

function render(){
 main.innerHTML=pageView();
 bindMap();
 if($('#slotChoices'))loadSlots({findNext:true});
}
async function reloadState(msg){
 await refresh();render();if(msg)toast(msg);
}

main.addEventListener('click',e=>{
 perform(e).catch(err=>toast(err.message));
});
$('#header').addEventListener('click',e=>perform(e).catch(err=>toast(err.message)));
function initialLoading(){
 $('#header').className='top';
 $('#header').innerHTML=renderTemplate("book-initialloading", {
  logo_1: logo
 });
 main.className='wrap pad';
 main.setAttribute('aria-busy','true');
 main.innerHTML=renderTemplate("book-initialloading-intro", {
  content_1: renderTemplate("book-initialloading-title-3")
 })+renderTemplate("book-initialloading-2", {
  content_1: brushLoader('Loading booking details…'),
  skeletonCards_page_artists_2: skeletonCards(2)
 });
}
async function boot(){
 try{
  initialLoading();
  await refresh();
  main.removeAttribute('aria-busy');
  if(!me){location.replace('login.html?next='+encodeURIComponent(location.pathname.split('/').at(-1)+location.search));return;}
  if(me?.role!=='customer'){renderShell();main.innerHTML=renderTemplate("book-boot-intro");return;}
  renderShell();render();

 }catch(error){main.removeAttribute('aria-busy');renderShell();main.innerHTML=renderTemplate("book-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
