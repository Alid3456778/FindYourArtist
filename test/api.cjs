'use strict';
const assert=require('node:assert/strict'),crypto=require('node:crypto'),{spawn}=require('node:child_process'),path=require('node:path'),{setTimeout:sleep}=require('node:timers/promises');
const {createHmac,randomBytes}=crypto;
const K='rzp_test_integration', S='integration_fixture_only', W='webhook_fixture_only';
const sig=(s,v)=>createHmac('sha256',s).update(v).digest('hex');
const sigSha1=(s,v)=>createHmac('sha1',s).update(v).digest('hex');
if(require.main!==module){
 const mail=require('nodemailer'),failedMailSubjects=new Set();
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
   assert.match(message.html,/View my booking/);
   assert.match(message.html,/BOOKING CONFIRMED/);
   assert.match(message.html,/No real payment was collected/);
   assert.match(message.text,/Advance received: ₹(?:700\.00|500\.00|1,909\.60|1909\.60)/);
   if(process.env.TEST_SMTP_FAIL==='yes'&&!failedMailSubjects.has(message.subject)){failedMailSubjects.add(message.subject);throw Object.assign(new Error('Fixture SMTP down'),{code:'ETIMEDOUT'});}
   return {accepted:[message.to.address]};
  },close(){}
 });
 const realFetch=globalThis.fetch,orders=new Map(),privateFiles=new Map();
 globalThis.fetch=async (url,options={})=>{
  const u=new URL(url);
  if(u.origin==='https://upload.imagekit.io'){
   assert.equal(options.headers.Authorization,'Basic '+Buffer.from(process.env.IMAGEKIT_PRIVATE_KEY+':').toString('base64'));
   assert.equal(options.body.get('isPrivateFile'),'true');
   assert.equal(options.body.get('folder'),'/find-your-artist-private-id-proofs');
   assert.equal(options.body.get('overwriteFile'),'false');
   const name=options.body.get('fileName'),payload=await options.body.get('file').text();
   assert.match(name,/^[a-f0-9-]{36}\.txt$/);
   assert.match(payload,/^[A-Za-z0-9+/]+={0,2}$/);
   assert.doesNotMatch(Buffer.from(payload,'base64').toString('utf8'),/%PDF|PRIVATE-FIXTURE|PNG/);
   const fileId=randomBytes(12).toString('hex'),url='https://ik.imagekit.io/fixture/find-your-artist-private-id-proofs/'+name;
   privateFiles.set(fileId,{url,payload});return Response.json({fileId,url,isPrivateFile:true});
  }
  if(u.origin==='https://ik.imagekit.io'){
   const record=[...privateFiles.values()].find(x=>x.url===u.origin+u.pathname);
   const t=u.searchParams.get('ik-t'),signature=u.searchParams.get('ik-s');
   assert.ok(Number(t)>Date.now()/1000);
   assert.equal(signature,sigSha1(process.env.IMAGEKIT_PRIVATE_KEY,u.pathname.replace('/fixture/','')+t));
   return record?new Response(record.payload,{headers:{'Content-Type':'text/plain'}}):new Response(null,{status:404});
  }
  if(u.origin==='https://api.imagekit.io'){
   assert.equal(options.method,'DELETE');const id=u.pathname.split('/').at(-1),existed=privateFiles.delete(id);
   return new Response(null,{status:existed?204:404});
  }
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
   assert.ok([25000,50000].includes(args.amount),'fixture permits the two policy refund amounts');
   return Response.json({id:'rfnd_'+refundId.slice(4),payment_id:refundId,status:'pending',currency:'INR',amount:args.amount,receipt:args.receipt});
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
   RAZORPAY_KEY_ID:K,RAZORPAY_KEY_SECRET:S,RAZORPAY_WEBHOOK_SECRET:W,TRUST_PROXY_HOPS:'1',
   ADMIN_EMAIL:'admin@example.test',ADMIN_PHONE:'+12025550100',ADMIN_PASSWORD:'FixturePassword!',
   IMAGEKIT_PRIVATE_KEY:'private_fixture_only',PARTNER_ID_DOCUMENT_KEY:'a1'.repeat(32),MAP_PROVIDER:'openfreemap',GMAIL_USER:'fixture@gmail.com',GMAIL_APP_PASSWORD:'abcdefghijklmnoq',GMAIL_TEST_CUSTOMER_EMAIL:'',RAZORPAY_MODE:'test',TEST_SMTP_FAIL:'yes'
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
  for(let i=0;i<480;i++){
   if(child.exitCode!=null)throw Error(logs);
   try{if((await fetch(origin+'/api/health')).ok)break;}catch{}
   if(i===479)throw Error('Server startup timeout: '+logs);
   await sleep(125);
  }
  let testClientNumber=0;
  const client=()=>{
   const clientIP='203.0.113.'+(++testClientNumber);
   let cookie='',csrf='';
   return async (p,body,method=body===undefined?'GET':'POST',extra={})=>{
    const res=await fetch(origin+p,{method,headers:{cookie,origin,'x-forwarded-for':clientIP,'content-type':'application/json','x-csrf-token':csrf,...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
    for(const value of res.headers.getSetCookie())cookie=value.split(';',1)[0];
    const mime=res.headers.get('content-type')||'';let data;
    if(/^(?:image\/|application\/pdf)/.test(mime))data=Buffer.from(await res.arrayBuffer());
    else{const content=await res.text();try{data=JSON.parse(content)}catch{data=content}}
    if(data.csrf)csrf=data.csrf;
    return {status:res.status,data,headers:res.headers};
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
  const manicureDescription='Hand care and a <b>polish</b> finish.';
  const profile={name:'Integration artist',email:'partner@example.test',phone:'+12025550101',password:'Eight123',category:'Nails',area:'Pune',radius:10,years:3,...location,
   days:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],services:[['Manicure',3500,3,'  '+manicureDescription+'  '],['Styling',2500],['Fixture provider rejection',10]],slots:[slot1,slot2],profilePhoto:null,portfolioPhotos:[]};
  const png=await require('sharp')({create:{width:16,height:12,channels:3,background:'#ffdde5'}}).png().toBuffer();
  const imageProof={type:'Driving licence',data:'data:image/png;base64,'+png.toString('base64')};
  const pdf=Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n% PRIVATE-FIXTURE\n%%EOF\n');
  const pdfProof={type:'Other identity document',data:'data:application/pdf;base64,'+pdf.toString('base64')};
  await fail(admin('/api/admin/partners',{...profile,idProof:{type:'Driving licence',data:'data:image/png;base64,'+Buffer.from('not an image').toString('base64')}}),422);
  await fail(admin('/api/admin/partners',{...profile,password:'1234567'}),400);
  const {id}=await must(admin('/api/admin/partners',{...profile,idProof:imageProof}));
  const serviceAdmin=()=>must(admin('/api/state?page=admin-partner-form&id='+id));
  const servicePublic=()=>must(guest('/api/state?page=artist&id='+id));
  const exposedServices=async read=>(await read()).artists.find(a=>a.id===id).services;
  const storedManicure=['Manicure',3500,3,manicureDescription];
  assert.deepEqual(await exposedServices(serviceAdmin),[storedManicure,['Styling',2500,1],['Fixture provider rejection',10,1]]);
  assert.deepEqual(await exposedServices(servicePublic),await exposedServices(serviceAdmin));
  const saveServices=(services)=>admin('/api/admin/partners/'+id,{...profile,password:'',services},'PUT');
  await fail(saveServices([['Manicure',3500,3,'x'.repeat(241)]]),400);
  await fail(saveServices([['Manicure',3500,3,'not\0text']]),400);
  await fail(saveServices([['Manicure',3500,3,7]]),400);
  assert.deepEqual((await exposedServices(serviceAdmin))[0],storedManicure);
  await must(saveServices([['Manicure',3500,3],['Styling',2500,1,'x'.repeat(240)],['Fixture provider rejection',10]]));
  assert.deepEqual((await exposedServices(servicePublic)).slice(0,2),[storedManicure,['Styling',2500,1,'x'.repeat(240)]]);
  await must(saveServices([['Manicure',3500,3],['Styling',2500,1,'   '],['Fixture provider rejection',10]]));
  assert.deepEqual((await exposedServices(serviceAdmin)).slice(0,2),[storedManicure,['Styling',2500,1]]);
  await must(partner('/api/auth/login',{identity:profile.email,password:profile.password}));
  const firstCustomer={name:'Customer one',email:'one@example.test',phone:'+12025550102',password:'Eight123'};
  await fail(a('/api/auth/register',{...firstCustomer,password:'1234567'}),400);
  await fail(a('/api/auth/register',{...firstCustomer,password:'é'.repeat(37)}),400);
  const {me:registered}=await must(a('/api/auth/register',firstCustomer));
  await must(b('/api/auth/register',{name:'Customer two',email:'two@example.test',phone:'+12025550103',password:pass}));
  await fail(admin('/api/admin/users/'+registered.id+'/password',{password:'1234567'}),400);
  await must(admin('/api/admin/users/'+registered.id+'/password',{password:'Reset123'}));
  await must(a('/api/state?page=login'));
  await fail(a('/api/auth/login',{identity:firstCustomer.email,password:firstCustomer.password}),401);
  await must(a('/api/auth/login',{identity:firstCustomer.email,password:'Reset123'}));
  await fail(a('/api/admin/categories',{name:'Customer category'}),403);
  const proofRoute='/api/admin/partners/'+id+'/id-proof';
  const proofEdit='/api/admin/partners/'+id;
  const proofState=()=>must(admin('/api/state?page=admin-partner-form&id='+id));
  const proofInfo=(await proofState()).artists[0].idProof;
  assert.equal(proofInfo.type,'Driving licence');assert.equal(proofInfo.mime,'image/png');
  assert.deepEqual(Object.keys(proofInfo).sort(),['mime','size','type','uploadedAt']);
  const view=await admin(proofRoute);
  assert.equal(view.status,200);assert.deepEqual(view.data,png);
  assert.match(view.headers.get('cache-control'),/no-store/);
  assert.match(view.headers.get('content-disposition'),/^inline/);
  await fail(guest(proofRoute),401);await fail(partner(proofRoute),403);await fail(a(proofRoute),403);
  await fail(admin(proofRoute,undefined,'GET',{'sec-fetch-site':'cross-site'}),403);
  for(const [client,scope] of [[guest,'artist'],[a,'artist'],[partner,'partner-profile'],[admin,'admin-partners'],[guest,'artists'],[admin,'index']]){
   const state=await must(client('/api/state?page='+scope+'&id='+id));
   assert.doesNotMatch(JSON.stringify(state),/idProof|identityProof|find-your-artist-private-id-proofs/);
  }
  await must(admin(proofEdit,{...profile,password:''},'PUT'));
  assert.deepEqual((await admin(proofRoute)).data,png,'ordinary edit preserves the proof');
  await fail(admin(proofEdit,{...profile,password:'',idProof:{type:'Driving licence',data:'data:application/pdf;base64,'+png.toString('base64')}},'PUT'),422);
  assert.deepEqual((await admin(proofRoute)).data,png,'invalid replacement keeps the original');
  await must(admin(proofEdit,{...profile,password:'',idProof:pdfProof},'PUT'));
  const pdfView=await admin(proofRoute);assert.equal(pdfView.status,200);assert.deepEqual(pdfView.data,pdf);
  assert.match(pdfView.headers.get('content-disposition'),/^attachment/);
  assert.equal((await proofState()).artists[0].idProof.mime,'application/pdf');
  await must(admin(proofEdit,{...profile,password:'',idProof:null},'PUT'));
  await fail(admin(proofRoute),404);
  assert.equal((await proofState()).artists[0].idProof,null);
  await must(admin(proofEdit,{...profile,password:'',idProof:imageProof},'PUT'));
  assert.deepEqual((await admin(proofRoute)).data,png);

  const partnerCode=(await must(partner('/api/state?page=partner-profile'))).artists[0].partnerCode;
  assert.match(partnerCode,/^FYAP-[0-9]{4,}$/);
  assert.equal((await must(partner('/api/state?page=partner-profile'))).artists[0].partnerLegacyCode,undefined);
  assert.match((await must(admin('/api/state?page=admin-partners'))).artists[0].partnerLegacyCode,/^FYA-P-[0-9A-F]{24}$/);
  assert.equal((await must(admin('/api/state?page=admin-partners'))).artists[0].partnerCode,partnerCode);
  assert.equal((await must(admin('/api/state?page=admin-partner-form&id='+id))).artists[0].partnerCode,partnerCode);
  for(const c of [guest,a,b,partner,admin]){
   for(const route of ['/api/state?page=artist&id='+id,'/api/state?page=artists','/api/nearby?lat=18.52&lng=73.85']){
    const card=(await must(c(route))).artists[0];
    assert.equal(card.partnerCode,undefined);assert.equal(card.partnerLegacyCode,undefined);assert.equal(card.partnerNumber,undefined);
   }
  }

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
  await fail(a('/api/bookings',{...body,services:['Manicure','Styling']}),400); // mixed formats rejected
  const multiBody={...body};delete multiBody.service;
  await fail(a('/api/bookings',{...multiBody,services:[]}),400);
  await fail(a('/api/bookings',{...multiBody,services:[{name:'Manicure',quantity:1},{name:'Manicure',quantity:2}]}),400);
  await fail(a('/api/bookings',{...multiBody,services:[{name:'Manicure',quantity:0}]}),400);
  await fail(a('/api/bookings',{...multiBody,services:[{name:'Manicure',quantity:1.5}]}),400);
  await fail(a('/api/bookings',{...multiBody,services:[{name:'Manicure',quantity:4}]}),422);
  await fail(a('/api/bookings',{...multiBody,services:[{name:'Styling',quantity:2}]}),422);
  await fail(a('/api/bookings',{...multiBody,services:[{name:'Unknown service',quantity:1}]}),422);
  assert.deepEqual((await must(admin('/api/state?page=admin-partner-form&id='+id))).artists[0].services[0],storedManicure);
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
  connection=await require('mongoose').createConnection(uri,{dbName:env.MONGODB_DB}).asPromise();
  assert.equal(await connection.db.collection('mailOutbox').countDocuments({bookingId}),0,'unpaid booking must not queue confirmation mail');
  await fail(owner(base+'/verify',{...payment,razorpay_signature:'0'.repeat(64)}),400);
  assert.equal(await connection.db.collection('mailOutbox').countDocuments({bookingId}),0,'forged callback must not queue confirmation mail');
  assert.equal((await must(owner(base+'/verify',payment))).status,'Confirmed');
  assert.ok((await must(owner(route))).confirmedSlots.some(s=>s.id===body.slotId));
  const raw=JSON.stringify({event:'payment.captured',payload:{payment:{entity:{id:payId,order_id:razorpay.order_id}}}});
  assert.equal((await fetch(origin+'/api/razorpay/webhook',{method:'POST',headers:{'content-type':'application/json','x-razorpay-signature':sig(W,raw)},body:raw})).status,200);
  assert.equal((await must(owner(base+'/verify',payment))).status,'Confirmed');
  const storedProof=(await connection.db.collection('partners').findOne({id})).identityProof;
  assert.match(storedProof.url,/find-your-artist-private-id-proofs/);
  assert.ok(storedProof.fileId);
  assert.doesNotMatch(JSON.stringify(storedProof),/data:image|PRIVATE-FIXTURE/);
  // Old clean portfolio originals remain visible for authorized maintenance only.
  const oldPortfolioPhoto={fileId:'fixture-legacy-portfolio',url:'https://ik.imagekit.io/fixture/find-your-artist/old.webp'},markedPortfolioPhoto={fileId:'fixture-marked-portfolio',url:'https://ik.imagekit.io/fixture/find-your-artist/marked.webp',watermarked:true};
  const partnerCollection=connection.db.collection('partners');
  const previousPortfolio=(await partnerCollection.findOne({id})).portfolioPhotos||[];
  await partnerCollection.updateOne({id},{$set:{portfolioPhotos:[oldPortfolioPhoto,markedPortfolioPhoto]}});
  try{
   for(const [visitor,scope] of [[guest,'artist'],[a,'artist'],[owner,'book'],[partner,'artist'],[admin,'artist']]){
    const card=(await must(visitor('/api/state?page='+scope+'&id='+id))).artists[0];
    assert.deepEqual(card.portfolioPhotos,[markedPortfolioPhoto.url]);
    assert.deepEqual(card.portfolioWatermarked,[markedPortfolioPhoto.url]);
    assert.doesNotMatch(JSON.stringify(card),/old\.webp/);
   }
   const nearCard=(await must(guest('/api/nearby?lat=18.52&lng=73.85'))).artists[0];
   assert.deepEqual(nearCard.portfolioPhotos,[markedPortfolioPhoto.url]);
   for(const [staff,scope] of [[partner,'partner-profile'],[admin,'admin-partner-form']]){
    const card=(await must(staff('/api/state?page='+scope+'&id='+id))).artists[0];
    assert.deepEqual(card.portfolioPhotos,[oldPortfolioPhoto.url,markedPortfolioPhoto.url]);
    assert.deepEqual(card.portfolioWatermarked,[markedPortfolioPhoto.url]);
   }
  }finally{await partnerCollection.updateOne({id},{$set:{portfolioPhotos:previousPortfolio}});}
  for(let i=0;i<30&&await connection.db.collection('identityProofCleanup').countDocuments({});i++)await sleep(100);
  assert.equal(await connection.db.collection('identityProofCleanup').countDocuments({}),0,'replaced proof cleanup must complete');
  const queue=connection.db.collection('mailOutbox');
  let job;
  for(let i=0;i<40;i++){job=await queue.findOne({bookingId});if(job?.status==='retry')break;await sleep(100);}
  assert.equal(job?.status,'retry','confirmed booking must survive the first SMTP failure');
  assert.equal(job.attempts,1,'duplicate verified callbacks must not retry until due');
  assert.equal(await queue.countDocuments({bookingId}),1);
  await queue.updateOne({_id:job._id},{$set:{nextAttemptAt:new Date(0)}});
  const retry=run(['--require',__filename,'server.js','mail-retry'],{TEST_SMTP_FAIL:'no'});
  assert.equal(await new Promise(resolve=>retry.on('exit',resolve)),0,logs);
  // The periodic worker may win the due-job lease before the manual CLI.
  // Either worker must send once; wait for the winning worker to finish.
  for(let i=0;i<80;i++){job=await queue.findOne({bookingId});if(job?.status==='sent')break;await sleep(125);}
  assert.equal(job.status,'sent');
  assert.equal(job.attempts,2);
  const receipt=await must(owner(base+'/receipt'));assert.match(receipt,/700\.00/);assert.match(receipt,/data:image\/webp;base64,/);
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
  await fail(partner(base+'/status',{status:'Cancelled',balanceReceived:true,reason:'Not authorized'}),403);
  await fail(partner(base+'/status',{status:'Confirmed',balanceReceived:true}),403);
  await fail(partner(base+'/cancel',{}),403);
  await fail(partner(base+'/approve-cancellation',{}),403);
  await fail(partner(base+'/refund',{reason:'Not authorized',amountPaise:100}),403);
  assert.equal((await must(owner('/api/state?page=booking&id='+bookingId))).orders.find(o=>o.id===bookingId).status,'Confirmed');
  await fail(partner(base+'/status',{status:'Completed'}),400);
  await fail(partner(base+'/status',{status:'Completed',balanceReceived:true}),409);
  const original=await ordersCol.findOne({id:bookingId});
  // Admin can override an order at any time, independently of payment and balance.
  await must(admin(base+'/status',{status:'Completed',reason:'Admin marked service done'}));
  let overridden=await ordersCol.findOne({id:bookingId});
  assert.equal(overridden.status,'Completed');assert.equal(overridden.balancePaidAt,undefined);
  assert.equal(overridden.paymentStatus,original.paymentStatus);
  assert.ok(overridden.statusChangedAt instanceof Date);
  await must(admin(base+'/status',{status:'Completed',reason:'Repeated action'}));
  assert.deepEqual((await ordersCol.findOne({id:bookingId})).statusChangedAt,overridden.statusChangedAt);
  await must(admin(base+'/status',{status:'Confirmed',reason:'Correcting service status'}));
  await must(admin(base+'/status',{status:'Cancelled',reason:'Admin cancelled appointment'}));
  overridden=await ordersCol.findOne({id:bookingId});
  assert.equal(overridden.status,'Cancelled');assert.equal(overridden.paymentStatus,original.paymentStatus);
  assert.equal(overridden.refundAmountPaise,original.refundAmountPaise);
  assert.equal(overridden.refundIntent,undefined);
  assert.ok((await must(owner(route))).slots.some(s=>s.id===slots[0].id),'manual cancellation must release appointment');
  const newHold=await must(stranger('/api/bookings',body));
  await fail(admin(base+'/status',{status:'Confirmed',reason:'Slot now in use'}),409);
  await must(stranger('/api/bookings/'+newHold.bookingId+'/abandon',{}));
  await must(admin(base+'/status',{status:'Confirmed',reason:'Reopen original appointment'}));
  assert.equal((await ordersCol.findOne({id:bookingId})).status,'Confirmed');
  assert.ok(!(await must(owner(route))).slots.some(s=>s.id===slots[0].id),'reactivated appointment must reserve slot');

  // Keeping Confirmed can reject a customer cancellation without a refund.
  await must(owner(base+'/cancel',{}));
  const firstRequest=await ordersCol.findOne({id:bookingId});
  assert.ok(firstRequest.cancelRequestedAt);
  await fail(owner(base+'/reject-cancellation',{reason:'Not authorized'}),403);
  await fail(partner(base+'/reject-cancellation',{reason:'Not authorized'}),403);
  assert.equal((await must(admin('/api/state?page=admin-orders&id='+bookingId))).orders.find(o=>o.id===bookingId).canRejectCancellation,true);
  await must(admin(base+'/status',{status:'Confirmed',reason:'Keep confirmed appointment'}));
  let rejected=await ordersCol.findOne({id:bookingId});
  assert.equal(rejected.status,'Confirmed');
  assert.equal(rejected.cancelRequestedAt,undefined);assert.equal(rejected.refundStatus,undefined);assert.equal(rejected.cancellationPolicy,undefined);
  assert.equal(rejected.refundIntent,undefined);assert.ok(rejected.cancelRejectedAt instanceof Date);
  await fail(admin(base+'/refund',{reason:'Stale cancellation request',amountPaise:25000,expectedCancelRequestedAt:firstRequest.cancelRequestedAt.toISOString()}),409);
  assert.equal((await ordersCol.findOne({id:bookingId})).refundIntent,undefined);
  // A new request may be reviewed independently, and the dedicated reject action
  // unblocks completion of a service that has started.
  await must(owner(base+'/cancel',{}));
  const started=new Date(Date.now()-60000),todayKey=dayNow;
  await ordersCol.updateOne({id:bookingId},{$set:{dateKey:todayKey,startAt:started,endAt:new Date(Date.now()+60000)}});
  await fail(partner(base+'/status',{status:'Completed',balanceReceived:true}),409);
  await must(admin(base+'/reject-cancellation',{reason:'Service is going ahead'}));
  await fail(admin(base+'/reject-cancellation',{reason:'No active request'}),409);
  const eligible=(await must(partner('/api/state?page=partner-order&id='+bookingId))).orders.find(o=>o.id===bookingId);
  assert.equal(eligible.canComplete,true);assert.equal(eligible.cancelRequested,false);
  await must(partner(base+'/status',{status:'Completed',balanceReceived:true}));
  let completed=(await must(owner('/api/state?page=booking&id='+bookingId))).orders.find(o=>o.id===bookingId);
  assert.equal(completed.status,'Completed');assert.equal(completed.balanceRemaining,0);
  assert.equal((await ordersCol.findOne({id:bookingId})).balancePaidSource,'partner-completion');
  // Reopening a mistaken partner completion clears its attached offline claim.
  await must(admin(base+'/status',{status:'Confirmed',reason:'Partner completed by mistake'}));
  let reopened=await ordersCol.findOne({id:bookingId});
  assert.equal(reopened.completedAt,undefined);assert.equal(reopened.balancePaidAt,undefined);
  assert.equal(reopened.balancePaidSource,undefined);assert.equal(reopened.paymentStatus,original.paymentStatus);
  assert.equal(reopened.razorpayPaymentId,original.razorpayPaymentId);
  assert.equal((await must(owner('/api/state?page=booking&id='+bookingId))).orders.find(o=>o.id===bookingId).balanceRemaining,(original.totalPaise-original.advancePaise)/100);
  // Historical partner completion claims can be recognized by their timestamps.
  await must(partner(base+'/status',{status:'Completed',balanceReceived:true}));
  await ordersCol.updateOne({id:bookingId},{$unset:{balancePaidSource:''}});
  await must(admin(base+'/status',{status:'Confirmed',reason:'Correct historical completion'}));
  assert.equal((await ordersCol.findOne({id:bookingId})).balancePaidAt,undefined);
  // An independent admin receipt is not undone by a status correction.
  await must(admin(base+'/status',{status:'Completed',reason:'Service marked complete'}));
  await must(admin(base+'/balance',{}));
  const separate=await ordersCol.findOne({id:bookingId});
  assert.equal(separate.balancePaidSource,'admin-recorded');
  await must(admin(base+'/status',{status:'Confirmed',reason:'Correct appointment status only'}));
  reopened=await ordersCol.findOne({id:bookingId});
  assert.deepEqual(reopened.balancePaidAt,separate.balancePaidAt);
  await must(partner(base+'/status',{status:'Completed',balanceReceived:true}));
  assert.equal((await ordersCol.findOne({id:bookingId})).balancePaidSource,'admin-recorded');
  const auditRows=await connection.db.collection('auditLogs').find({target:bookingId}).toArray();
  assert.ok(auditRows.some(x=>x.action.includes('Cleared partner completion balance claim')));
  assert.ok(auditRows.some(x=>x.action.includes('Rejected customer cancellation')));
  await ordersCol.updateOne({id:bookingId},{$set:{dateKey:date,startAt:original.startAt,endAt:original.endAt}});
  await must(owner(base+'/review',{rating:5,text:'Good service'}));await fail(owner(base+'/review',{rating:5,text:'Duplicate'}),409);
  const reviewDocs=connection.db.collection('reviews');
  const otherReview={id:'fixture-other',bookingId:'fixture-other-booking',artistId:'fixture-other-artist',artistName:'Other Artist',name:'Other Customer',rating:5,text:'Not this artist',hidden:false,createdAt:new Date()};
  const hiddenReview={...otherReview,id:'fixture-hidden',bookingId:'fixture-hidden-booking',artistId:id,text:'Hidden review',hidden:true};
  await reviewDocs.insertMany([otherReview,hiddenReview]);
  try{
   const ownReviews=(await must(partner('/api/state?page=partner-profile'))).reviews;
   assert.deepEqual(ownReviews.map(r=>r.text),['Good service']);
   assert.equal(ownReviews[0].artistId,id);
   assert.equal(Object.hasOwn(ownReviews[0],'userId'),false);
   assert.ok(!JSON.stringify(ownReviews).includes(body.phone));
   assert.equal((await must(owner('/api/state?page=partner-profile'))).reviews,undefined);
  }finally{await reviewDocs.deleteMany({id:{$in:['fixture-other','fixture-hidden']}});}
  const abandoned=await must(owner('/api/bookings',{...body,slotId:slots[1].id}));
  await fail(admin('/api/bookings/'+abandoned.bookingId+'/status',{status:'Confirmed',reason:'Unpaid checkout'}),404);
  const abandonPath='/api/bookings/'+abandoned.bookingId+'/abandon';
  await fail(stranger(abandonPath,{}),404);
  assert.deepEqual(await must(owner(abandonPath,{})),{checking:false,released:true});
  assert.ok((await must(owner(route))).slots.some(s=>s.id===slots[1].id),'closed unpaid checkout must immediately reopen the slot');
  const hold=await must(owner('/api/bookings',{...body,slotId:slots[1].id}));
  if(!connection)connection=await require('mongoose').createConnection(uri,{dbName:env.MONGODB_DB}).asPromise();
  await connection.db.collection('bookings').updateOne({id:hold.bookingId},{$set:{holdUntil:new Date(Date.now()-1000)}});
  assert.ok((await must(stranger(route))).slots.some(x=>x.id===slots[1].id),'expired hold still blocking');
  const signBooking=async (client,order)=>{const key=order.razorpay.order_id,pay=key.replace('order_','pay_');return must(client('/api/bookings/'+order.bookingId+'/verify',{razorpay_order_id:key,razorpay_payment_id:pay,razorpay_signature:sig(S,key+'|'+pay)}));};
  const dateIn=days=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+days*86400000));
  const partialDate=dateIn(4),partialRoute=route.replace('date='+date,'date='+partialDate);
  const next=await must(stranger('/api/bookings',{...body,date:partialDate,slotId:slots[1].id,service:'Styling'}));
  assert.equal(next.razorpay.currency,'INR');
  await signBooking(stranger,next);
  const nextPath='/api/bookings/'+next.bookingId;
  const partialRequest=await must(stranger(nextPath+'/cancel',{}));
  assert.deepEqual([partialRequest.cancellationPolicy.version,partialRequest.cancellationPolicy.percent,partialRequest.cancellationPolicy.amountPaise],['appointment-v2',50,25000]);
  const waiting=(await must(stranger('/api/state?page=bookings'))).orders.find(x=>x.id===next.bookingId);
  assert.equal(waiting.status,'Confirmed');assert.equal(waiting.cancelRequested,true);assert.equal(waiting.cancellationPolicy.percent,50);
  await fail(admin(nextPath+'/approve-cancellation',{}),409);
  await fail(admin(nextPath+'/refund',{reason:'Wrong cancellation amount',amountPaise:50000}),422);
  await fail(admin(nextPath+'/refund',{reason:'Wrong cancellation amount',amountPaise:100}),422);
  assert.equal((await must(admin(nextPath+'/refund',{reason:'Reviewed customer request',amountPaise:25000}))).status,'Cancelled');
  await fail(admin(nextPath+'/status',{status:'Confirmed',reason:'Cannot reopen refund'}),409);
  const refundStarted=await ordersCol.findOne({id:next.bookingId});
  await fail(admin(nextPath+'/reject-cancellation',{reason:'Cannot reject an initiated refund'}),409);
  assert.deepEqual((await ordersCol.findOne({id:next.bookingId})).refundIntent,refundStarted.refundIntent);
  assert.ok((await must(owner(partialRoute))).slots.some(s=>s.id===slots[1].id));
  const full=await must(stranger('/api/bookings',{...body,date:dateIn(10),slotId:slots[1].id,service:'Styling'}));
  await signBooking(stranger,full);
  const fullPath='/api/bookings/'+full.bookingId;
  assert.equal((await must(stranger('/api/state?page=booking&id='+full.bookingId))).orders[0].cancellationEstimate.percent,100);
  const fullRequest=await must(stranger(fullPath+'/cancel',{}));
  assert.equal(fullRequest.cancellationPolicy.percent,100);
  // Preserve the request's snapshot even if the underlying appointment date
  // changes; payment eligibility is not recalculated during staff review.
  await ordersCol.updateOne({id:full.bookingId},{$set:{startAt:new Date(Date.now()+86400000)}});
  assert.equal((await must(admin('/api/state?page=admin-orders&id='+full.bookingId))).orders[0].cancellationPolicy.percent,100);
  await fail(admin(fullPath+'/refund',{reason:'Wrong cancellation entitlement',amountPaise:25000}),422);
  assert.equal((await must(admin(fullPath+'/refund',{reason:'Reviewed full customer refund',amountPaise:50000}))).status,'Cancelled');
  assert.equal((await ordersCol.findOne({id:full.bookingId})).refundIntent.amountPaise,50000);
  const aged=await must(stranger('/api/bookings',{...body,date:dateIn(1),slotId:slots[1].id,service:'Styling'}));
  await signBooking(stranger,aged);
  const agedPath='/api/bookings/'+aged.bookingId;
  await ordersCol.updateOne({id:aged.bookingId},{$set:{confirmedAt:new Date(Date.now()-8*86400000)}});
  const noRefundRequest=await must(stranger(agedPath+'/cancel',{}));
  assert.equal(noRefundRequest.cancellationPolicy.percent,0);
  await fail(admin(agedPath+'/refund',{reason:'No refund due',amountPaise:100}),409);
  await fail(stranger(agedPath+'/approve-cancellation',{}),403);
  assert.equal((await must(stranger('/api/state?page=bookings'))).orders.find(x=>x.id===aged.bookingId).status,'Confirmed');
  await must(admin(agedPath+'/status',{status:'Cancelled',reason:'Manually cancel aged request'}));
  assert.equal((await ordersCol.findOne({id:aged.bookingId})).refundStatus,'review');
  await fail(admin(agedPath+'/approve-cancellation',{expectedCancelRequestedAt:'2020-01-01T00:00:00.000Z'}),409);
  await must(admin(agedPath+'/approve-cancellation',{expectedCancelRequestedAt:noRefundRequest.cancellationPolicy.requestedAt}));
  assert.equal((await ordersCol.findOne({id:aged.bookingId})).refundStatus,'Not due');
  assert.equal((await must(stranger('/api/state?page=bookings'))).orders.find(x=>x.id===aged.bookingId).status,'Cancelled');

  // Multi-service booking: unit prices come exclusively from stored service prices;
  // surcharge is counted once and 20% advance is rounded in integer paise.
  const updatedProfile={...profile,password:'',slots:[{...slot1,id:slots[0].id},{...slot2,id:slots[1].id,surcharge:47.99}]};
  await must(admin('/api/admin/partners/'+id,updatedProfile,'PUT'));
  const multi=await must(owner('/api/bookings',{...multiBody,slotId:slots[1].id,services:[{name:'Manicure',quantity:2,price:1},{name:'Styling',quantity:1}]}));
  assert.equal(multi.razorpay.amount,190960);
  await signBooking(owner,multi);
  for(const [client,scope] of [[owner,'booking'],[partner,'partner-order'],[admin,'admin-orders'],[admin,'admin-dashboard']]){
   const o=(await must(client('/api/state?page='+scope+'&id='+multi.bookingId))).orders.find(x=>x.id===multi.bookingId);
   assert.deepEqual(o.items,[{name:'Manicure',quantity:2,price:3500,unitPrice:3500,lineTotal:7000},{name:'Styling',quantity:1,price:2500,unitPrice:2500,lineTotal:2500}]);
   assert.equal(o.itemCount,3);assert.equal(o.total,9547.99);assert.equal(o.advancePaid,1909.60);assert.equal(o.balanceRemaining,7638.39);assert.equal(o.surcharge,47.99);
   assert.match(o.service,/Manicure × 2, Styling × 1/);
  }
  const multiReceipt=await must(owner('/api/bookings/'+multi.bookingId+'/receipt'));
  assert.match(multiReceipt,/2 × INR 3500\.00 = INR 7000\.00/);assert.match(multiReceipt,/Slot surcharge/);
  const legacy=(await must(owner('/api/state?page=booking&id='+bookingId))).orders.find(x=>x.id===bookingId);
  assert.equal(legacy.items[0].quantity,1);
  // A later admin price/limit edit cannot change purchase snapshots.
  await must(admin('/api/admin/partners/'+id,{...updatedProfile,services:[['Manicure',4500,1],['Styling',3000,1],['Fixture provider rejection',10]]},'PUT'));
  assert.equal((await must(owner('/api/state?page=booking&id='+multi.bookingId))).orders.find(x=>x.id===multi.bookingId).total,9547.99);

  // All category consumers must retain creation order, including alphabetically earlier additions.
  const categoryNames=async (client,scope)=>(await must(client('/api/state?page='+scope+'&id='+id))).categories.map(c=>c.name);
  const initialCategories=await categoryNames(admin,'admin-categories');
  assert.deepEqual(initialCategories,['Makeup','Mehndi','Nails','Hair']);
  await must(admin('/api/admin/categories',{name:'Z Spa'}));
  await must(admin('/api/admin/categories',{name:'A Spa'}));
  const appended=[...initialCategories,'Z Spa','A Spa'];
  for(const [client,scope] of [[admin,'admin-categories'],[admin,'admin-partner-form'],[guest,'index'],[guest,'artists']])
   assert.deepEqual(await categoryNames(client,scope),appended,scope);
  await must(admin('/api/admin/categories/Z%20Spa',{visible:false},'PATCH'));
  assert.deepEqual(await categoryNames(admin,'admin-categories'),appended);
  assert.deepEqual(await categoryNames(guest,'index'),[...initialCategories,'A Spa']);
  await must(admin('/api/admin/categories/Z%20Spa',{visible:true},'PATCH'));
  assert.deepEqual(await categoryNames(guest,'index'),appended);
  await must(admin('/api/admin/categories/Z%20Spa',{},'DELETE'));
  await must(admin('/api/admin/categories',{name:'z spa'}));
  assert.deepEqual(await categoryNames(guest,'index'),[...initialCategories,'A Spa','Z Spa']);
  await must(admin('/api/admin/categories/Z%20Spa',{},'DELETE'));
  await must(admin('/api/admin/categories/A%20Spa',{},'DELETE'));

  // Category deletion must hide the catalog AND retain historical bookings, even for default categories.
  const catPath='/api/admin/categories/Nails';
  await fail(guest(catPath,{},'DELETE'),401);
  await fail(partner(catPath,{},'DELETE'),403);
  await fail(owner(catPath,{},'DELETE'),403);
  await fail(admin(catPath,{},'DELETE',{'x-csrf-token':''}),403);
  await must(admin('/api/admin/categories',{name:'Spa & Wellness'}));
  await fail(admin('/api/admin/categories',{name:'spa & wellness'}),409);
  assert.ok((await landing()).categories.some(c=>c.name==='Spa & Wellness'));
  await must(admin('/api/admin/categories/Spa%20%26%20Wellness',{},'DELETE'));
  assert.ok(!(await landing()).categories.some(c=>c.name==='Spa & Wellness'));
  assert.ok((await must(guest('/api/state?page=artists'))).artists.some(x=>x.id===id));
  await must(admin(catPath,{},'DELETE'));
  await fail(admin(catPath,{},'DELETE'),404);
  await fail(admin(catPath,{visible:true},'PATCH'),404);
  for(const scope of ['index','artists','admin-categories','admin-partner-form']){
   const state=await must((scope.startsWith('admin')?admin:guest)('/api/state?page='+scope+'&id='+id));
   assert.ok(!state.categories.some(c=>c.name==='Nails'),scope);
  }
  assert.ok(!(await must(guest('/api/state?page=artists'))).artists.some(x=>x.id===id));
  assert.ok(!(await must(guest('/api/nearby?lat=18.52&lng=73.85'))).artists.some(x=>x.id===id));
  assert.equal((await must(owner(upcoming))).reason,'unavailable');
  await fail(owner('/api/bookings',body),422);
  const preserved=(await must(owner('/api/state?page=booking&id='+multi.bookingId))).orders.find(x=>x.id===multi.bookingId);
  assert.equal(preserved.status,'Confirmed');assert.equal(preserved.total,9547.99);
  assert.match(await must(owner('/api/bookings/'+multi.bookingId+'/receipt')),/2 × INR 3500/);
  assert.equal((await must(partner('/api/state?page=partner-profile'))).artists[0].category,'Nails');
  await fail(admin('/api/admin/partners',{...profile,email:'new@example.test',phone:'+12025550105'}),422);
  await must(admin('/api/admin/partners/'+id,updatedProfile,'PUT')); // allow an existing artist edit without reassigning
  await must(admin('/api/admin/categories',{name:'nails'})); // restore exact original name
  assert.ok((await landing()).categories.some(c=>c.name==='Nails'));
  assert.ok((await must(guest('/api/state?page=artists'))).artists.some(x=>x.id===id));
  await must(admin('/api/admin/categories',{name:'spa & wellness'}));
  assert.ok((await landing()).categories.some(c=>c.name==='Spa & Wellness'));
  await must(admin('/api/admin/categories/Spa%20%26%20Wellness',{},'DELETE'));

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
    await p.goto(origin+'/admin-categories.html');
    const row=p.getByRole('row').filter({hasText:'Nails'});
    await row.getByRole('button',{name:'Delete',exact:true}).waitFor();
    p.once('dialog',d=>d.dismiss());await row.getByRole('button',{name:'Delete',exact:true}).click();
    assert.equal(await row.count(),1);
    p.once('dialog',d=>d.accept());await row.getByRole('button',{name:'Delete',exact:true}).click();
    await row.waitFor({state:'detached'});
    await p.getByText('Category deleted.',{exact:true}).waitFor();
    await p.goto(origin+'/admin-partner-form.html?id='+id);
    await p.locator('[name=category]').waitFor();
    await p.getByRole('heading',{name:'Identity proof'}).waitFor();
    const viewLink=p.getByRole('link',{name:'View document'});
    assert.equal(await viewLink.getAttribute('href'),proofRoute);
    assert.equal((await p.request.get(origin+proofRoute)).status(),200);
    await p.locator('[name=idProofType]').selectOption('Other identity document');
    await p.locator('[name=idProofFile]').setInputFiles({name:'test-proof.pdf',mimeType:'application/pdf',buffer:pdf});
    await p.getByText('Document selected. Save the partner to upload it securely.').waitFor();
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'ID proof must not overflow mobile');

    assert.equal(await p.locator('[name=category]').inputValue(),'Nails');
    assert.match(await p.locator('[name=category] option:checked').textContent(),/deleted/);
    await p.goto(origin+'/admin-categories.html');
    await p.getByLabel('New category').fill('nails');
    await p.getByRole('button',{name:'Add category'}).click();
    await row.getByRole('button',{name:'Delete',exact:true}).waitFor();
    await p.getByText('Category added.',{exact:true}).waitFor();
    assert.equal(await p.locator('tbody tr').last().locator('td').first().textContent(),'Nails');
    await p.getByLabel('New category').fill('Aardvark Spa');
    await p.getByRole('button',{name:'Add category'}).click();
    await p.getByRole('row').filter({hasText:'Aardvark Spa'}).waitFor();
    assert.equal(await p.locator('tbody tr').last().locator('td').first().textContent(),'Aardvark Spa');
    await p.goto(origin+'/index.html');
    await p.getByRole('link',{name:/Aardvark Spa/}).waitFor();
    assert.match(await p.locator('.category-grid > *').last().textContent(),/Aardvark Spa/);
    await p.goto(origin+'/admin-categories.html');
    await row.getByRole('button',{name:'Delete',exact:true}).waitFor();
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await p.setViewportSize({width:1280,height:850});
    await row.getByRole('button',{name:'Delete',exact:true}).waitFor();
    await row.getByRole('button',{name:'Hide',exact:true}).click();
    await row.getByRole('button',{name:'Show',exact:true}).waitFor();
    await row.getByRole('button',{name:'Show',exact:true}).click();
    await row.getByRole('button',{name:'Hide',exact:true}).waitFor();
   }finally{await browser.close();}
  }
  await must(partner('/api/partner/leave',{days:[date]},'PATCH'));
  const leave=await must(owner(route));
  assert.equal(leave.slots.length,0);assert.equal(leave.reason,'leave');
  open=await must(owner(upcoming));assert.ok(!open.dates.some(d=>d.date===date));
  assert.equal((await must(owner('/api/state'))).orders.find(o=>o.id===bookingId).status,'Completed');
  await must(admin('/api/admin/partners/'+id+'/ban',{banned:true}));
  assert.equal((await must(guest('/api/nearby?lat=18.52&lng=73.85&pin=411038'))).artists.length,0);
  await must(admin('/api/admin/categories/Hair',{},'DELETE'));
  const beforeRestart=await categoryNames(admin,'admin-categories');
  const stopped=new Promise(resolve=>child.once('exit',resolve));child.kill('SIGTERM');await stopped;
  child=run(['--require',__filename,'server.js']);
  for(let i=0;i<480;i++){
   if(child.exitCode!=null)throw Error(logs);
   try{if((await fetch(origin+'/api/health')).ok)break}catch{}
   if(i===479)throw Error('Server restart timeout: '+logs);
   await sleep(125);
  }
  assert.ok(!(await landing()).categories.some(c=>c.name==='Hair'),'deleted default must not reappear on restart');
  assert.deepEqual(await categoryNames(admin,'admin-categories'),beforeRestart);
  await must(admin('/api/admin/categories',{name:'Hair'}));
  assert.ok((await landing()).categories.some(c=>c.name==='Hair'));
  console.log('PASS: private ImageKit upload/retrieval, role restrictions, file validation, document replacement/removal, public-state privacy and cleanup.');
  console.log('PASS: category add, hide/show, delete, restore, booking preservation, role access, catalog invalidation and restart persistence.');
  console.log('PASS: real replica-set app, static UI, roles and CSRF, Pune radius, concurrent holds, multi-service selection, quantity limits and snapshot validation, open dates, verified webhook/callback replay, receipt and contact privacy, cache invalidation and scoped state, status transitions, balance, review, hold expiry, leave, ban, Gmail queue redirection/retry, and a redacted provider 502 that releases the hold.');
 }catch(e){console.error(logs);throw e}
 finally{
  if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(r=>child.once('exit',r)),sleep(2500)]);if(child.exitCode===null)child.kill('SIGKILL')}
  if(connection)await connection.close();
  if(replica)await replica.stop();
 }
}
