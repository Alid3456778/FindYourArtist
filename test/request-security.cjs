'use strict';
// Isolated HTTP/replica-set tests: uploaded documents and Razorpay traffic
// are synthetic. No real payments, customer data or credentials are used.
const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),{randomBytes,createHmac}=require('node:crypto'),{setTimeout:sleep}=require('node:timers/promises'),path=require('node:path');
const K='rzp_test_guard',S='fixture_guard_key',W='fixture_guard_webhook';
const sign=(secret,body)=>createHmac('sha256',secret).update(body).digest('hex');
if(require.main!==module){
 const orders=new Map();
 globalThis.fetch=async (url,options={})=>{
  const u=new URL(url);
  if(u.origin==='https://upload.imagekit.io'){
   assert.equal(options.body.get('isPrivateFile'),'true');
   const name=options.body.get('fileName');
   assert.equal(options.headers.Authorization,'Basic '+Buffer.from(process.env.IMAGEKIT_PRIVATE_KEY+':').toString('base64'));
   return Response.json({fileId:randomBytes(12).toString('hex'),url:'https://ik.imagekit.io/fixture/find-your-artist-private-id-proofs/'+name,isPrivateFile:true});
  }
  if(u.origin==='https://api.imagekit.io'&&options.method==='DELETE')return new Response(null,{status:204});
  assert.equal(u.origin,'https://api.razorpay.com','unexpected external request');
  if(u.pathname==='/v1/orders'&&options.method==='POST'){
   const payload=JSON.parse(options.body),o={...payload,id:'order_'+randomBytes(8).toString('hex')};
   orders.set(o.id,o);return Response.json(o);
  }
  const list=/^\/v1\/orders\/(order_[a-f0-9]+)\/payments$/.exec(u.pathname);
  if(list&&orders.has(list[1]))return Response.json({items:[]});
  const payment=/^\/v1\/payments\/(pay_[a-f0-9]+)$/.exec(u.pathname);
  if(payment){
   const o=orders.get(payment[1].replace('pay_','order_'));
   if(o)return Response.json({id:payment[1],order_id:o.id,amount:o.amount,currency:'INR',captured:true,status:'captured',amount_refunded:0});
  }
  throw Error('Unexpected fixture payment request: '+u.pathname);
 };
}else main().catch(error=>{console.error(error);process.exitCode=1});
async function main(){
 let replica,connection,child,logs='';
 try{
  let uri=process.env.TEST_MONGODB_URI;
  if(!uri){replica=await require('mongodb-memory-server').MongoMemoryReplSet.create({replSet:{count:1,args:['--nounixsocket','--setParameter','diagnosticDataCollectionEnabled=false']}});uri=replica.getUri();}
  const port=Number(process.env.TEST_SECURITY_PORT||33139),origin='http://127.0.0.1:'+port,dbName='fya_guard_'+randomBytes(6).toString('hex'),pass='FixturePassword!';
  const env={...process.env,NODE_ENV:'test',PORT:String(port),APP_ORIGIN:origin,MONGODB_URI:uri,MONGODB_DB:dbName,
   ADMIN_EMAIL:'admin@example.test',ADMIN_PHONE:'+12025550200',ADMIN_PASSWORD:pass,RAZORPAY_KEY_ID:K,RAZORPAY_KEY_SECRET:S,RAZORPAY_WEBHOOK_SECRET:W,RAZORPAY_MODE:'test',
   GMAIL_USER:'',GMAIL_APP_PASSWORD:'',IMAGEKIT_PRIVATE_KEY:'fixture',PARTNER_ID_DOCUMENT_KEY:'a1'.repeat(32),TRUST_PROXY_HOPS:'1'};
  const run=args=>{
   const p=spawn(process.execPath,args,{cwd:path.resolve(__dirname,'..'),env,stdio:['ignore','pipe','pipe']});
   p.stdout.on('data',x=>logs+=x);p.stderr.on('data',x=>logs+=x);return p;
  };
  const init=run(['server.js','create-admin']);
  assert.equal(await new Promise(resolve=>init.on('exit',resolve)),0,logs);
  child=run(['--require',__filename,'server.js']);
  for(let i=0;i<120;i++){
   if(child.exitCode!=null)throw Error(logs);
   try{if((await fetch(origin+'/api/health')).ok)break;}catch{}
   if(i===119)throw Error('Server startup timeout: '+logs);
   await sleep(125);
  }
  let ip=0;
  const client=()=>{
   let cookie='',csrf='';const address='203.0.113.'+(++ip);
   return async (route,body,method=body===undefined?'GET':'POST',headers={})=>{
    const r=await fetch(origin+route,{method,headers:{cookie,origin,'x-forwarded-for':address,'x-csrf-token':csrf,'content-type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
    for(const value of r.headers.getSetCookie())cookie=value.split(';',1)[0];
    const data=await r.json();if(data.csrf)csrf=data.csrf;return {status:r.status,data};
   };
  };
  const must=async p=>{const r=await p;assert.ok(r.status>=200&&r.status<300,JSON.stringify(r));return r.data};
  const fail=async(p,status)=>{const r=await p;assert.equal(r.status,status,JSON.stringify(r));return r.data};
  const admin=client(),guest=client(),customer=client(),secondTab=client(),other=client();
  for(const c of [admin,guest,customer,secondTab,other])await must(c('/api/state'));
  await must(admin('/api/auth/login',{identity:env.ADMIN_EMAIL,password:pass}));
  const account={name:'Guard Fixture',email:'guard@example.test',phone:'+12025550201',password:pass};
  const register=await must(customer('/api/auth/register',account)),customerId=register.me.id;
  await must(secondTab('/api/auth/login',{identity:account.email,password:pass}));
  await must(other('/api/auth/register',{name:'Another Fixture',email:'other@example.test',phone:'+12025550202',password:pass}));
  const big={padding:'a'.repeat(40*1024)};
  assert.match((await fail(guest('/api/auth/login',big),413)).error,/too large/i);
  await fail(guest('/api/admin/partners',big),401);
  await fail(customer('/api/admin/partners',big),403);
  await fail(admin('/api/admin/partners',big,'POST',{'x-csrf-token':''}),403);
  await fail(admin('/api/admin/categories',big),413);
  await fail(guest('/api/auth/login',{},'POST',{'content-encoding':'gzip'}),415);
  // The signed raw webhook bypasses the normal JSON size bound but has its
  // independent 128 KiB bound. The signature still covers the exact bytes.
  const webhook=JSON.stringify({event:'fixture.ignored',padding:'x'.repeat(48*1024)});
  const hookHeaders={'content-type':'application/json','x-razorpay-signature':sign(W,webhook)};
  assert.equal((await fetch(origin+'/api/razorpay/webhook',{method:'POST',headers:hookHeaders,body:webhook})).status,200);
  assert.equal((await fetch(origin+'/api/razorpay/webhook',{method:'POST',headers:{...hookHeaders,'x-razorpay-signature':'0'.repeat(64)},body:webhook})).status,400);
  assert.equal((await fetch(origin+'/api/razorpay/webhook',{method:'POST',headers:hookHeaders,body:'x'.repeat(129*1024)})).status,413);
  const location={lat:18.5204,lng:73.8567};
  const profile={name:'Security Artist A',email:'artist-a@example.test',phone:'+12025550203',password:pass,category:'Nails',area:'Pune',radius:10,years:3,...location,
   days:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],services:[['Manicure',3500,3]],slots:[{id:'slot-a',start:'11:00',end:'13:00',period:'Morning'}],profilePhoto:null,portfolioPhotos:[]};
  // Max-size synthetic PDF (5 MiB) must still pass authenticated upload
  // through the large JSON parser; zero document bytes are real PII.
  const prefix='%PDF-1.4\n',suffix='\n%%EOF\n',pdf=Buffer.concat([Buffer.from(prefix),Buffer.alloc(5*1024*1024-prefix.length-suffix.length,0x20),Buffer.from(suffix)]);
  const proof={type:'Other identity document',data:'data:application/pdf;base64,'+pdf.toString('base64')};
  const artistA=await must(admin('/api/admin/partners',{...profile,idProof:proof}));
  const artistB=await must(admin('/api/admin/partners',{...profile,name:'Security Artist B',email:'artist-b@example.test',phone:'+12025550204',slots:[{...profile.slots[0],id:'slot-b'}]}));
  await fail(admin('/api/admin/partners/'+artistA.id,{padding:'a'.repeat(10*1024*1024)},'PUT'),413);
  await fail(customer('/api/admin/partners/'+artistA.id,big,'PUT'),403);
  assert.equal((await must(admin('/api/state?page=admin-partner-form&id='+artistA.id))).artists[0].idProof.size,5*1024*1024);
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+2*86400000));
  const common={date,service:'Manicure',address:'Fixture Lane, Pune',pin:'411038',...location,phone:account.phone};
  const bodyA={...common,artistId:artistA.id,slotId:'slot-a'},bodyB={...common,artistId:artistB.id,slotId:'slot-b'};
  // Two sessions/IPs for the same customer race DIFFERENT partners.
  // A partner-only lock would allow both; the customer lock must prevent it.
  const race=await Promise.all([customer('/api/bookings',bodyA),secondTab('/api/bookings',bodyB)]);
  assert.deepEqual(race.map(r=>r.status).sort(),[201,409],JSON.stringify(race));
  const won=race.findIndex(r=>r.status===201),hold=race[won].data,heldBody=[bodyA,bodyB][won],freeBody=[bodyA,bodyB][1-won];
  assert.match(race[1-won].data.error,/unpaid checkout/i);
  assert.match((await fail(secondTab('/api/bookings',heldBody),409)).error,/unpaid checkout/i);
  connection=await require('mongoose').createConnection(uri,{dbName}).asPromise();
  const rows=connection.db.collection('bookings');
  assert.equal(await rows.countDocuments({userId:customerId,status:'Pending',holdUntil:{$gt:new Date()}}),1);
  // An unrelated customer can still reserve an unrelated artist.
  const another=await must(other('/api/bookings',freeBody));
  await must(other('/api/bookings/'+another.bookingId+'/abandon',{}));
  // Existing checkout read/reconciliation/closure remains available in
  // another session even while the new booking guard rejects new holds.
  assert.equal((await must(secondTab('/api/bookings/'+hold.bookingId+'/payment-status',{}))).status,'Pending');
  await fail(other('/api/bookings/'+hold.bookingId+'/abandon',{}),404);
  assert.deepEqual(await must(secondTab('/api/bookings/'+hold.bookingId+'/abandon',{})),{checking:false,released:true});
  const retry=await must(customer('/api/bookings',freeBody));
  await rows.updateOne({id:retry.bookingId},{$set:{holdUntil:new Date(Date.now()-1000)}});
  const fresh=await must(secondTab('/api/bookings',heldBody));
  assert.equal(await rows.countDocuments({userId:customerId,status:'Pending',holdUntil:{$gt:new Date()}}),1);
  const orderId=fresh.razorpay.order_id,paymentId=orderId.replace('order_','pay_');
  const checked=await must(customer('/api/bookings/'+fresh.bookingId+'/verify',{razorpay_order_id:orderId,razorpay_payment_id:paymentId,razorpay_signature:sign(S,orderId+'|'+paymentId)}));
  assert.equal(checked.status,'Confirmed');
  assert.equal(await rows.countDocuments({userId:customerId,status:'Pending',holdUntil:{$gt:new Date()}}),0);
  const afterPayment=await must(customer('/api/bookings',freeBody));
  await must(customer('/api/bookings/'+afterPayment.bookingId+'/abandon',{}));
  console.log('PASS: role-gated upload sizes, maximum synthetic ID proof, safe 413 responses, raw webhook signature and body limit, atomic one-active-hold-per-customer across sessions and partners, independent customers, close/expire/retry/verify.');
 }finally{
  if(child&&child.exitCode===null){child.kill('SIGTERM');await new Promise(resolve=>child.on('exit',resolve));}
  if(connection){await connection.dropDatabase();await connection.close();}
  await replica?.stop();
  if(process.exitCode)console.error(logs);
 }
}
