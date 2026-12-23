'use strict';
/* book.html: page-specific rendering, actions and state. */
function pinPanel(){return renderTemplate("book-pinpanel", {
  content_1: pinState?'Service location selected.':'Click the map to select the service address.',
  pinState_lat_2: esc(pinState?.lat??''),
  pinState_lng_3: esc(pinState?.lng??'')
 });}
let bookingDay=puneDate(),picked=-1,availableSlots=[],confirmedSlots=[],slotsRevision=0,checkoutPending=false;
let slotMessage='',nextOpenDate='';
const chosenService=()=>currentArtist().services.find(item=>item[0]===$('input[name=bookingService]:checked',main)?.value);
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
  content_1: artistPortrait(a,'booking-portrait',false,true),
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
  item_4: money(item[1])
 })).join(''),
  content_10: field('Appointment date','appointmentDate','date',bookingDay,`min="${puneDate()}" max="${max.toISOString().slice(0,10)}"`),
  supportBlock_11: supportBlock()
 });
};
function updateBook(){
 const summary=$('#paymentSummary'), slots=$('#slotChoices'); if(!summary||!slots)return;
 const service=chosenService(), t=availableSlots[picked];
 const total=Number(service?.[1]||0)+Number(t?.surcharge||0);
 const advance=Math.round(total*20)/100;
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
  content_1: service?esc(service[0]):'Choose one service.',
  content_2: t?slotText(t):'Choose an available time to continue.',
  total_3: money(total),
  advance_4: money(advance),
  total_advance_5: money(total-advance),
  t_service_checkoutPending_disabled_6: t&&service&&!checkoutPending?'':'disabled',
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
 const slot=availableSlots[picked], service=chosenService();
 const address=$('#street').value.trim(), pin=$('#pin').value.trim(), phone=$('#bookingPhone').value.trim();
 if(!slot||!service||!pinState||!address||!/^\d{6}$/.test(pin)||!phone)throw Error('Enter a service address, six-digit PIN code and contact phone, then choose one service and a slot.');
 
 if(checkoutPending)return; checkoutPending=true; checkoutPhase='Opening secure checkout…'; updateBook();
 const problem=$('#checkoutError');if(problem){problem.hidden=true;problem.textContent='';}
 let closeCreatedAttempt=null;
 try{
  await loadCheckout();
  const result=await api('/bookings','POST',{artistId:currentArtist().id,date:bookingDay,slotId:slot.id,service:service[0],address,pin,lat:pinState.lat,lng:pinState.lng,phone});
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
 if(act==='service-coordinate'){const p=pointOf($('[name=serviceLat]').value,$('[name=serviceLng]').value);if(!p)throw Error('Enter valid latitude and longitude.');setPin(p.lat,p.lng);return;}
 if(act==='geolocate'){
  if(!navigator.geolocation)throw Error('Location is unavailable. Select the address on the map or enter coordinates.');
  navigator.geolocation.getCurrentPosition(p=>setPin(p.coords.latitude,p.coords.longitude),()=>toast('Location permission unavailable. Select the address on the map or enter coordinates.'),{timeout:8000});return;
 }
 if(act==='next-available'&&nextOpenDate){bookingDay=nextOpenDate;$('[name=appointmentDate]').value=bookingDay;await loadSlots();$('#slotChoices button')?.focus();return;}
 if(act==='slot'){picked=n;updateBook();$('[data-action="slot:'+n+'"]')?.focus();return;}
 if(act==='pay'){await checkout();return;}
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
}
main.addEventListener('change',e=>{
const name=e.target.name;
if(page==='book'&&name==='appointmentDate'){bookingDay=e.target.value;loadSlots();}
if(page==='book'&&name==='bookingService')updateBook();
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
function initialLoading(){
 if(!['index','artists','artist','book'].includes(page))return;
 $('#header').className='top';
 $('#header').innerHTML=renderTemplate("book-initialloading", {
  logo_1: logo
 });
 main.className='wrap '+(page==='index'?'':'pad');
 main.setAttribute('aria-busy','true');
 main.innerHTML=renderTemplate("book-initialloading-intro", {
  content_1: page==='artists'?renderTemplate("book-initialloading-title"):page==='artist'?renderTemplate("book-initialloading-title-2"):renderTemplate("book-initialloading-title-3")
 })+renderTemplate("book-initialloading-2", {
  content_1: brushLoader('Loading '+(page==='artists'?'artists':page==='artist'?'artist profile':'booking details')+'…'),
  skeletonCards_page_artists_2: skeletonCards(page==='artists'?4:2)
 });
}
async function boot(){

 try{
  initialLoading();
  await refresh();
  main.removeAttribute('aria-busy');
  if(me&&['login','register'].includes(page)){location.replace(postAuthRoute());return;}
  const restricted=isInternal||['account','book','booking','bookings'].includes(page);
  if(restricted&&!me){location.replace('login.html?next='+encodeURIComponent(location.pathname.split('/').at(-1)+location.search));return;}
  if((isInternal&&me?.role!==role)||(!isInternal&&restricted&&me?.role!=='customer')){renderShell();main.innerHTML=renderTemplate("book-boot-intro");return;}
  renderShell();render();
  if(['index','policy','about'].includes(page)&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();

 }catch(error){main.removeAttribute('aria-busy');renderShell();if(page==='contact'){main.innerHTML=renderTemplate("book-boot-intro-2")+contactChannels();return;}main.innerHTML=renderTemplate("book-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
