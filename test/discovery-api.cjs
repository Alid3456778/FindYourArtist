'use strict';
// Local replica set + fixture Razorpay only. Public price label must never
// influence charged amounts; only baked portfolio images are public.
const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),{randomBytes}=require('node:crypto'),{setTimeout:sleep}=require('node:timers/promises'),path=require('node:path');
(async()=>{
 let replica,connection,child,logs='';
 try{
  const uri=(replica=await require('mongodb-memory-server').MongoMemoryReplSet.create({replSet:{count:1,args:['--nounixsocket','--setParameter','diagnosticDataCollectionEnabled=false']}})).getUri();
  const port=Number(process.env.TEST_DISCOVERY_PORT||34191),origin='http://127.0.0.1:'+port,dbName='fya_discovery_'+randomBytes(6).toString('hex'),pass='FixturePassword!';
  const env={...process.env,NODE_ENV:'test',PORT:String(port),APP_ORIGIN:origin,MONGODB_URI:uri,MONGODB_DB:dbName,
   ADMIN_EMAIL:'admin@example.test',ADMIN_PHONE:'+12025550200',ADMIN_PASSWORD:pass,RAZORPAY_KEY_ID:'rzp_test_discovery',RAZORPAY_KEY_SECRET:'fixture',RAZORPAY_WEBHOOK_SECRET:'fixture_webhook',RAZORPAY_MODE:'test',
   GMAIL_USER:'',GMAIL_APP_PASSWORD:'',IMAGEKIT_PRIVATE_KEY:'',PARTNER_ID_DOCUMENT_KEY:'',MAP_PROVIDER:'off',TRUST_PROXY_HOPS:'1'};
  const run=args=>{
   const p=spawn(process.execPath,args,{cwd:path.resolve(__dirname,'..'),env,stdio:['ignore','pipe','pipe']});
   p.stdout.on('data',x=>logs+=x);p.stderr.on('data',x=>logs+=x);return p;
  };
  assert.equal(await new Promise(resolve=>run(['server.js','create-admin']).on('exit',resolve)),0,logs);
  child=run(['--require',path.resolve(__dirname,'api.cjs'),'server.js']);
  for(let i=0;i<120;i++){
   if(child.exitCode!=null)throw Error(logs);
   try{if((await fetch(origin+'/api/health')).ok)break;}catch{}
   if(i===119)throw Error('Server startup timeout: '+logs);
   await sleep(125);
  }
  let ip=0;
  const client=()=>{
   let cookie='',csrf='';const address='203.0.113.'+(++ip);
   return async (route,body,method=body===undefined?'GET':'POST')=>{
    const r=await fetch(origin+route,{method,headers:{cookie,origin,'x-forwarded-for':address,'x-csrf-token':csrf,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    for(const value of r.headers.getSetCookie())cookie=value.split(';',1)[0];
    const data=await r.json();if(data.csrf)csrf=data.csrf;return {status:r.status,data};
   };
  };
  const must=async p=>{const r=await p;assert.ok(r.status>=200&&r.status<300,JSON.stringify(r));return r.data};
  const fail=async(p,status)=>{const r=await p;assert.equal(r.status,status,JSON.stringify(r));};
  const admin=client(),guest=client(),customer=client();
  for(const c of [admin,guest,customer])await must(c('/api/state'));
  await must(admin('/api/auth/login',{identity:env.ADMIN_EMAIL,password:pass}));
  const account={name:'Discovery fixture',email:'customer@example.test',phone:'+12025550201',password:pass};
  await must(customer('/api/auth/register',account));
  const location={lat:18.5204,lng:73.8567};
  const profile={name:'Portfolio fixture',email:'partner@example.test',phone:'+12025550203',password:pass,category:'Nails',area:'Pune',radius:10,years:3,...location,
   days:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],services:[['Manicure',1000,3],['Styling',2000,1]],slots:[{id:'slot-a',start:'11:00',end:'13:00',period:'Morning'}]};
  for(const displayPrice of [{mode:'range',min:900,max:100},{mode:'starting',min:-1},{mode:'starting',min:1.001},{mode:'starting',min:'450'},{mode:'range',min:100},{mode:'starting',min:100,max:200}]){
   await fail(admin('/api/admin/partners',{...profile,displayPrice}),400);
  }
  const {id}=await must(admin('/api/admin/partners',{...profile,displayPrice:{mode:'range',min:9000,max:15000.75}}));
  const edit='/api/admin/partners/'+id;
  const read=async route=>(await must(guest(route))).artists.find(a=>a.id===id);
  assert.deepEqual((await read('/api/state?page=artists')).displayPrice,{mode:'range',min:9000,max:15000.75});
  assert.deepEqual((await read('/api/state?page=artist&id='+id)).services,profile.services);
  await must(admin(edit,{...profile,password:undefined},'PUT')); // omitted config preserves
  assert.deepEqual((await read('/api/state?page=artists')).displayPrice,{mode:'range',min:9000,max:15000.75});
  await must(admin(edit,{...profile,password:undefined,displayPrice:{mode:'starting',min:9500}},'PUT'));
  assert.deepEqual((await read('/api/state?page=artists')).displayPrice,{mode:'starting',min:9500});
  await must(admin(edit,{...profile,password:undefined,displayPrice:null},'PUT'));
  assert.equal((await read('/api/state?page=artists')).displayPrice,null);
  await must(admin(edit,{...profile,password:undefined,displayPrice:{mode:'starting',min:9000}},'PUT'));
  connection=await require('mongoose').createConnection(uri,{dbName}).asPromise();
  const legacy='https://ik.imagekit.io/fixture/legacy.webp',marked='https://ik.imagekit.io/fixture/marked.webp';
  await connection.db.collection('partners').updateOne({id},{$set:{portfolioPhotos:[{fileId:'1',url:legacy},{fileId:'2',url:marked,watermarked:true}]}});
  await must(admin(edit+'/featured',{featured:true},'PATCH')); // invalidates catalog
  for(const route of ['/api/state?page=index','/api/state?page=artists','/api/state?page=artist&id='+id,'/api/nearby?lat=18.5204&lng=73.8567']){
   const card=await read(route);
   assert.deepEqual(card.portfolioPhotos,[marked]);
   assert.deepEqual(card.portfolioWatermarked,[marked]);
   assert.deepEqual(card.displayPrice,{mode:'starting',min:9000});
   assert.equal(card.email,undefined);assert.equal(card.phone,undefined);assert.equal(card.lat,undefined);
  }
  const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+2*86400000));
  const booked=await must(customer('/api/bookings',{artistId:id,date,slotId:'slot-a',service:'Manicure',address:'Fixture Lane, Pune',pin:'411038',...location,phone:account.phone}));
  assert.equal(booked.razorpay.amount,20000,'20% of actual 1000 service price, not 9000 advertised price');
  console.log('PASS: price validation, saved range/starting/automatic, previous display value retained on omitted updates, catalog and nearby marked photos only, cache invalidation, and unchanged actual checkout price.');
 }finally{
  if(child){child.kill();await new Promise(resolve=>child.once('exit',resolve));}
  if(connection){await connection.dropDatabase();await connection.close();}
  if(replica)await replica.stop();
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
