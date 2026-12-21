'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto'),{spawn}=require('node:child_process'),path=require('node:path'),{setTimeout:sleep}=require('node:timers/promises');
const {createHmac,randomBytes}=crypto;
const K='rzp_test_integration', S='integration_fixture_only', W='webhook_fixture_only';
const sig=(s,v)=>createHmac('sha256',s).update(v).digest('hex');
if(require.main!==module){
 const mail=require('nodemailer');
 mail.createTransport=()=>({
  async sendMail(message){
   if(message.subject==='New message from Find Your Artist'){
    assert.equal(message.from.address,'fixture@gmail.com');
    assert.equal(message.to.address,'findyourartist.in@gmail.com');
    assert.deepEqual(message.replyTo,{name:'Fixture Visitor',address:'visitor@example.test'});
    assert.match(message.text,/Fixture message about booking/);
    if(message.text.includes('temporary SMTP failure'))throw Error('Fixture SMTP down; private-provider-details');
    return {accepted:[message.to.address]};
   }
   assert.equal(message.to.address,'fixture@gmail.com','test-mode email must go to the configured Gmail inbox');
   assert.match(message.subject,/^\[TEST\] Booking confirmed: FYA-/);
   assert.match(message.text,/Advance received: ₹(?:700|500)\.00/);
   if(process.env.TEST_SMTP_FAIL==='yes')throw Object.assign(new Error('Fixture SMTP down'),{code:'ETIMEDOUT'});
   return {accepted:[message.to.address]};
  },close(){}
 });
 const realFetch=globalThis.fetch,orders=new Map();
 globalThis.fetch=async (url,options={})=>{
  const u=new URL(url);
  if(u.origin!=='https://api.razorpay.com')return realFetch(url,options);
  if(u.pathname==='/v1/orders'&&options.method==='GET')return Response.json({items:[]});
  if(u.pathname==='/v1/orders'&&options.method==='POST'){
   const payload=JSON.parse(options.body);
   assert.match(payload.receipt,/^fya-[0-9a-f]{32}$/,'Razorpay references must not reuse the booking sequence');
   if(payload.amount===200)return Response.json({error:{code:'BAD_REQUEST_ERROR',description:'Authentication failed. private-fixture-response'}},{status:401});
   assert.ok(![...orders.values()].some(o=>o.receipt===payload.receipt),'repeated Razorpay receipt');
   const o={...payload,id:'order_'+randomBytes(8).toString('hex')};
   orders.set(o.id,o);return Response.json(o);
  }
  const list=/^\/v1\/orders\/(order_[a-f0-9]+)\/payments$/.exec(u.pathname)?.[1];
  if(list&&orders.has(list))return Response.json({items:[]});
  const refundId=/^\/v1\/payments\/(pay_[a-f0-9]+)\/refund$/.exec(u.pathname)?.[1];
  if(refundId){
   const args=JSON.parse(options.body);
   assert.equal(args.amount,25000);
   return Response.json({id:'rfnd_fixture',payment_id:refundId,status:'pending',currency:'INR',amount:args.amount,receipt:args.receipt});
  }
  const p=/^\/v1\/payments\/(pay_[a-f0-9]+)$/.exec(u.pathname)?.[1];
  const o=p&&orders.get(p.replace('pay_','order_'));
  if(o)return Response.json({id:p,order_id:o.id,status:'captured',captured:true,amount:o.amount,currency:o.currency,amount_refunded:0});
  throw Error('Unexpected fixture payment request: '+u.pathname);
 };
}else{
 main().catch(err=>{console.error(err);process.exitCode=1});
}
async function main(){
 let replica,child,logs='',connection;
 try{
  let uri=process.env.TEST_MONGODB_URI;
  if(!uri){replica=await require('mongodb-memory-server').MongoMemoryReplSet.create({replSet:{count:1,args:['--nounixsocket','--setParameter','diagnosticDataCollectionEnabled=false']}});uri=replica.getUri();}
  const port=Number(process.env.TEST_PORT||33127), origin='http://127.0.0.1:'+port;
  const env={...process.env,NODE_ENV:'test',PORT:String(port),APP_ORIGIN:origin,MONGODB_URI:uri,MONGODB_DB:'fya_test_'+randomBytes(6).toString('hex'),
   RAZORPAY_KEY_ID:K,RAZORPAY_KEY_SECRET:S,RAZORPAY_WEBHOOK_SECRET:W,
   ADMIN_EMAIL:'admin@example.test',ADMIN_PHONE:'+12025550100',ADMIN_PASSWORD:'FixturePassword!',
   MAP_PROVIDER:'openfreemap',GMAIL_USER:'fixture@gmail.com',GMAIL_APP_PASSWORD:'abcdefghijklmnoq',RAZORPAY_MODE:'test',TEST_SMTP_FAIL:'yes'
  };
  const pass=env.ADMIN_PASSWORD;
  const run=(args,extra={})=>{
   const p=spawn(process.execPath,args,{cwd:path.resolve(__dirname,'..'),env:{...env,...extra},stdio:['ignore','pipe','pipe']});
   p.stdout.on('data',x=>{logs+=x});p.stderr.on('data',x=>{logs+=x});return p;
  };
  const check=run(['--require',__filename,'server.js','payments-verify']);
  assert.equal(await new Promise(resolve=>check.on('exit',resolve)),0,logs);
  const init=run(['server.js','create-admin']);
  assert.equal(await new Promise(resolve=>init.on('exit',resolve)),0,logs);
  child=run(['--require',__filename,'server.js']);
  for(let i=0;i<120;i++){
   if(child.exitCode!=null)throw Error(logs);
   try{if((await fetch(origin+'/api/health')).ok)break;}catch{}
   if(i===119)throw Error('Server startup timeout: '+logs);
   await sleep(125);
  }
  const client=()=>{
   let cookie='',csrf='';
   return async (p,body,method=body===undefined?'GET':'POST',extra={})=>{
    const res=await fetch(origin+p,{method,headers:{cookie,origin,'content-type':'application/json','x-csrf-token':csrf,...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
    for(const value of res.headers.getSetCookie())cookie=value.split(';',1)[0];
    const content=await res.text();let data;
    try{data=JSON.parse(content)}catch{data=content}
    if(data.csrf)csrf=data.csrf;
    return {status:res.status,data};
   };
  };
  const must=async p=>{const r=await p;assert.ok(r.status>=200&&r.status<300,JSON.stringify(r));return r.data;};
  const fail=async(p,n)=>{const r=await p;assert.equal(r.status,n,JSON.stringify(r));};
  const admin=client(),guest=client(),partner=client(),a=client(),b=client();
  assert.match(await must(guest('/')),/id="main"/);
  assert.match(await must(guest('/contact.html')),/data-page="contact"/);
  assert.match(await must(guest('/about.html')),/data-page="about"/);
  const visitor=client(), message={name:'Fixture Visitor',email:'visitor@example.test',message:'Fixture message about booking'};
  assert.ok((await must(visitor('/api/state?page=contact'))).csrf,'guest Contact session has CSRF');
  await fail(visitor('/api/contact',message,'POST',{origin:'https://other.test'}),403);
  await fail(visitor('/api/contact',{...message,email:'invalid'}),400);
  assert.deepEqual(await must(visitor('/api/contact',{...message,to:'untrusted@example.test'})),{ok:true});
  const smtpFailure=await visitor('/api/contact',{...message,message:'Fixture message about booking: temporary SMTP failure'});
  assert.equal(smtpFailure.status,502);
  assert.doesNotMatch(JSON.stringify(smtpFailure.data),/private-provider-details/);
  assert.deepEqual(await must(visitor('/api/contact',{...message,email:'spam@example.test',website:'https://spam.example.test'})),{ok:true});
  await fail(visitor('/api/contact',message),429);
  const home=await fetch(origin+'/');
  assert.equal(home.headers.get('referrer-policy'),'strict-origin-when-cross-origin');
  assert.equal((await fetch(origin+'/vendor/maplibre/maplibre-gl-csp-worker.js')).status,200);
  assert.equal((await must(guest('/api/state'))).mapProvider.provider,'openfreemap');
  for(const c of [admin,guest,partner,a,b])await must(c('/api/state'));
  await must(admin('/api/auth/login',{identity:env.ADMIN_EMAIL,password:pass}));
  await fail(admin('/api/admin/categories',{name:'Blocked by CSRF'},'POST',{'x-csrf-token':''}),403);
  await fail(guest('/api/admin/categories',{name:'Guest category'}),401);
  const location={lat:18.5204,lng:73.8567},slot1={start:'11:00',end:'13:00',period:'Morning'},slot2={start:'15:00',end:'17:00',period:''};
  const profile={name:'Integration artist',email:'partner@example.test',phone:'+12025550101',password:pass,category:'Nails',area:'Pune',radius:10,years:3,...location,
   days:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],services:[['Manicure',3500],['Styling',2500],['Fixture provider rejection',10]],slots:[slot1,slot2],profilePhoto:null,portfolioPhotos:[]};
  const {id}=await must(admin('/api/admin/partners',profile));
  await must(partner('/api/auth/login',{identity:profile.email,password:pass}));
  for(const [c,label,phone] of [[a,'one','+12025550102'],[b,'two','+12025550103']])await must(c('/api/auth/register',{name:'Customer '+label,email:label+'@example.test',phone,password:pass}));
  await fail(a('/api/admin/categories',{name:'Customer category'}),403);
  assert.equal((await must(guest('/api/nearby?lat=18.52&lng=73.85&pin=411038'))).artists.length,1);
  assert.equal((await must(guest('/api/nearby?lat=18.74&lng=73.85&pin=411038'))).artists.length,0);
  assert.ok(!JSON.stringify(await must(guest('/api/state'))).includes(profile.phone));
  const feature='/api/admin/partners/'+id+'/featured';
  const landing=()=>must(guest('/api/state?page=index'));
  const cold=await fetch(origin+'/api/state?page=index');
  assert.equal(cold.headers.get('set-cookie'),null,'a public catalog read must not write a guest session');
  assert.equal(cold.headers.get('cache-control'),'no-store');
  assert.deepEqual((await cold.json()).artists,[]);
  await fail(guest(feature,{featured:true},'PATCH'),401);
  await fail(a(feature,{featured:true},'PATCH'),403);
  await fail(partner(feature,{featured:true},'PATCH'),403);
  await fail(admin(feature,{featured:'true'},'PATCH'),400);
  await must(admin(feature,{featured:true},'PATCH'));
  const featured=(await landing()).artists;
  assert.deepEqual(featured.map(x=>[x.id,x.featured]),[[id,true]],'feature invalidates a warmed homepage cache');
  assert.equal(JSON.stringify(featured).includes(profile.phone),false);
  assert.equal((await must(admin('/api/state?page=index'))).artists[0].email,undefined);
  const dir=await must(guest('/api/state?page=artists'));
  assert.equal(dir.artists[0].portfolioPhotos.length,0);
  assert.equal(dir.orders,undefined,'directory omits booking history');
  assert.equal((await must(guest('/api/state?page=admin-orders'))).orders,undefined);
  await must(admin(feature,{featured:false},'PATCH'));
  assert.deepEqual((await landing()).artists,[]);
  assert.equal((await must(guest('/api/state?page=artists'))).artists[0].featured,false);
  assert.match((await fetch(origin+'/assets/images/hero.webp')).headers.get('cache-control'),/max-age=3600/);

  const near=await must(guest('/api/nearby?lat=18.5204&lng=73.8567'));
  assert.deepEqual(near.artists.map(x=>x.id),[id]);
  assert.ok(near.artists.every(x=>!('lat' in x)&&!('lng' in x)));
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+2*86400000));
  const route='/api/artists/'+id+'/slots?date='+date+'&lat='+location.lat+'&lng='+location.lng;
  const {slots}=await must(a(route));assert.equal(slots.length,2);assert.equal(slots[1].period,'');
  const body={artistId:id,date,slotId:slots[0].id,service:'Manicure',address:'12 Fixture Lane, Pune',pin:'411038',...location,phone:'+12025550102'};
  await fail(a('/api/bookings',{...body,lat:18.74}),422);
  await fail(a('/api/bookings',{...body,services:['Manicure','Styling']}),400);
  const upcoming='/api/artists/'+id+'/availability?lat='+location.lat+'&lng='+location.lng;
  let open=await must(a(upcoming));
  assert.ok(open.dates.some(d=>d.date===date&&d.slots.length===2),'saved slots must appear in the availability calendar');
  const outside=await must(a('/api/artists/'+id+'/availability?lat=18.74&lng=73.85'));
  assert.equal(outside.reason,'unreachable');

  const bad=await a('/api/bookings',{...body,service:'Fixture provider rejection'});
  assert.equal(bad.status,502);assert.equal(bad.data.code,'RAZORPAY_AUTH');
  assert.match(bad.data.reference,/^[0-9a-f-]{12}$/);
  assert.ok(!JSON.stringify(bad.data).includes('private-fixture-response'));
  assert.ok((await must(a(route))).slots.some(s=>s.id===body.slotId),'failed provider order must release its hold');
  const race=await Promise.all([a('/api/bookings',body),b('/api/bookings',body)]);
  assert.deepEqual(race.map(x=>x.status).sort(),[201,409],JSON.stringify(race));
  const winner=race[0].status===201?0:1,owner=[a,b][winner],stranger=[b,a][winner];
  const {bookingId,razorpay}=race[winner].data, base='/api/bookings/'+bookingId;
  assert.match(bookingId,/^FYA-\d{8}$/);assert.equal(razorpay.amount,70000);
  assert.equal((await must(partner('/api/state?page=partner-orders'))).orders.find(o=>o.id===bookingId),undefined);
  assert.equal((await must(owner('/api/state?page=bookings'))).orders.find(o=>o.id===bookingId),undefined);
  assert.ok(!(await must(owner(route))).confirmedSlots.some(s=>s.id===body.slotId));
  await fail(stranger(base+'/receipt'),404);
  let state=await must(partner('/api/state'));assert.ok(!JSON.stringify(state.orders).includes(body.address));
  const payId=razorpay.order_id.replace('order_','pay_');
  const payment={razorpay_order_id:razorpay.order_id,razorpay_payment_id:payId,razorpay_signature:sig(S,razorpay.order_id+'|'+payId)};
  await fail(owner(base+'/verify',{...payment,razorpay_signature:'0'.repeat(64)}),400);
  assert.equal((await must(owner(base+'/verify',payment))).status,'Confirmed');
  assert.ok((await must(owner(route))).confirmedSlots.some(s=>s.id===body.slotId));
  const raw=JSON.stringify({event:'payment.captured',payload:{payment:{entity:{id:payId,order_id:razorpay.order_id}}}});
  assert.equal((await fetch(origin+'/api/razorpay/webhook',{method:'POST',headers:{'content-type':'application/json','x-razorpay-signature':sig(W,raw)},body:raw})).status,200);
  assert.equal((await must(owner(base+'/verify',payment))).status,'Confirmed');
  connection=await require('mongoose').createConnection(uri,{dbName:env.MONGODB_DB}).asPromise();
  const queue=connection.db.collection('mailOutbox');
  let job;
  for(let i=0;i<40;i++){job=await queue.findOne({bookingId});if(job?.status==='retry')break;await sleep(100);}
  assert.equal(job?.status,'retry','confirmed booking must survive the first SMTP failure');
  assert.equal(job.attempts,1,'duplicate verified callbacks must not retry until due');
  assert.equal(await queue.countDocuments({bookingId}),1);
  await queue.updateOne({_id:job._id},{$set:{nextAttemptAt:new Date(0)}});
  const retry=run(['--require',__filename,'server.js','mail-retry'],{TEST_SMTP_FAIL:'no'});
  assert.equal(await new Promise(resolve=>retry.on('exit',resolve)),0,logs);
  job=await queue.findOne({bookingId});
  assert.equal(job.status,'sent');
  assert.equal(job.attempts,2);
  assert.match(await must(owner(base+'/receipt')),/700\.00/);
  await fail(stranger(base+'/receipt'),404);
  state=await must(partner('/api/state'));assert.ok(JSON.stringify(state.orders).includes(body.address));assert.ok(!JSON.stringify(state.orders).includes(body.phone));
  const dayNow=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const ordersCol=connection.db.collection('bookings');
  await ordersCol.updateOne({id:bookingId},{$set:{dateKey:dayNow}});
  try{
   const visible=(await must(partner('/api/state?page=partner-order&id='+bookingId))).orders.find(o=>o.id===bookingId).customer;
   assert.deepEqual(Object.keys(visible).sort(),['address','name']);
   assert.match(visible.address,/12 Fixture Lane/);
   assert.match(visible.name,/^Customer (one|two)$/);
  }finally{await ordersCol.updateOne({id:bookingId},{$set:{dateKey:date}});}

  await fail(owner(base+'/status',{status:'Completed',balanceReceived:true}),403);
  await fail(partner(base+'/status',{status:'Completed'}),400);
  await fail(partner(base+'/status',{status:'Completed',balanceReceived:true}),409);
  const original=await ordersCol.findOne({id:bookingId});
  const yesterday=new Date(Date.now()-86400000);
  await ordersCol.updateOne({id:bookingId},{$set:{dateKey:yesterday.toISOString().slice(0,10),endAt:yesterday}});
  const eligible=(await must(partner('/api/state?page=partner-order&id='+bookingId))).orders.find(o=>o.id===bookingId);
  assert.equal(eligible.canComplete,true);
  await must(partner(base+'/status',{status:'Completed',balanceReceived:true}));
  let completed=(await must(owner('/api/state?page=booking&id='+bookingId))).orders.find(o=>o.id===bookingId);
  assert.equal(completed.status,'Completed');assert.equal(completed.balanceRemaining,0);
  await ordersCol.updateOne({id:bookingId},{$set:{dateKey:date,endAt:original.endAt}});
  await must(owner(base+'/review',{rating:5,text:'Good service'}));await fail(owner(base+'/review',{rating:5,text:'Duplicate'}),409);
  const abandoned=await must(owner('/api/bookings',{...body,slotId:slots[1].id}));
  const abandonPath='/api/bookings/'+abandoned.bookingId+'/abandon';
  await fail(stranger(abandonPath,{}),404);
  assert.deepEqual(await must(owner(abandonPath,{})),{checking:false,released:true});
  assert.ok((await must(owner(route))).slots.some(s=>s.id===slots[1].id),'closed unpaid checkout must immediately reopen the slot');
  const hold=await must(owner('/api/bookings',{...body,slotId:slots[1].id}));
  if(!connection)connection=await require('mongoose').createConnection(uri,{dbName:env.MONGODB_DB}).asPromise();
  await connection.db.collection('bookings').updateOne({id:hold.bookingId},{$set:{holdUntil:new Date(Date.now()-1000)}});
  assert.ok((await must(stranger(route))).slots.some(x=>x.id===slots[1].id),'expired hold still blocking');
  const signBooking=async (client,order)=>{const key=order.razorpay.order_id,pay=key.replace('order_','pay_');return must(client('/api/bookings/'+order.bookingId+'/verify',{razorpay_order_id:key,razorpay_payment_id:pay,razorpay_signature:sig(S,key+'|'+pay)}));};
  const next=await must(stranger('/api/bookings',{...body,slotId:slots[1].id,service:'Styling'}));
  assert.equal(next.razorpay.currency,'INR');
  await signBooking(stranger,next);
  const nextPath='/api/bookings/'+next.bookingId;
  await must(stranger(nextPath+'/cancel',{}));
  const waiting=(await must(stranger('/api/state?page=bookings'))).orders.find(x=>x.id===next.bookingId);
  assert.equal(waiting.status,'Confirmed');assert.equal(waiting.cancelRequested,true);
  await fail(admin(nextPath+'/approve-cancellation',{}),409);
  assert.equal((await must(admin(nextPath+'/refund',{reason:'Reviewed customer request',amountPaise:25000}))).status,'Cancelled');
  assert.ok((await must(owner(route))).slots.some(s=>s.id===slots[1].id));
  const aged=await must(stranger('/api/bookings',{...body,slotId:slots[1].id,service:'Styling'}));
  await signBooking(stranger,aged);
  const agedPath='/api/bookings/'+aged.bookingId;
  await ordersCol.updateOne({id:aged.bookingId},{$set:{confirmedAt:new Date(Date.now()-8*86400000)}});
  await must(stranger(agedPath+'/cancel',{}));
  await fail(stranger(agedPath+'/approve-cancellation',{}),403);
  assert.equal((await must(stranger('/api/state?page=bookings'))).orders.find(x=>x.id===aged.bookingId).status,'Confirmed');
  await must(admin(agedPath+'/approve-cancellation',{}));
  assert.equal((await must(stranger('/api/state?page=bookings'))).orders.find(x=>x.id===aged.bookingId).status,'Cancelled');

  if(process.env.TEST_CHROMIUM_PATH){
   const browser=await require('playwright').chromium.launch({executablePath:process.env.TEST_CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
   try{
    const p=await browser.newPage({viewport:{width:390,height:850}});
    await p.goto(origin+'/login.html');
    const form=p.locator('form[data-form=login]');
    await form.locator('[name=identity]').fill(env.ADMIN_EMAIL);
    await form.locator('[name=password]').fill(pass);
    await form.getByRole('button',{name:/sign in|log in/i}).click();
    await p.waitForURL('**/admin-profile.html');
    await p.getByRole('link',{name:'Open dashboard'}).click();
    await p.waitForURL('**/admin-dashboard.html');
    await p.getByText('Confirmed advance',{exact:true}).waitFor();
    await p.goto(origin+'/admin-partners.html');
    await p.getByText('Integration artist',{exact:true}).waitFor();
   }finally{await browser.close();}
  }
  await must(partner('/api/partner/leave',{days:[date]},'PATCH'));
  const leave=await must(owner(route));
  assert.equal(leave.slots.length,0);assert.equal(leave.reason,'leave');
  open=await must(owner(upcoming));assert.ok(!open.dates.some(d=>d.date===date));
  assert.equal((await must(owner('/api/state'))).orders.find(o=>o.id===bookingId).status,'Completed');
  await must(admin('/api/admin/partners/'+id+'/ban',{banned:true}));
  assert.equal((await must(guest('/api/nearby?lat=18.52&lng=73.85&pin=411038'))).artists.length,0);
  console.log('PASS: real replica-set app, static UI, roles and CSRF, Pune radius, concurrent holds, single-service validation, open dates, verified webhook/callback replay, receipt and contact privacy, cache invalidation and scoped state, status transitions, balance, review, hold expiry, leave, ban, Gmail queue redirection/retry, and a redacted provider 502 that releases the hold.');
 }catch(e){console.error(logs);throw e}
 finally{
  if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(r=>child.once('exit',r)),sleep(2500)]);if(child.exitCode===null)child.kill('SIGKILL')}
  if(connection)await connection.close();
  if(replica)await replica.stop();
 }
}
