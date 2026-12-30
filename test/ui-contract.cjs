// Browser fixture for account routing, real Leaflet and booking UI.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../public'),leaflet=path.dirname(require.resolve('leaflet/dist/leaflet.js'));
const maplibre=path.join(path.dirname(require.resolve('maplibre-gl')));
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const now=fmt.format(new Date()),nextDate=fmt.format(new Date(Date.now()+2*86400000));
const tinyPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXukAAAAASUVORK5CYII=','base64');
const testDescription='Trim, file and <b>polish</b>.</textarea>';
const artist={id:'artist-1',name:'Test Artist',category:'Makeup',area:'Pune',services:[['Makeup',1000,3,testDescription],['Hair',600,1]],days:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],slotCount:1,lat:18.52,lng:73.86,radius:10,years:5,rating:5,reviews:1,featured:true,profilePhoto:'https://fya.test/gallery/portrait.png',portfolioPhotos:Array.from({length:6},(_,i)=>'https://fya.test/gallery/'+i+'.png')};
const partnerCode='FYAP-0001',partnerLegacyCode='FYA-P-0123456789ABCDEF01234567';
const customer={id:'user-1',role:'customer',name:'Test Customer',phone:'+919999999990',email:'customer@example.test',address:'1 Test Lane'};
const admin={id:'admin-1',role:'admin',name:'Test Admin',email:'admin@example.test'};
const partner={id:'partner-1',role:'partner',artistId:artist.id,name:'Test Partner',email:'partner@example.test'};
const order={id:'FYA-00001042',userId:customer.id,artist:artist.id,artistPhoto:artist.profilePhoto,artistName:artist.name,name:customer.name,customer,own:true,status:'Confirmed',date:'Fixture date',dateKey:nextDate,time:'10:00 AM–1:00 PM',service:'Hair',total:600,advancePaid:120,balance:false,paymentStatus:'Captured',refundStatus:'review'};
const slots=[{id:'slot-id',start:'10:00',end:'13:00',period:'Morning'}];
(async()=>{
 let me=null,denied=false,errors=[],written=[],tiles=0,mapProvider='osm',checkoutAttempts=0, nearbyCalls=0, contactAttempts=0;
 let pendingCancel=false,cancelRejected=false;
 let holdFirstArtists=true,releaseFirstArtists;
 const firstArtistsGate=new Promise(resolve=>{releaseFirstArtists=resolve});
 const base='https://fya.test';const type={'.html':'text/html','.css':'text/css','.js':'application/javascript','.webp':'image/webp','.png':'image/png'};
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader']});
 try{
  const p=await browser.newPage({viewport:{width:390,height:850},reducedMotion:'reduce'});p.setDefaultTimeout(25000);
  await p.addInitScript(()=>{Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(success,error){
   if(sessionStorage.getItem('fixture-gps-denied')==='yes')error({code:1});
   else success({coords:{latitude:18.52,longitude:73.86}});
  }}});});p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
  await p.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.origin==='https://tiles.openfreemap.org')return r.fulfill({headers:{'access-control-allow-origin':'*'},json:{version:8,sources:{},layers:[{id:'background',type:'background',paint:{'background-color':'#f7e9ee'}}]}});
   if(u.origin==='https://tile.openstreetmap.org'){
    tiles++;return r.fulfill({status:denied?403:200,headers:{'access-control-allow-origin':'*','cache-control':'no-store'},contentType:'image/png',body:tinyPng});
   }
   if(u.origin==='https://checkout.razorpay.com')return r.fulfill({contentType:'application/javascript',body:`window.Razorpay=class{constructor(o){this.o=o}on(){}open(){this.o.handler({razorpay_order_id:'order_test',razorpay_payment_id:'pay_test',razorpay_signature:'fixture'})}};`});
   if(u.origin!==base)return r.abort();
   if(u.pathname.startsWith('/gallery/'))return r.fulfill({contentType:'image/png',body:tinyPng});
   if(u.pathname.startsWith('/api/')){
    const verb=r.request().method();let out={ok:true};
    if(verb!=='GET'){assert.equal(r.request().headers()['x-csrf-token'],'fixture-token');written.push({path:u.pathname,body:r.request().postDataJSON()});}
    if(u.pathname.endsWith('/state')&&u.searchParams.get('page')==='artists'&&holdFirstArtists){holdFirstArtists=false;await firstArtistsGate;}
   if(u.pathname.endsWith('/state'))out={csrf:'fixture-token',me,mapProvider:{provider:mapProvider},artists:[((me?.role==='admin'&&u.searchParams.get('page')?.startsWith('admin-'))||(me?.role==='partner'&&u.searchParams.get('page')?.startsWith('partner-')))?{...artist,partnerCode,...(me?.role==='admin'?{partnerLegacyCode}:{})}:artist],orders:me?[{...order,status:'Confirmed',canComplete:me.role==='partner'}]:[],users:me?.role==='admin'?[customer]:[],categories:['Makeup','Hair','Mehndi','Nails'].map(name=>({name,visible:true})),reviews:[],weeklySlots:{[artist.id]:slots},leaveDates:{},log:[]};
    if(u.pathname.endsWith('/state')&&u.searchParams.get('page')==='admin-orders'&&me?.role==='admin'){
     Object.assign(out.orders[0],pendingCancel?{cancelRequested:true,canRejectCancellation:true,cancelRequestedAt:new Date().toISOString(),confirmedAt:new Date(Date.now()-3600000).toISOString(),cancelReason:'Customer cancelled',cancellationPolicy:{version:'appointment-v2',percent:50,amountPaise:6000}}:{cancelRejected});
    }
    if(u.pathname.endsWith('/state')&&u.searchParams.get('page')==='partner-profile'&&me?.role==='partner')out.reviews=[
     {artistId:artist.id,artist:'Previous artist name',text:'Review belongs to this artist',hidden:false},
     {artistId:'another-id',artist:artist.name,text:'Review belongs to another artist',hidden:false},
     {artistId:artist.id,artist:artist.name,text:'This review is hidden',hidden:true}
    ];
    if(u.pathname.endsWith('/reject-cancellation')){pendingCancel=false;cancelRejected=true;}
    if(u.pathname.endsWith('/state')&&u.searchParams.get('page')==='artists')out.artists=[
     artist,{...artist,id:'artist-2',name:'Second Artist'},
     {...artist,id:'artist-3',name:'Hair Artist',category:'Hair'},
     {...artist,id:'hidden-artist',name:'Hidden Artist',banned:true}
    ];
    if(u.pathname==='/api/contact'&&++contactAttempts===1)return r.fulfill({status:502,json:{error:'We couldn’t confirm your message was sent.'}});
    if(u.pathname.endsWith('/auth/login')){const identity=r.request().postDataJSON().identity;me=[admin,partner,customer].find(x=>x.email===identity)||customer;}
    if(u.pathname.endsWith('/auth/register'))me=customer;
    if(u.pathname.endsWith('/auth/logout'))me=null;
    if(u.pathname.endsWith('/nearby')){
     nearbyCalls++;
     assert.equal(u.searchParams.get('lat'),'18.52');assert.equal(u.searchParams.get('lng'),'73.86');assert.equal(u.searchParams.has('pin'),false);
     out={artists:[artist,{...artist,id:'artist-2',name:'Second Artist'}]};
    }
    if(u.pathname.endsWith('/availability'))out={dates:[{date:nextDate,slots,confirmedSlots:[{id:'taken',start:'15:00',end:'16:00',period:''}]}],minDate:now};
    if(u.pathname.endsWith('/slots'))out=u.searchParams.get('date')===now?{slots:[],reason:'closed',message:'This is not one of the artist’s working days.'}:{slots};
    if(u.pathname==='/api/bookings'){
     if(++checkoutAttempts===1){await new Promise(resolve=>setTimeout(resolve,350));return r.fulfill({status:502,json:{error:'Razorpay rejected the credentials.',code:'RAZORPAY_AUTH',reference:'fixture-reference'}});}
     out={bookingId:order.id,razorpay:{key:'test',order_id:'order_test',amount:12000,currency:'INR'}};
    }
    return r.fulfill({json:out});
   }
   const filename=u.pathname.startsWith('/vendor/leaflet/')?path.join(leaflet,u.pathname.slice('/vendor/leaflet/'.length)):u.pathname.startsWith('/vendor/maplibre/')?path.join(maplibre,u.pathname.slice('/vendor/maplibre/'.length)):path.join(root,u.pathname==='/'?'index.html':u.pathname);
   return fs.existsSync(filename)?r.fulfill({body:fs.readFileSync(filename),contentType:type[path.extname(filename)]}):r.abort();
  });
  const go=async page=>{await p.goto(base+'/'+page);await p.locator('body[data-session-ready=true]').waitFor({state:'attached'});await p.locator('main:not([aria-busy=true]) h1:visible').waitFor().catch(async e=>{console.error(p.url(),await p.locator('body').innerText());throw e;})};
  const signIn=async account=>{
   await p.locator('[name=identity]').fill(account.email);await p.locator('form[data-form=login] [name=password]').fill('correct-password');
   await p.locator('form[data-form=login]').getByRole('button',{name:'Sign in'}).click();
  };
  const logout=async()=>{await p.locator('#header').getByRole('button',{name:'Sign out'}).click();await p.waitForURL('**/index.html');await p.locator('#header .header-signin').waitFor({state:'attached'});};
  await go('login.html');
  const checkEye=async (scope,value)=>{
   const field=scope.locator('[name=password]');
   await field.fill(value);
   assert.equal(await field.getAttribute('type'),'password');
   const eye=scope.getByRole('button',{name:'Show password',exact:true});
   await eye.click();assert.equal(await field.getAttribute('type'),'text');
   assert.equal(await field.inputValue(),value);
   assert.equal(await scope.locator('[data-eye-open]').isVisible(),false);
   assert.equal(await scope.locator('[data-eye-closed]').isVisible(),true);
   await scope.getByRole('button',{name:'Hide password',exact:true}).click();
   assert.equal(await field.getAttribute('type'),'password');assert.equal(await field.inputValue(),value);
  };
  await checkEye(p.locator('form[data-form=login]'),'example');
  assert.equal(await p.locator('form[data-form=register]').count(),0);
  await p.getByRole('link',{name:'Create a customer account'}).click();
  await p.waitForURL('**/register.html');
  const registration=p.locator('form[data-form=register]');
  await registration.locator('[name=name]').fill(customer.name);
  await registration.locator('[name=email]').fill(customer.email);
  await registration.locator('[name=phone]').fill(customer.phone);
  const regPass=registration.locator('[name=password]');
  await checkEye(registration,'1234567');
  assert.equal(await regPass.evaluate(el=>el.validity.tooShort),true);
  await checkEye(registration,'Eight123');
  assert.equal(await regPass.evaluate(el=>el.validity.valid),true);
  await checkEye(registration,'Longer-than-ten');
  assert.equal(await regPass.evaluate(el=>el.validity.valid),true);
  await regPass.fill('Eight123');
  await registration.getByRole('button',{name:'Create account'}).click();
  await p.waitForURL('**/account.html');
  await p.locator('.mobile').getByRole('link',{name:'Profile'}).waitFor();
  assert.equal(await p.locator('#header .header-profile').isVisible(),false);
  assert.equal(await p.locator('.mobile').getByRole('link',{name:'Profile'}).getAttribute('href'),'account.html');
  await logout();
  await go('index.html');
  assert.equal(await p.locator('#header .header-signin').isVisible(),false);
  await p.locator('.mobile').getByRole('link',{name:'Sign in'}).waitFor();
  assert.equal(await p.getByRole('link',{name:'Browse Makeup artists'}).locator('img').getAttribute('loading'),'lazy');
  await p.locator('#featured-artists-title').waitFor();
  const equalTiles=async()=>{
   const heights=await p.locator('.category-grid .category-original').evaluateAll(tiles=>tiles.map(el=>el.getBoundingClientRect().height));
   assert.equal(heights.length,4);assert.ok(Math.max(...heights)-Math.min(...heights)<1,heights);
  };
  await equalTiles();
  const social=p.locator('#footer .contact-channels');
  assert.equal(await social.locator('.channel-label:visible').count(),0);
  assert.equal(await social.getByRole('link',{name:/Call/}).getAttribute('href'),'tel:+919766887759');
  assert.equal(await social.getByRole('link',{name:/Instagram/}).getAttribute('href'),'https://www.instagram.com/findyourartist.in/');
  await p.setViewportSize({width:1280,height:850});
  await equalTiles();
  assert.equal(await social.locator('.channel-label:visible').count(),3);
  await p.locator('#header').getByRole('link',{name:'Contact',exact:true}).click();
  await p.locator('form[data-form=contact]').waitFor();
  const contact=p.locator('form[data-form=contact]');
  assert.equal(await contact.getByLabel('Your name').count(),1);
  await contact.getByLabel('Your name').fill('Fixture Visitor');
  await contact.getByLabel('Email address').fill('visitor@example.test');
  await contact.getByLabel('Message',{exact:true}).fill('Fixture message about booking');
  await contact.getByRole('button',{name:'Send message'}).click();
  await contact.getByRole('status').getByText(/couldn’t confirm/).waitFor();
  assert.equal(await contact.getByLabel('Message',{exact:true}).inputValue(),'Fixture message about booking');
  await contact.getByRole('button',{name:'Send message'}).click();
  await contact.getByRole('status').getByText('Thanks. Your message was sent.').waitFor();
  assert.equal(await contact.getByLabel('Message',{exact:true}).inputValue(),'');
  assert.deepEqual(written.filter(w=>w.path==='/api/contact').at(-1).body,{name:'Fixture Visitor',email:'visitor@example.test',message:'Fixture message about booking',website:''});
  await go('about.html');assert.equal(await p.locator('[data-form=contact]').count(),0);
  await p.goto(base+'/about.html#contact');await p.waitForURL('**/contact.html');
  await p.setViewportSize({width:390,height:850});

  await p.getByRole('link',{name:'Terms and conditions'}).click();
  await p.waitForURL('**/policy.html#terms');await p.locator('#terms').waitFor();
  assert.match(await p.locator('#cancellations').textContent(),/48 hours or less before your appointment.*No refund.*More than 48 hours, up to 7 days.*50% refund.*More than 7 days.*100% refund/s);
  await p.goto(base+'/artists.html',{waitUntil:'domcontentloaded'});
  await p.getByRole('status').getByText('Loading artists…').waitFor();
  assert.equal(await p.locator('#artistLoading').isVisible(),true);releaseFirstArtists();
  await p.locator('main:not([aria-busy=true]) #artistList').waitFor();
  assert.equal(await p.locator('#serviceMap, script[src*="leaflet"]').count(),0);
  await p.getByText('Test Artist',{exact:true}).waitFor();
  assert.equal(nearbyCalls,0);assert.equal(tiles,0);assert.equal(await p.locator('#browseAll').isVisible(),false);
  // The same cached fixture is returned every time. Refresh changes the first
  // displayed artist without dropping/duplicating artists, while filtering
  // and clearing a search preserve this refresh's relative ordering.
  const directoryNames=()=>p.locator('#artistList article strong').allTextContents();
  const expectedDirectory=['Hair Artist','Second Artist','Test Artist'];
  let last=await directoryNames();
  assert.deepEqual([...last].sort(),expectedDirectory);
  for(let i=0;i<4;i++){
   await p.reload({waitUntil:'domcontentloaded'});
   await p.locator('main:not([aria-busy=true]) #artistList article').first().waitFor();
   const next=await directoryNames();
   assert.deepEqual([...next].sort(),expectedDirectory);
   assert.notEqual(next[0],last[0],'the first artist must rotate on refresh');
   last=next;
  }
  await p.locator('#searchArtists').fill('Second Artist');
  assert.deepEqual(await directoryNames(),['Second Artist']);
  await p.locator('#searchArtists').fill('');
  assert.deepEqual(await directoryNames(),last);
  await p.locator('[data-category="Makeup"]').click();
  assert.deepEqual(await directoryNames(),last.filter(name=>name!=='Hair Artist'));
  await p.locator('[data-category="All"]').click();
  assert.deepEqual(await directoryNames(),last);
  await go('artists.html?category=Makeup');
  const categoryBefore=await directoryNames();
  assert.deepEqual([...categoryBefore].sort(),['Second Artist','Test Artist']);
  await p.reload({waitUntil:'domcontentloaded'});
  await p.locator('main:not([aria-busy=true]) #artistList article').first().waitFor();
  assert.deepEqual(await directoryNames(),[...categoryBefore].reverse());
  await p.locator('[data-category="All"]').click();
  await p.evaluate(()=>sessionStorage.setItem('fixture-gps-denied','yes'));
  await p.getByRole('button',{name:'Find artists near you'}).click();
  await p.locator('#nearbyStatus').getByText(/Location access was denied/).waitFor();
  assert.equal(nearbyCalls,0);
  await p.evaluate(()=>sessionStorage.removeItem('fixture-gps-denied'));
  await p.getByRole('button',{name:'Find artists near you'}).click();
  await p.locator('#nearbyStatus').getByText(/closest first/).waitFor();
  assert.deepEqual(await p.locator('#artistList article strong').allTextContents(),['Test Artist','Second Artist']);
  await p.locator('#browseAll').click();
  const allAfterNearby=await directoryNames();
  assert.deepEqual([...allAfterNearby].sort(),expectedDirectory);
  await p.getByRole('button',{name:'Find artists near you'}).click();
  await p.locator('#nearbyStatus').getByText(/closest first/).waitFor();
  assert.deepEqual(await directoryNames(),['Test Artist','Second Artist']);

  assert.equal(tiles,0);
  await p.getByRole('link',{name:'View profile'}).first().click();
  const gallery=p.locator('.artist-portfolio');
  await gallery.waitFor();
  assert.equal(await gallery.locator('img:visible').count(),6);
  assert.equal(await gallery.locator('img').nth(0).evaluate(el=>el.offsetTop),await gallery.locator('img').nth(2).evaluate(el=>el.offsetTop));
  assert.ok(await gallery.locator('img').nth(3).evaluate(el=>el.getBoundingClientRect().top)>await gallery.locator('img').nth(0).evaluate(el=>el.getBoundingClientRect().top));
  // Three-column gallery shows six photos; lightbox navigates entire portfolio.
  assert.equal(await p.locator('.photo-gallery-nav:visible').count(),0);
  await gallery.locator('[data-preview-photo]').nth(3).click();
  const arrows=p.locator('dialog.photo-preview');
  assert.equal(await arrows.locator('.photo-gallery-count').textContent(),'4 / 6');
  await arrows.getByRole('button',{name:'Next photo'}).click();
  assert.equal(await arrows.locator('.photo-gallery-count').textContent(),'5 / 6');
  assert.match(await arrows.locator('img').getAttribute('src'),/4.png$/);
  await arrows.getByRole('button',{name:'Next photo'}).click();
  await arrows.getByRole('button',{name:'Next photo'}).click();
  assert.equal(await arrows.locator('.photo-gallery-count').textContent(),'1 / 6');
  await p.keyboard.press('ArrowLeft');
  assert.equal(await arrows.locator('.photo-gallery-count').textContent(),'6 / 6');
  await arrows.getByRole('button',{name:'Previous photo'}).click();
  assert.equal(await arrows.locator('.photo-gallery-count').textContent(),'5 / 6');
  await p.keyboard.press('Escape');await arrows.waitFor({state:'detached'});
  assert.equal(await gallery.locator('img:visible').count(),6);
  const viewPortfolio=gallery.getByRole('button',{name:'View all photos'});
  await viewPortfolio.click();
  assert.equal(await arrows.locator('.photo-gallery-count').textContent(),'1 / 6');
  await p.keyboard.press('Escape');await arrows.waitFor({state:'detached'});
  assert.equal(await viewPortfolio.evaluate(el=>el===document.activeElement),true);
  const zoom=gallery.getByRole('button',{name:/Enlarge .* portfolio photo 1/});
  const dialog=p.locator('dialog.photo-preview');
  await zoom.click();
  await dialog.waitFor();
  await dialog.getByRole('img').waitFor();
  assert.equal(await dialog.getByRole('img').evaluate(img=>getComputedStyle(img).objectFit),'contain');
  await p.mouse.click(2,2);
  await dialog.waitFor({state:'detached'});
  assert.equal(await zoom.evaluate(e=>e===document.activeElement),true);
  await p.setViewportSize({width:1280,height:850});
  await zoom.focus();await p.keyboard.press('Enter');
  await dialog.getByRole('button',{name:'Next photo'}).click();
  assert.equal(await dialog.locator('.photo-gallery-count').textContent(),'2 / 6');
  await p.keyboard.press('ArrowLeft');
  assert.equal(await dialog.locator('.photo-gallery-count').textContent(),'1 / 6');
  await dialog.getByRole('button',{name:'Close photo'}).click();
  await dialog.waitFor({state:'detached'});
  const portrait=p.locator('.profile-portrait');
  assert.equal(await portrait.locator('[data-preview-photo]').count(),0);
  assert.equal(await portrait.evaluate(el=>getComputedStyle(el).borderRadius),'22px');
  assert.ok(await portrait.evaluate(el=>el.getBoundingClientRect().width>=120));
  await portrait.click();assert.equal(await dialog.count(),0);
  assert.equal(await p.getByText(partnerCode,{exact:true}).count(),0);
  await p.setViewportSize({width:390,height:850});
  assert.equal(await portrait.evaluate(el=>getComputedStyle(el).borderRadius),'17px');
  assert.ok(await portrait.evaluate(el=>el.getBoundingClientRect().width>=83&&el.getBoundingClientRect().width<=122));
  assert.ok(await portrait.evaluate(el=>el.getBoundingClientRect().right<document.querySelector('.artist-profile-heading h1').getBoundingClientRect().left));
  await p.getByRole('link',{name:'Book now'}).click();await p.waitForURL('**/login.html?next=*');
  denied=true;
  await signIn(customer);
  await p.waitForURL('**/book.html?*');
  await p.locator('#pinLabel').getByText(/Map imagery is unavailable/).waitFor();
  assert.equal(await p.locator('#serviceFallback,[name=serviceLat],[name=serviceLng],[data-action=service-coordinate]').count(),0);
  assert.equal(await p.getByText(/Enter coordinates|Service latitude|Service longitude/).count(),0);
  await p.getByRole('button',{name:'Use my location'}).click();
  await p.locator('#pinLabel').getByText('Service location selected.').waitFor();
  const assertStaticBookingPortrait=async()=>{
   const photo=p.locator('.booking-portrait img');
   for(const viewport of [{width:390,height:850},{width:1280,height:850}]){
    await p.setViewportSize(viewport);
    await photo.waitFor();
    assert.equal(await p.locator('.booking-portrait button,.booking-portrait [data-preview-photo]').count(),0);
    await photo.click();
    assert.equal(await dialog.count(),0);
   }
   await p.setViewportSize({width:390,height:850});
  };
  await assertStaticBookingPortrait();

  assert.ok(tiles>0);
  denied=false;
  await p.locator('#slotChoices button').first().waitFor();
  assert.equal(await p.getByRole('button',{name:/Booked/}).isDisabled(),true);
  assert.equal(await p.evaluate(()=>JSON.parse(sessionStorage.getItem('fya-service-pin')).lat),18.52,'Selected service location carries through sign-in to checkout');
  await p.locator('#pin').fill('411001');
  assert.equal(await p.locator('[name=appointmentDate]').inputValue(),nextDate,'first open date replaces unavailable today');
  await p.locator('[name=appointmentDate]').fill(now);
  await p.locator('#slotChoices').getByText('This is not one of the artist’s working days.').waitFor();
  await p.locator('[data-action=next-available]').click();await p.locator('#slotChoices [data-action^="slot:"]').first().click();
  await p.getByRole('checkbox',{name:/Hair/}).check();
  assert.equal(await p.locator('[name=bookingService]:checked').count(),2);
  await p.getByRole('button',{name:'Increase Makeup quantity'}).click();
  assert.equal(await p.getByRole('spinbutton',{name:'Makeup quantity'}).inputValue(),'2');
  assert.equal(await p.getByRole('button',{name:'Increase Hair quantity'}).isDisabled(),true);
  await p.locator('#paymentSummary').getByText('₹2,600',{exact:true}).waitFor();
  await p.locator('#paymentSummary').getByText('₹520',{exact:true}).waitFor();
  await p.getByRole('button',{name:'Pay advance'}).click();
  await p.getByRole('status').getByText('Opening secure checkout…').waitFor();
  await p.locator('#checkoutError').getByText(/RAZORPAY_AUTH.*fixture-reference/).waitFor();
  await p.getByRole('button',{name:'Pay advance'}).click();await p.waitForURL('**/booking.html?*');await p.getByRole('link',{name:'Download receipt'}).waitFor();
  await assertStaticBookingPortrait();
  const payload=written.find(w=>w.path==='/api/bookings').body;
  assert.deepEqual(payload.services,[{name:'Makeup',quantity:2},{name:'Hair',quantity:1}]);assert.equal(payload.service,undefined);assert.equal(payload.pin,'411001');assert.equal(payload.lat,18.52);assert.equal(payload.lng,73.86);
  assert.ok(written.some(w=>w.path.endsWith('/verify')));
  await logout();await go('login.html');await signIn(admin);
  await p.waitForURL('**/admin-profile.html');
  await p.locator('.mobile').getByRole('link',{name:'Profile'}).waitFor();
  assert.equal(await p.locator('.mobile').getByRole('link',{name:'Profile'}).getAttribute('href'),'admin-profile.html');
  await p.getByRole('link',{name:'Open dashboard'}).click();await p.locator('.metric-card').first().getByText('Monthly').click();
  await p.locator('input[type=month]:visible').waitFor();
  await go('admin-partner-form.html?id='+artist.id);
  const descriptions=p.locator('[name=serviceDescription]');
  assert.equal(await descriptions.first().inputValue(),testDescription,'Markup-like descriptions remain plain textarea text');
  assert.equal(await descriptions.nth(1).inputValue(),'','Legacy services begin with a blank description');
  assert.equal(await descriptions.first().getAttribute('maxlength'),'240');
  await descriptions.first().fill(' Updated service details. ');
  await descriptions.nth(1).fill('Optional trim included.');
  assert.equal(await p.locator('[name=slotStartMeridiem]').inputValue(),'AM');
  assert.equal(await p.locator('[name=slotEndMeridiem]').inputValue(),'PM');
  await p.locator('#partnerCenter:not([hidden])').waitFor();
  await p.locator('#partnerCenter').click();
  assert.equal(await p.locator('[name=lat],[name=lng]').count(),0);assert.equal(await p.getByText(/Base latitude|Base longitude|enter coordinates/i).count(),0);await p.locator('#partnerPinLabel').getByText('Partner base location selected.').waitFor();
  await p.locator('form[data-form=partner] [name=email]').fill('artist@example.test');
  await p.locator('form[data-form=partner] [name=phone]').fill('+919999999991');
  await p.locator('[name=slotStartHour]').selectOption('12');
  await p.locator('[name=slotStartMeridiem]').selectOption('PM');
  await p.locator('[name=slotEndHour]').selectOption('1');
  await p.locator('[name=slotEndMinute]').selectOption('05');
  await p.getByRole('button',{name:'Save partner'}).click();
  await p.waitForURL('**/admin-partners.html');
  await p.locator('#partnerSearch').fill(partnerCode.toLowerCase());
  await p.locator('#partnerDirectory').getByText('Test Artist',{exact:true}).waitFor();
  await p.locator('#partnerDirectory').getByText(partnerCode,{exact:true}).waitFor();
  await p.locator('#partnerSearch').fill(partnerLegacyCode.toLowerCase());
  await p.locator('#partnerDirectory').getByText(partnerCode,{exact:true}).waitFor();
  assert.equal(await p.getByText(partnerLegacyCode,{exact:true}).count(),0);
  await p.locator('#partnerSearch').fill('no-such-partner');
  await p.locator('#partnerDirectory').getByText('No records to show.').waitFor();
  await p.locator('#partnerSearch').fill('');
  await p.locator('#partnerDirectory').getByRole('link',{name:'Edit'}).click();
  await p.locator('.partner-code').getByText(partnerCode,{exact:true}).waitFor();
  const savedPartner=written.find(x=>x.path==='/api/admin/partners/'+artist.id).body;assert.ok(Math.abs(savedPartner.lat-artist.lat)<.01);assert.ok(Math.abs(savedPartner.lng-artist.lng)<.01);const savedSlot=savedPartner.slots[0];
  assert.deepEqual([savedSlot.start,savedSlot.end],['12:00','13:05']);
  assert.deepEqual(savedPartner.services,[['Makeup',1000,3,'Updated service details.'],['Hair',600,1,'Optional trim included.']]);

  pendingCancel=true;await go('admin-orders.html?id='+order.id);
  const rejection=p.locator('[data-form="reject-cancellation"]');
  const policyRefund=p.getByRole('spinbutton',{name:'Refund amount (₹)'});await policyRefund.waitFor();assert.equal(await policyRefund.inputValue(),'60');assert.equal(await policyRefund.getAttribute('readonly'),'');
  await rejection.getByLabel('Reason for rejection').fill('Keep this appointment');
  p.once('dialog',d=>d.dismiss());await rejection.getByRole('button',{name:'Reject cancellation'}).click();
  assert.equal(written.filter(w=>w.path.endsWith('/reject-cancellation')).length,0);
  p.once('dialog',d=>d.accept());await rejection.getByRole('button',{name:'Reject cancellation'}).click();
  await p.getByText('Cancellation rejected. Booking remains confirmed.',{exact:true}).waitFor();
  assert.deepEqual(written.find(w=>w.path.endsWith('/reject-cancellation')).body,{reason:'Keep this appointment'});
  assert.equal(await p.getByRole('button',{name:'Issue refund'}).count(),0);
  assert.equal(await p.locator('[data-form="reject-cancellation"]').count(),0);
  // Choosing the current Confirmed status is also a deliberate reject action.
  pendingCancel=true;cancelRejected=false;await go('admin-orders.html?id='+order.id);
  const sameStatusForm=p.locator('[data-form="order-status"]');
  await sameStatusForm.getByLabel('Reason for status change').fill('Reject second request');
  p.once('dialog',d=>d.accept());await sameStatusForm.getByRole('button',{name:'Update status'}).click();
  await p.getByText('Cancellation rejected. Booking remains confirmed.',{exact:true}).waitFor();
  assert.deepEqual(written.filter(w=>w.path.endsWith('/reject-cancellation')).at(-1).body,{reason:'Reject second request'});
  pendingCancel=false;cancelRejected=false;
  await go('admin-orders.html?id='+order.id);
  assert.deepEqual(await p.locator('[name=orderStatus] option').allTextContents(),['All','Confirmed','Completed','Cancelled']);
  await p.locator('#orderPanel .tag').filter({hasText:'Confirmed'}).waitFor();
  const override=p.locator('[data-form="order-status"]');
  await override.getByLabel('Order status').selectOption('Completed');
  await override.getByLabel('Reason for status change').fill('Fixture manual override');
  p.once('dialog',d=>d.dismiss());
  await override.getByRole('button',{name:'Update status'}).click();
  assert.equal(written.filter(w=>w.path.endsWith('/status')).length,0);
  p.once('dialog',d=>d.accept());const overrideReq=p.waitForRequest(r=>r.url().endsWith('/status'));
  await override.getByRole('button',{name:'Update status'}).click();await overrideReq;
  await p.getByText('Order status updated to Completed.',{exact:true}).waitFor();
  assert.deepEqual(written.find(w=>w.path.endsWith('/status')).body,{status:'Completed',reason:'Fixture manual override'});
  await p.getByRole('spinbutton',{name:'Refund amount (₹)'}).fill('60');
  await p.getByRole('textbox',{name:'Refund reason'}).fill('Cancelled service');p.once('dialog',d=>d.accept());
  const refundReq=p.waitForRequest(r=>r.url().endsWith('/refund'));
  await p.getByRole('button',{name:'Issue refund'}).click();
  await refundReq;
  assert.deepEqual(written.find(w=>w.path.endsWith('/refund')).body,{reason:'Cancelled service',amountPaise:6000});
  await logout();await go('login.html');await signIn(partner);
  await p.waitForURL('**/partner-profile.html');await p.locator('.partner-code').getByText(partnerCode,{exact:true}).waitFor();
  await p.getByText('Review belongs to this artist',{exact:true}).waitFor();
  assert.equal(await p.getByText('Review belongs to another artist',{exact:true}).count(),0);
  assert.equal(await p.getByText('This review is hidden',{exact:true}).count(),0);
  await p.getByRole('button',{name:'Save days off'}).click();
  await go('partner-orders.html');
  assert.equal(await p.getByRole('button',{name:'Cancel order',exact:true}).count(),0);
  await p.getByRole('button',{name:'Complete order'}).click();
  await p.getByRole('dialog',{name:'Complete this order?'}).getByRole('button',{name:'Keep confirmed'}).click();
  assert.equal(written.filter(w=>w.path.endsWith('/status')).length,1);
  await go('partner-order.html?id='+order.id);
  await p.getByRole('button',{name:'Complete order'}).click();
  await p.getByRole('dialog',{name:'Complete this order?'}).getByRole('button',{name:'Keep confirmed'}).click();
  assert.equal(written.filter(w=>w.path.endsWith('/status')).length,1);
  await p.getByRole('button',{name:'Complete order'}).click();
  await p.getByRole('checkbox',{name:/remaining balance/}).check();
  const statusReq=p.waitForRequest(r=>r.url().endsWith('/status'));
  await p.getByRole('button',{name:'Confirm completion'}).click();
  await statusReq;
  assert.deepEqual(written.filter(w=>w.path.endsWith('/status')).at(-1).body,{status:'Completed',balanceReceived:true});
  await p.setViewportSize({width:320,height:720});await go('index.html');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'320px profile links overflow');
  await logout();await go('login.html');await signIn(admin);await p.waitForURL('**/admin-profile.html');
  mapProvider='openfreemap';await go('admin-partner-form.html');
  await p.locator('#partnerMap .maplibregl-canvas').waitFor();
  await p.locator('#partnerCenter:not([hidden])').waitFor();
  assert.equal(await p.locator('[name=lat],[name=lng]').count(),0);
  assert.match(await p.locator('#partnerPinLabel').textContent(),/Select the partner/);
  const newPartnerForm=p.locator('form[data-form=partner]');
  await checkEye(newPartnerForm,'Eight123');
  assert.equal(await newPartnerForm.locator('[name=password]').getAttribute('minlength'),'8');
  for(const [name,value] of Object.entries({name:'New artist',email:'new-artist@example.test',phone:'+919999999992',password:'Eight123',area:'Pune',svc:'Nail paint',price:'1000'}))await newPartnerForm.locator('[name='+name+']').fill(value);
  await newPartnerForm.locator('[name=serviceDescription]').fill('Classic nail colour included.');
  for(const [name,value] of Object.entries({slotStartHour:'10',slotStartMinute:'00',slotStartMeridiem:'AM',slotEndHour:'11',slotEndMinute:'00',slotEndMeridiem:'AM'}))await newPartnerForm.locator('[name='+name+']').selectOption(value);
  await p.getByRole('button',{name:'Save partner'}).click();
  await p.locator('#partnerPinLabel').getByText(/before saving/).waitFor();
  assert.equal(written.filter(w=>w.path==='/api/admin/partners').length,0,'No map pin must prevent partner creation');
  await p.locator('#partnerMap .maplibregl-canvas').click({position:{x:100,y:100}});
  await p.locator('#partnerPinLabel').getByText('Partner base location selected.').waitFor();
  await newPartnerForm.locator('[name=idProofType]').selectOption('Driving licence');
  await newPartnerForm.locator('[name=idProofFile]').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:tinyPng});
  await p.getByText('Document selected. Save the partner to upload it securely.').waitFor();
  await p.getByRole('button',{name:'Save partner'}).click();
  await p.waitForURL('**/admin-partners.html');
  const created=written.find(w=>w.path==='/api/admin/partners').body;
  assert.deepEqual(created.idProof,{type:'Driving licence',data:'data:image/png;base64,'+tinyPng.toString('base64')});
  assert.deepEqual(created.services,[['Nail paint',1000,1,'Classic nail colour included.']]);
  assert.ok(created.lat>18&&created.lat<19&&created.lng>73&&created.lng<74,'Map-selected Pune location is submitted automatically');

  // Wait until the redirect from partner creation has finished the admin state
  // request before swapping the fixture's signed-in identity.
  await p.locator('#partnerDirectory').getByText('Test Artist',{exact:true}).waitFor();

  await go('admin-users.html');
  await p.getByRole('button',{name:'Set password',exact:true}).first().click();
  const resetDialog=p.locator('dialog');
  await checkEye(resetDialog,'Eight123');
  assert.equal(await resetDialog.locator('[name=password]').getAttribute('minlength'),'8');
  await resetDialog.getByRole('button',{name:'Set password',exact:true}).click();
  await resetDialog.waitFor({state:'detached'});
  assert.equal(written.filter(w=>w.path.endsWith('/password')).at(-1).body.password,'Eight123');
  await go('admin-partner-form.html?id='+artist.id);
  assert.equal(await p.locator('[name=password]').evaluate(el=>!el.required&&el.validity.valid),true);
  assert.equal(await p.locator('#partner-password-edit-hint').isVisible(),true);

  // Load every entry point, including pages not needed by the interaction tests.
  for(const [account,pages] of [
   [null,['index','artists','artist?id='+artist.id,'about','policy','contact','404','login','register']],
   [customer,['account','book?id='+artist.id,'bookings','booking?id='+order.id]],
   [partner,['partner-orders','partner-order?id='+order.id,'partner-schedule','partner-profile']],
   [admin,['admin-dashboard','admin-partners','admin-partner-form?id='+artist.id,'admin-categories','admin-slots?id='+artist.id,'admin-orders','admin-users','admin-reviews','admin-profile']]
  ]){
   me=account;
   for(const entry of pages){
    const [name,query='']=entry.split('?');
    console.log("Checking page:", name);
    const stateRequest=p.waitForRequest(r=>new URL(r.url()).pathname==='/api/state'&&new URL(r.url()).searchParams.get('page')===name);
    await go(name+'.html'+(query?'?'+query:''));
    await stateRequest;
    const heading=await p.locator('main h1:visible').first().textContent();
    assert.doesNotMatch(heading,/Temporarily unavailable|Access denied/i,name);
    const headerLogo=p.locator('#header .brand img'),footerLogo=p.locator('#footer .footer-logo img');
    assert.equal(await headerLogo.getAttribute('src'),'assets/brand-mark.webp');
    assert.equal(await footerLogo.getAttribute('src'),'assets/brand-art.webp');
    await headerLogo.evaluate(img=>img.decode());
    assert.ok(await headerLogo.evaluate(img=>img.naturalWidth>0&&img.getBoundingClientRect().width>0));

   }
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: server-backed Contact form states and legacy link, responsive footer, zoomable portfolio gallery and static booking portraits, equal-sized category artwork, featured homepage, refund terms, mobile gallery and role-aware navigation, AM/PM slot round trip, skeleton and brush loading, map-free artist discovery, location permission fallback, checkout pin persistence, 403 map failure and geolocation recovery, map-only selection, first open date, multi-service quantity totals, separate registration, three role profiles, footer links, admin map and statuses, payment and refund controls, and recoverable 502 with a visible reference.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
