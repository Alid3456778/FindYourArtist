'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),{createHmac}=require('node:crypto');
const {readFileSync}=require('node:fs'),{join}=require('node:path'),vm=require('node:vm');
const source=readFileSync(process.argv[2]||join(__dirname,'../server.js'),'utf8');
const from=source.indexOf('// Razorpay Standard Checkout:'),to=source.indexOf('// End Razorpay module',from);
assert.ok(from>=0&&to>from,'Missing integrated payment module');
const {installPayments,validateRazorpayConfig,createRazorpayGateway}=vm.runInThisContext(
 '(function(require){'+source.slice(from,to)+'\nreturn {installPayments,validateRazorpayConfig,createRazorpayGateway};})')(require);
const testEnv={RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_fixture',RAZORPAY_KEY_SECRET:'fakeTestSecret',RAZORPAY_WEBHOOK_SECRET:'fakeTestWebhook'};
const liveFixture={...testEnv,RAZORPAY_MODE:'live',RAZORPAY_KEY_ID:'rzp_live_fixture',APP_ORIGIN:'https://findyourartist.example'};
const sign=(key,body)=>createHmac('sha256',key).update(body).digest('hex');

test('startup checks payment mode and complete credentials without network calls',()=>{
 assert.equal(validateRazorpayConfig({}).enabled,false);
 assert.equal(validateRazorpayConfig(testEnv).mode,'test');
 assert.equal(validateRazorpayConfig(liveFixture).mode,'live');
 assert.throws(()=>validateRazorpayConfig({...testEnv,RAZORPAY_MODE:'staging'}),/must be test or live/);
 assert.throws(()=>validateRazorpayConfig({...testEnv,RAZORPAY_MODE:'live'}),/must match/);
 assert.throws(()=>validateRazorpayConfig({...liveFixture,RAZORPAY_MODE:undefined}),/must match/);
 assert.throws(()=>validateRazorpayConfig({...testEnv,RAZORPAY_WEBHOOK_SECRET:''}),/together/);
 assert.throws(()=>validateRazorpayConfig({RAZORPAY_MODE:'live'}),/together/);
 assert.throws(()=>validateRazorpayConfig({...liveFixture,APP_ORIGIN:'http://findyourartist.example'}),/public HTTPS/);
 assert.throws(()=>validateRazorpayConfig({...liveFixture,APP_ORIGIN:'https://localhost'}),/public HTTPS/);
});
test('rotated webhook secret permits a valid retried payload only',()=>{
 let calls=0;
 const gateway=createRazorpayGateway({...testEnv,RAZORPAY_PREVIOUS_WEBHOOK_SECRET:'fakeOldWebhook'},async()=>{calls++;throw Error('Unexpected network');});
 const raw=Buffer.from('{"event":"payment.captured"}');
 const oldSignature=sign('fakeOldWebhook',raw);
 assert.equal(gateway.parseWebhook(raw,oldSignature).event,'payment.captured');
 assert.throws(()=>gateway.parseWebhook(Buffer.from('{}'),oldSignature),/Invalid payment webhook/);
 assert.equal(calls,0);
});

test('owner can reconcile authorized and captured states; confirmation callback is transactional and not duplicated',async()=>{
 const routes=new Map(),states=new Map(),dbColl={
  async findOne(q){const v=[...states.values()].find(o=>matches(o,q));return v&&structuredClone(v);},
  async updateOne(q,u){const v=[...states.values()].find(o=>matches(o,q));if(!v)return {modifiedCount:0};Object.assign(v,structuredClone(u.$set));for(const k in u.$unset)delete v[k];return {modifiedCount:1};}
 };
 function matches(b,q){
  return Object.entries(q).every(([k,v])=>k==='$or'?v.some(x=>matches(b,x)):
   v?.$exists!==undefined?(k in b)===v.$exists:v?.$lt?b[k]<v.$lt:b[k]===v);
 }
 const booking={id:'FYA-12444556',userId:'owner',razorpayOrderId:'order_fixture',razorpayMode:'test',status:'Pending',
  advancePaise:50000,startAt:new Date(Date.now()+3600000),holdUntil:new Date(Date.now()+600000)};
 states.set(booking.id,booking);
 const historical={...booking,id:'FYA-12444557',razorpayOrderId:'order_historic',razorpayMode:'live'};
 states.set(historical.id,historical);
 let calls=0,commits=0,dispatched=0,inTx=false,state='authorized';
 const provider=()=>({id:'pay_fixture',order_id:'order_fixture',currency:'INR',amount:50000,captured:state==='captured',status:state,amount_refunded:0});
 const fakeFetch=async(url,opts)=>{
  assert.equal(opts.method,'GET');calls++;
  const p=new URL(url).pathname;
  if(p==='/v1/orders/order_fixture/payments')return Response.json({items:[provider()]});
  if(p==='/v1/payments/pay_fixture')return Response.json(provider());
  assert.fail('Unexpected provider pathname: '+p);
 };
 const app={post:(p,...f)=>routes.set(p,f.at(-1))};
 const service=installPayments(app,{db:{collection:()=>dbColl},auth:()=>()=>{},csrf:()=>{},express:{raw:()=>{}},
  ENV:testEnv,fetchImpl:fakeFetch,ensure:(c,status,message)=>{if(!c)throw Object.assign(Error(message),{status});},
  tx:async f=>{inTx=true;try{return await f('mock-session');}finally{inTx=false;}},
  holdAvailable:async()=>true,lockHold:async()=>false,releaseHold:async()=>{},
  onConfirmed:async(o,session)=>{assert.equal(inTx,true);assert.equal(session,'mock-session');assert.equal(o.status,'Confirmed');commits++;},
  afterConfirmed:async()=>{assert.equal(inTx,false);dispatched++;}
 });
 service.mountRoutes();
 assert.equal(service.paymentsMode,'test');
 function call(p,id=booking.id,person='owner',body={}){
  const req={params:{id},me:{id:person},body};
  return new Promise((resolve,reject)=>{const res={http:200,status(k){this.http=k;return this;},json(out){resolve([this.http,out]);}};routes.get(p)(req,res,reject);});
 }
 const status='/api/bookings/:id/payment-status';
 await assert.rejects(call(status,booking.id,'other'),{status:404});
 await assert.rejects(call(status,historical.id),{status:409});
 assert.equal(calls,0);
 assert.equal((await call(status))[0],202);assert.equal(calls,1);
 state='captured';
 assert.equal((await call(status))[0],202);assert.equal(calls,1,'Immediate retry uses the persisted lookup lease');
 booking.paymentCheckedAt=new Date(Date.now()-6000);
 assert.equal((await call(status))[1].status,'Confirmed');
 assert.equal(calls,3);assert.equal(commits,1);assert.equal(dispatched,1);
 assert.equal((await call(status))[1].status,'Confirmed');assert.equal(calls,3);
 const verify={razorpay_order_id:booking.razorpayOrderId,razorpay_payment_id:'pay_fixture',
  razorpay_signature:sign(testEnv.RAZORPAY_KEY_SECRET,booking.razorpayOrderId+'|pay_fixture')};
 assert.equal((await call('/api/bookings/:id/verify',booking.id,'owner',verify))[1].status,'Confirmed');
 assert.equal(commits,1,'Duplicate capture must not enqueue a second mail');
});

test('provider rejection and inconsistent order replies expose a safe category only',async()=>{
 const statusCase=(http,payload)=>createRazorpayGateway(testEnv,async()=>Response.json(payload,{status:http}));
 await assert.rejects(statusCase(401,{error:{description:'Auth failed with fixture-secret'}}).createOrder(100,'fya-fixture'),e=>e.status===502&&e.publicCode==='RAZORPAY_AUTH'&&e.providerStatus===401&&!e.message.includes('fixture-secret'));
 await assert.rejects(statusCase(400,{error:{field:'receipt',description:'Receipt must be unique'}}).createOrder(100,'fya-fixture'),e=>e.publicCode==='RAZORPAY_RECEIPT');
 await assert.rejects(statusCase(400,{error:{field:'amount'}}).createOrder(100,'fya-fixture'),e=>e.publicCode==='RAZORPAY_AMOUNT');
 await assert.rejects(statusCase(200,{id:'order_fixture',currency:'INR',receipt:'different',amount:100}).createOrder(100,'fya-fixture'),e=>e.publicCode==='RAZORPAY_ORDER_MISMATCH');
});

test('credential check recognizes Razorpay documented HTTP 400 invalid key wording',async()=>{
 const gateway=createRazorpayGateway(testEnv,async(url,opts)=>{
  assert.equal(url,'https://api.razorpay.com/v1/orders?count=1');
  assert.equal(opts.method,'GET');
  assert.equal(opts.headers['Content-Type'],undefined);
  return Response.json({error:{description:'The api key provided is invalid',metadata:{secret:'never-log-fixture'}}},{status:400});
 });
 await assert.rejects(gateway.verifyAccount(),e=>e.publicCode==='RAZORPAY_AUTH'&&e.providerStatus===400&&e.operation==='check_credentials'&&!e.message.includes('never-log-fixture'));
});
