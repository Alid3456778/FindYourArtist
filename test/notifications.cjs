'use strict';
// Isolated Mongo replica set and server. No real provider credentials or requests.
const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),{randomUUID}=require('node:crypto'),{setTimeout:sleep}=require('node:timers/promises'),path=require('node:path');
const mongoose=require('mongoose'),bcrypt=require('bcryptjs');
(async()=>{
 let set,server,browser,logs='';
 try{
  set=await require('mongodb-memory-server').MongoMemoryReplSet.create({replSet:{count:1,args:['--nounixsocket','--setParameter','diagnosticDataCollectionEnabled=false']}});
  const port=Number(process.env.TEST_NOTIFICATION_PORT||33138),origin='http://127.0.0.1:'+port,dbName='notify_'+randomUUID().replaceAll('-','');
  const env={...process.env,NODE_ENV:'test',APP_ORIGIN:origin,PORT:String(port),MONGODB_URI:set.getUri(),MONGODB_DB:dbName,RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'',RAZORPAY_KEY_SECRET:'',RAZORPAY_WEBHOOK_SECRET:'',GMAIL_USER:'',GMAIL_APP_PASSWORD:''};
  server=spawn(process.execPath,['server.js'],{cwd:path.join(__dirname,'..'),env,stdio:['ignore','pipe','pipe']});
  server.stdout.on('data',b=>logs+=b);server.stderr.on('data',b=>logs+=b);
  for(let n=0;n<150;n++){if(server.exitCode!==null)throw Error(logs);try{if((await fetch(origin+'/api/health')).ok)break;}catch{}if(n===149)throw Error('startup timeout '+logs);await sleep(100);}
  await mongoose.connect(set.getUri(),{dbName});const db=mongoose.connection.db,users=db.collection('users'),bookings=db.collection('bookings');
  const password='M0ckNotification!',passwordHash=await bcrypt.hash(password,4),at=new Date();
  const record=(id,role,phone,artistId)=>({id,name:id,email:id+'@example.test',role,phone,passwordHash,artistId,createdAt:at,updatedAt:at});
  await users.insertMany([record('alice','customer','+919999999001'),record('bob','customer','+919999999002'),record('sam','partner','+919999999003','artist-1'),record('lina','partner','+919999999004','artist-2'),record('admin','admin','+919999999005')]);
  await db.collection('partners').insertMany(['artist-1','artist-2'].map((id,i)=>({id,name:'Partner '+i,category:'Makeup',services:[{name:'Makeup',pricePaise:100000}],days:['Mon'],slots:[],banned:false,area:'Pune',radius:10,ratingAvg:0,ratingCount:0,createdAt:at,updatedAt:at})));
  const client=()=>{let cookie='',csrf='';return async (p,body,headers={})=>{const r=await fetch(origin+p,{method:body===undefined?'GET':'POST',headers:{origin,cookie,'content-type':'application/json','x-csrf-token':csrf,...headers},...(body!==undefined?{body:JSON.stringify(body)}:{})});for(const v of r.headers.getSetCookie())cookie=v.split(';',1)[0];const data=await r.json();if(data.csrf)csrf=data.csrf;return {http:r.status,...data};};};
  const login=async id=>{const c=client();assert.equal((await c('/api/state?page=login')).http,200);assert.equal((await c('/api/auth/login',{identity:id+'@example.test',password})).http,200);return c;};
  const [alice,bob,sam,lina,admin]=await Promise.all(['alice','bob','sam','lina','admin'].map(login));const guest=client();
  const make=(id,userId,artist,status='Confirmed',d=new Date())=>({id,userId,artist,artistName:'Artist',status,createdAt:d,updatedAt:d,paidAt:status==='Pending'?undefined:d,confirmedAt:status==='Pending'?undefined:d,customer:{name:'Private name',email:'private@example.test',phone:'9876543210',address:'private lane'},items:[{name:'Makeup',pricePaise:100000}],totalPaise:100000,advancePaise:20000,paymentStatus:status==='Pending'?'Awaiting payment':'Captured',slotStart:'11:00',slotEnd:'13:00',dateKey:'2027-01-05',startAt:new Date('2027-01-05T05:30:00Z'),endAt:new Date('2027-01-05T07:30:00Z')});
  const pending=make('FYA-00000202','alice','artist-1','Pending');delete pending.paidAt;delete pending.confirmedAt;
  await bookings.insertMany([make('FYA-00000201','alice','artist-1'),pending,make('FYA-00000203','bob','artist-2'),make('FYA-00000204','alice','artist-1','Confirmed',new Date(Date.now()-86400000))]);
  const get=c=>c('/api/notifications');
  const u=await get(alice);assert.equal(u.unreadCount,1);assert.equal(u.unread[0].bookingId,'FYA-00000201');assert.doesNotMatch(JSON.stringify(u),/Private name|private@example|9876543210|private lane/);
  const s=await get(sam);assert.equal(s.unreadCount,1);assert.equal(s.unread[0].title,'New order');assert.equal((await get(bob)).unreadCount,1);assert.equal((await get(lina)).unreadCount,1);assert.equal((await get(admin)).unreadCount,2);assert.equal((await get(guest)).http,401);
  const event=s.unread[0].id,cross=(await get(lina)).unread[0].id;
  assert.equal((await sam('/api/notifications/claim',{ids:[cross]})).items.length,0);assert.equal((await sam('/api/notifications/read',{ids:[event]},{'x-csrf-token':''})).http,403);
  assert.equal((await admin('/api/notifications/claim',{ids:[event]})).http,403);
  const claims=await Promise.all([sam('/api/notifications/claim',{ids:[event]}),sam('/api/notifications/claim',{ids:[event]})]);assert.equal(claims.reduce((n,c)=>n+c.items.length,0),1);
  assert.equal((await get(sam)).unread[0].shown,true);assert.equal((await get(sam)).unreadCount,1);assert.equal((await sam('/api/notifications/claim',{ids:[event]})).items.length,0);
  assert.deepEqual((await sam('/api/notifications/read',{ids:[event]})).ids,[event]);assert.equal((await get(sam)).unreadCount,0);assert.equal((await get(alice)).unreadCount,1);
  const otherSession=await login('sam');assert.equal((await get(otherSession)).unreadCount,0);
  const changedAt=new Date();await bookings.updateOne({id:'FYA-00000201'},{$set:{status:'Completed',completedAt:changedAt,statusChangedAt:changedAt,updatedAt:changedAt}});
  assert.equal((await get(sam)).unreadCount,1);assert.equal((await get(sam)).unread.at(0).kind,'complete');assert.equal((await get(sam)).unread.length,1);
  // Browser flow with real authenticated backend; unread badge, one popup, then read and clear.
  if(process.env.TEST_CHROMIUM_PATH){
   browser=await require('playwright').chromium.launch({executablePath:process.env.TEST_CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
   const page=await browser.newPage({viewport:{width:390,height:850}});page.setDefaultTimeout(12000);
   await page.goto(origin+'/login.html');await page.locator('[name=identity]').fill('sam@example.test');await page.locator('[name=password]').fill(password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.waitForURL('**/partner-profile.html');
   await page.locator('.mobile a[href="partner-orders.html"] .notification-count').waitFor();assert.equal(await page.locator('.mobile a[href="partner-orders.html"] .notification-count').textContent(),'1');assert.equal(await page.locator('.mobile a[href="partner-profile.html"] .notification-count').textContent(),'1');assert.equal(await page.locator('.mobile a[href="partner-schedule.html"] .notification-count').count(),0);
   await page.locator('#toast .toast-item').waitFor();assert.match(await page.locator('#toast').textContent(),/Order completed/);
   await page.reload();await page.locator('.mobile a[href="partner-orders.html"] .notification-count').waitFor();await page.waitForTimeout(400);assert.equal(await page.locator('#toast .toast-item').count(),0);
   await page.locator('.mobile a[href="partner-orders.html"]').click();await page.waitForURL('**/partner-orders.html');await page.locator('main h1').waitFor();await page.waitForTimeout(600);assert.equal((await get(sam)).unreadCount,0);assert.equal(await page.locator('.mobile .notification-count').count(),0);
   await page.setViewportSize({width:1280,height:850});assert.equal(await page.locator('.header-profile .notification-count').count(),0);
   const adminPage=await browser.newPage({viewport:{width:1280,height:850}});adminPage.setDefaultTimeout(12000);
   await adminPage.goto(origin+'/login.html');await adminPage.locator('[name=identity]').fill('admin@example.test');await adminPage.locator('[name=password]').fill(password);await adminPage.getByRole('button',{name:'Sign in',exact:true}).click();await adminPage.waitForURL('**/admin-profile.html');
   await adminPage.locator('.header-profile .notification-count').waitFor();assert.equal(await adminPage.locator('.header-profile .notification-count').textContent(),'2');assert.equal(await adminPage.locator('.side a[href="admin-dashboard.html"] .notification-count').textContent(),'2');assert.equal(await adminPage.locator('.side a[href="admin-orders.html"] .notification-count').textContent(),'2');assert.equal(await adminPage.locator('#toast .toast-item').count(),0);
   await adminPage.locator('.side a[href="admin-dashboard.html"]').click();await adminPage.waitForURL('**/admin-dashboard.html');await adminPage.locator('#dashboard-order-activity .order-notice.unread').first().waitFor();assert.match(await adminPage.locator('[data-order-notice-summary]').textContent(),/2 orders have unread updates/);assert.equal(await adminPage.locator('#toast .toast-item').count(),0);
   await adminPage.locator('#dashboard-order-activity a[href="admin-orders.html"]').click();await adminPage.waitForURL('**/admin-orders.html');await adminPage.locator('main h1').waitFor();await adminPage.waitForTimeout(600);assert.equal((await get(admin)).unreadCount,0);assert.equal(await adminPage.locator('.notification-count').count(),0);
   const customerPage=await browser.newPage({viewport:{width:390,height:850}});customerPage.setDefaultTimeout(12000);
   await customerPage.goto(origin+'/login.html');await customerPage.locator('[name=identity]').fill('alice@example.test');await customerPage.locator('[name=password]').fill(password);await customerPage.getByRole('button',{name:'Sign in',exact:true}).click();await customerPage.waitForURL('**/account.html');
   await customerPage.locator('.mobile a[href="bookings.html"] .notification-count').waitFor();assert.equal(await customerPage.locator('.mobile .notification-count').count(),1);assert.equal(await customerPage.locator('a[href="account.html"] .notification-count').count(),0);
   await customerPage.setViewportSize({width:1280,height:850});assert.equal(await customerPage.locator('.nav a[href="bookings.html"] .notification-count').textContent(),'1');assert.equal(await customerPage.locator('.header-profile .notification-count').count(),0);await customerPage.setViewportSize({width:390,height:850});await customerPage.locator('#toast .toast-item').first().waitFor();
   await customerPage.locator('.mobile a[href="bookings.html"]').click();await customerPage.waitForURL('**/bookings.html');await customerPage.locator('main h1').waitFor();await customerPage.waitForTimeout(600);assert.equal((await get(alice)).unreadCount,0);assert.equal(await customerPage.locator('.mobile .notification-count').count(),0);

  }
  // More unread events than an API page: exact distinct-order count, bounded
  // recent data, and targeted reading must work even for an older order
  // outside the unread page. Also preserve cross-role isolation.
  await users.insertOne(record('busy','customer','+919999999006'));
  const busy=await login('busy'),many=Array.from({length:130},(_,i)=>make('FYA-'+String(3000+i).padStart(8,'0'),'busy','artist-2','Confirmed',new Date()));
  await bookings.insertMany(many);
  const bstate=await get(busy);
  assert.equal(bstate.unreadCount,130);assert.equal(bstate.unread.length,100);assert.equal(bstate.items.length,12);assert.equal(bstate.pending.length,4);
  const notInPage=many.find(b=>!bstate.unread.some(e=>e.bookingId===b.id));
  assert.ok(notInPage);
  assert.deepEqual((await busy('/api/notifications/read',{bookingIds:['FYA-00000201']})).ids,[]);
  assert.equal((await busy('/api/notifications/read',{bookingIds:[notInPage.id]})).ids.length,1);
  assert.equal((await get(busy)).unreadCount,129);
  const beforeClaim=await get(busy),claimId=beforeClaim.pending[0].id;
  assert.equal((await busy('/api/notifications/claim',{ids:[claimId]})).items.length,1);
  assert.equal((await get(busy)).pending.some(e=>e.id===claimId),false);
  assert.equal((await get(busy)).unreadCount,129);
  assert.equal((await get(admin)).unreadCount>=130,true,'admin read state remains independent');
  const index=db.collection('bookingNotificationIndex');
  assert.equal(await index.countDocuments({userId:'busy'}),130);
  // A record completion correction removes the obsolete completed event
  // while retaining the existing confirmation ID and adding a status event.
  const changed=new Date();
  await bookings.updateOne({id:many[0].id},{$set:{status:'Completed',completedAt:changed,statusChangedAt:changed,updatedAt:changed}});
  assert.equal((await get(busy)).items.some(e=>e.bookingId===many[0].id&&e.kind==='complete'),true);
  const corrected=new Date();
  await bookings.updateOne({id:many[0].id},{$set:{status:'Confirmed',statusChangedAt:corrected,updatedAt:corrected},$unset:{completedAt:''}});
  const correction=await get(busy);
  assert.equal(correction.items.some(e=>e.bookingId===many[0].id&&e.kind==='status_Confirmed'),true);
  assert.equal(correction.items.some(e=>e.bookingId===many[0].id&&e.kind==='complete'),false);
  console.log('Notification tests passed (ownership, paid-only events, stable unread, atomic toast claim, role checks, and browser read flow).');
 }finally{await browser?.close();if(server&&server.exitCode===null){const exited=new Promise(r=>server.once('exit',r));server.kill('SIGTERM');await exited;}await mongoose.disconnect();await set?.stop();if(process.exitCode)console.error(logs);}
})().catch(e=>{console.error(e);process.exitCode=1});
