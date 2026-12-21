// Browser fixture for account routing, real Leaflet and booking UI.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../public'),leaflet=path.dirname(require.resolve('leaflet/dist/leaflet.js'));
const maplibre=path.join(path.dirname(require.resolve('maplibre-gl')));
const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const now=fmt.format(new Date()),nextDate=fmt.format(new Date(Date.now()+2*86400000));
const tinyPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXukAAAAASUVORK5CYII=','base64');
const artist={id:'artist-1',name:'Test Artist',category:'Makeup',area:'Pune',services:[['Makeup',1000],['Hair',600]],days:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],slotCount:1,lat:18.52,lng:73.86,radius:10,years:5,rating:5,reviews:1,featured:true,profilePhoto:'https://fya.test/gallery/portrait.png',portfolioPhotos:Array.from({length:6},(_,i)=>'https://fya.test/gallery/'+i+'.png')};
const customer={id:'user-1',role:'customer',name:'Test Customer',phone:'+919999999990',email:'customer@example.test',address:'1 Test Lane'};
const admin={id:'admin-1',role:'admin',name:'Test Admin',email:'admin@example.test'};
const partner={id:'partner-1',role:'partner',artistId:artist.id,name:'Test Partner',email:'partner@example.test'};
const order={id:'FYA-00001042',userId:customer.id,artist:artist.id,artistPhoto:artist.profilePhoto,artistName:artist.name,name:customer.name,customer,own:true,status:'Confirmed',date:'Fixture date',dateKey:nextDate,time:'10:00 AM–1:00 PM',service:'Hair',total:600,advancePaid:120,balance:false,paymentStatus:'Captured',refundStatus:'review'};
const slots=[{id:'slot-id',start:'10:00',end:'13:00',period:'Morning'}];
(async()=>{
 let me=null,denied=false,errors=[],written=[],tiles=0,mapProvider='osm',checkoutAttempts=0, nearbyCalls=0, contactAttempts=0;
 const base='https://fya.test';const type={'.html':'text/html','.css':'text/css','.js':'application/javascript','.webp':'image/webp','.png':'image/png'};
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader']});
 try{
  const p=await browser.newPage({viewport:{width:390,height:850},reducedMotion:'reduce'});p.setDefaultTimeout(9500);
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
    if(u.pathname.endsWith('/state')&&u.searchParams.get('page')==='artists')await new Promise(resolve=>setTimeout(resolve,300));
   if(u.pathname.endsWith('/state'))out={csrf:'fixture-token',me,mapProvider:{provider:mapProvider},artists:[artist],orders:me?[{...order,status:'Confirmed',canComplete:me.role==='partner'}]:[],users:me?.role==='admin'?[customer]:[],categories:['Makeup','Hair','Mehndi','Nails'].map(name=>({name,visible:true})),reviews:[],weeklySlots:{[artist.id]:slots},leaveDates:{},log:[]};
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
  const go=async page=>{await p.goto(base+'/'+page);await p.locator('main:not([aria-busy=true]) h1').waitFor().catch(async e=>{console.error(p.url(),await p.locator('body').innerText());throw e;})};
  const signIn=async account=>{
   await p.locator('[name=identity]').fill(account.email);await p.locator('form[data-form=login] [name=password]').fill('correct-password');
   await p.locator('form[data-form=login]').getByRole('button',{name:'Sign in'}).click();
  };
  const logout=async()=>{await p.locator('#header').getByRole('button',{name:'Sign out'}).click();await p.waitForURL('**/index.html');await p.locator('#header .header-signin').waitFor({state:'attached'});};
  await go('login.html');
  assert.equal(await p.locator('form[data-form=register]').count(),0);
  await p.getByRole('link',{name:'Create a customer account'}).click();
  await p.waitForURL('**/register.html');
  const registration=p.locator('form[data-form=register]');
  await registration.locator('[name=name]').fill(customer.name);
  await registration.locator('[name=email]').fill(customer.email);
  await registration.locator('[name=phone]').fill(customer.phone);
  await registration.locator('[name=password]').fill('correct-password');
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
  assert.match(await p.locator('#cancellations').textContent(),/48 hours to less than 7 days.*50% refund/s);
  await p.goto(base+'/artists.html',{waitUntil:'domcontentloaded'});
  await p.getByRole('status').getByText('Loading artists…').waitFor();
  await p.locator('main:not([aria-busy=true]) #artistList').waitFor();
  assert.equal(await p.locator('#serviceMap, script[src*="leaflet"]').count(),0);
  await p.getByText('Test Artist',{exact:true}).waitFor();
  assert.equal(nearbyCalls,0);assert.equal(tiles,0);assert.equal(await p.locator('#browseAll').isVisible(),false);
  await p.evaluate(()=>sessionStorage.setItem('fixture-gps-denied','yes'));
  await p.getByRole('button',{name:'Find artists near you'}).click();
  await p.locator('#nearbyStatus').getByText(/Location access was denied/).waitFor();
  assert.equal(nearbyCalls,0);
  await p.evaluate(()=>sessionStorage.removeItem('fixture-gps-denied'));
  await p.getByRole('button',{name:'Find artists near you'}).click();
  await p.locator('#nearbyStatus').getByText(/closest first/).waitFor();
  assert.deepEqual(await p.locator('#artistList article strong').allTextContents(),['Test Artist','Second Artist']);
  assert.equal(tiles,0);
  await p.getByRole('link',{name:'View profile'}).first().click();
  const gallery=p.locator('.artist-portfolio');
  await gallery.waitFor();
  assert.equal(await gallery.locator('img:visible').count(),4);
  assert.equal(await gallery.locator('img').nth(0).evaluate(el=>el.offsetTop),await gallery.locator('img').nth(1).evaluate(el=>el.offsetTop));
  await gallery.getByRole('button',{name:'View all'}).click();
  assert.equal(await gallery.locator('img:visible').count(),6);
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
  await dialog.getByRole('button',{name:'Close photo'}).click();
  await dialog.waitFor({state:'detached'});
  await p.locator('.profile-portrait [data-preview-photo]').click();
  await dialog.waitFor();await p.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
  await p.setViewportSize({width:390,height:850});

  await p.getByRole('link',{name:'Book now'}).click();await p.waitForURL('**/login.html?next=*');
  denied=true;
  await signIn(customer);
  await p.waitForURL('**/book.html?*');
  await p.locator('#serviceFallback[open]').waitFor();
  await p.locator('.booking-portrait button').click();
  await dialog.getByRole('img').waitFor();
  await p.mouse.click(2,2);
  await dialog.waitFor({state:'detached'});

  assert.ok(tiles>0);
  denied=false;
  await p.locator('#slotChoices button').first().waitFor();
  assert.equal(await p.getByRole('button',{name:/Booked/}).isDisabled(),true);
  assert.equal(await p.locator('[name=serviceLat]').inputValue(),'18.52','Service coordinates carry through sign-in to checkout');
  await p.locator('#pin').fill('411001');
  assert.equal(await p.locator('[name=appointmentDate]').inputValue(),nextDate,'first open date replaces unavailable today');
  await p.locator('[name=appointmentDate]').fill(now);
  await p.locator('#slotChoices').getByText('This is not one of the artist’s working days.').waitFor();
  await p.locator('[data-action=next-available]').click();await p.locator('#slotChoices [data-action^="slot:"]').first().click();
  await p.getByRole('radio',{name:/Hair/}).check();
  assert.equal(await p.locator('[name=bookingService]:checked').count(),1);
  await p.getByRole('button',{name:'Pay advance'}).click();
  await p.getByRole('status').getByText('Opening secure checkout…').waitFor();
  await p.locator('#checkoutError').getByText(/RAZORPAY_AUTH.*fixture-reference/).waitFor();
  await p.getByRole('button',{name:'Pay advance'}).click();await p.waitForURL('**/booking.html?*');await p.getByRole('link',{name:'Download receipt'}).waitFor();
  await p.locator('.booking-artist-summary .photo-trigger').click();
  await dialog.getByRole('button',{name:'Close photo'}).click();
  await dialog.waitFor({state:'detached'});
  const payload=written.find(w=>w.path==='/api/bookings').body;
  assert.equal(payload.service,'Hair');assert.equal(payload.services,undefined);assert.equal(payload.pin,'411001');
  assert.ok(written.some(w=>w.path.endsWith('/verify')));
  await logout();await go('login.html');await signIn(admin);
  await p.waitForURL('**/admin-profile.html');
  await p.locator('.mobile').getByRole('link',{name:'Profile'}).waitFor();
  assert.equal(await p.locator('.mobile').getByRole('link',{name:'Profile'}).getAttribute('href'),'admin-profile.html');
  await p.getByRole('link',{name:'Open dashboard'}).click();await p.locator('.metric-card').first().getByText('Monthly').click();
  await p.locator('input[type=month]:visible').waitFor();
  await go('admin-partner-form.html?id='+artist.id);
  assert.equal(await p.locator('[name=slotStartMeridiem]').inputValue(),'AM');
  assert.equal(await p.locator('[name=slotEndMeridiem]').inputValue(),'PM');
  await p.locator('#partnerCenter:not([hidden])').waitFor();
  await p.locator('#partnerCenter').click();
  assert.match(await p.locator('[name=lat]').inputValue(),/^18\./);assert.match(await p.locator('[name=lng]').inputValue(),/^73\./);
  await p.locator('form[data-form=partner] [name=email]').fill('artist@example.test');
  await p.locator('form[data-form=partner] [name=phone]').fill('+919999999991');
  await p.locator('[name=slotStartHour]').selectOption('12');
  await p.locator('[name=slotStartMeridiem]').selectOption('PM');
  await p.locator('[name=slotEndHour]').selectOption('1');
  await p.locator('[name=slotEndMinute]').selectOption('05');
  await p.getByRole('button',{name:'Save partner'}).click();
  await p.waitForURL('**/admin-partners.html');
  const savedSlot=written.find(x=>x.path==='/api/admin/partners/'+artist.id).body.slots[0];
  assert.deepEqual([savedSlot.start,savedSlot.end],['12:00','13:05']);

  await go('admin-orders.html?id='+order.id);
  assert.deepEqual(await p.locator('[name=orderStatus] option').allTextContents(),['All','Confirmed','Completed','Cancelled']);
  await p.locator('#orderPanel').getByText('Confirmed',{exact:true}).waitFor();
  await p.getByRole('spinbutton',{name:'Refund amount (₹)'}).fill('60');
  await p.getByRole('textbox',{name:'Refund reason'}).fill('Cancelled service');p.once('dialog',d=>d.accept());
  const refundReq=p.waitForRequest(r=>r.url().endsWith('/refund'));
  await p.getByRole('button',{name:'Issue refund'}).click();
  await refundReq;
  assert.deepEqual(written.find(w=>w.path.endsWith('/refund')).body,{reason:'Cancelled service',amountPaise:6000});
  await logout();await go('login.html');await signIn(partner);
  await p.waitForURL('**/partner-profile.html');await p.getByRole('button',{name:'Save days off'}).click();
  await go('partner-order.html?id='+order.id);
  await p.getByRole('checkbox',{name:/remaining balance/}).check();
  const statusReq=p.waitForRequest(r=>r.url().endsWith('/status'));
  await p.getByRole('button',{name:'Mark completed'}).click();
  await statusReq;
  assert.deepEqual(written.find(w=>w.path.endsWith('/status')).body,{status:'Completed',balanceReceived:true});
  await p.setViewportSize({width:320,height:720});await go('index.html');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'320px profile links overflow');
  await logout();await go('login.html');await signIn(admin);await p.waitForURL('**/admin-profile.html');
  mapProvider='openfreemap';await go('admin-partner-form.html');
  await p.locator('#partnerMap .maplibregl-canvas').waitFor();
  await p.locator('#partnerCenter:not([hidden])').waitFor();
  await p.locator('#partnerCenter').click();
  assert.match(await p.locator('#partnerPinLabel').textContent(),/Partner base location selected/);
  assert.deepEqual(errors,[]);
  console.log('PASS: server-backed Contact form states and legacy link, responsive footer, zoomable gallery and booking photos, equal-sized category artwork, featured homepage, refund terms, mobile gallery and role-aware navigation, AM/PM slot round trip, skeleton and brush loading, map-free artist discovery, location permission fallback, checkout pin persistence, 403 tile fallback, first open date, one service, separate registration, three role profiles, footer links, admin map and statuses, payment and refund controls, and recoverable 502 with a visible reference.');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
