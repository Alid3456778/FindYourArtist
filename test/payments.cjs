'use strict';
const assert=require('node:assert/strict'), {createHmac}=require('node:crypto'), {readFileSync}=require('node:fs'), vm=require('node:vm');
const {join}=require('node:path');
const input=readFileSync(process.argv[2]||join(__dirname,'../server.js'),'utf8');
const src=input.slice(input.indexOf('// Razorpay Standard Checkout:'),input.indexOf('// End Razorpay module'));
assert.ok(src.includes('function installPayments'),'Could not locate the integrated payment code.');
const {installPayments,appointmentCancellationPolicy,cancellationPolicyFor}=vm.runInThisContext('(function(require){'+src+'\nreturn {installPayments,appointmentCancellationPolicy,cancellationPolicyFor};})')(require);
const routes=new Map(), data=new Map(), provider=new Map(), refunds=new Map();
let providerRefundAttempts=0,failRefund=false, auditCount=0, releases=0;
const clone=o=>o==null?o:structuredClone(o);
const env={RAZORPAY_KEY_ID:'rzp_test_example',RAZORPAY_KEY_SECRET:'testSecret',RAZORPAY_WEBHOOK_SECRET:'testWebhook'};
const app={post:(p,...f)=>routes.set(p,f.at(-1))};
const matches=(b,q)=>Object.entries(q).every(([k,v])=>v?.$gt?b[k]>v.$gt:v?.$exists===false?!(k in b):b[k]===v);
const col={findOne:async q=>clone([...data.values()].find(x=>matches(x,q))),updateOne:async(q,u)=>{
 const b=[...data.values()].find(x=>matches(x,q));if(!b)return {modifiedCount:0};Object.assign(b,clone(u.$set));for(const k in u.$unset)delete b[k];return {modifiedCount:1};
}};
let queue=Promise.resolve();
const tx=f=>{const next=queue.then(()=>f({}));queue=next.catch(()=>{});return next;};
const fakeFetch=async(url,opt)=>{
 const path=new URL(url).pathname;
 if(path==='/v1/orders'){
  const b=JSON.parse(opt.body),id='order_'+b.receipt.replace(/[^a-zA-Z0-9]/g,'');
  return Response.json({id,...b});
 }
 const [,paymentId,tail,refundId]=/^\/v1\/payments\/(pay_\w+)(?:\/(refunds?|)(?:\/(rfnd_\w+))?)?$/.exec(path)||[];
 if(!paymentId)throw Error('unknown route '+path);
 if(tail==='refund'){
  providerRefundAttempts++;const {receipt,amount}=JSON.parse(opt.body);
  assert.equal(opt.headers['X-Refund-Idempotency'],receipt);
  if(failRefund){failRefund=false;return Response.json({}, {status:500});}
  const r=refunds.get(paymentId)||{id:'rfnd_'+paymentId.slice(4),payment_id:paymentId,currency:'INR',receipt,amount,status:'processed'};
  refunds.set(paymentId,r);return Response.json(r);
 }
 if(tail==='refunds')return Response.json(refundId?refunds.get(paymentId):{items:[refunds.get(paymentId)]});
 return Response.json(provider.get(paymentId));
};
const service=installPayments(app,{db:{collection:()=>col},auth:()=>()=>{},csrf:()=>{},tx,
 holdAvailable:async b=>b.holdUntil>new Date(),lockHold:async b=>!!b.reacquire,releaseHold:async()=>{releases++},
 ensure:(c,status,msg)=>{if(!c)throw Object.assign(Error(msg),{status});},
 audit:async()=>{auditCount++},ENV:env,express:{raw:()=>{}},fetchImpl:fakeFetch});
service.mountRoutes();
function call(path,{id,body,me='customer1',headers={}}){
 return new Promise((resolve,reject)=>{
  const req={params:{id},body,me:{id:me},get:k=>headers[k]};
  const res={statusCode:200,status(s){this.statusCode=s;return this;},json(b){resolve([this.statusCode,b]);}};
  routes.get(path)(req,res,reject);
 });
}
const sign=(secret,value)=>createHmac('sha256',secret).update(value).digest('hex');
const verify=(b,body,me)=>call('/api/bookings/:id/verify',{id:b.id,body,me});
const refund=(b,body)=>call('/api/bookings/:id/refund',{id:b.id,body,me:'admin1'});
const hook=(event,key,entity)=>{
 const body=Buffer.from(JSON.stringify({event,payload:{[key]:{entity}}}));
 return call('/api/razorpay/webhook',{body,headers:{'x-razorpay-signature':sign(env.RAZORPAY_WEBHOOK_SECRET,body)}});
};
let n=0;
async function fixtures(status='captured'){
 const b={id:'FYA-'+String(++n).padStart(8,'0'),userId:'customer1',holdUntil:new Date(Date.now()+600000),startAt:new Date(Date.now()+86400000),
 advancePaise:20000,status:'Pending'};
 data.set(b.id,b);
 const o=await service.createPayment(b);
 const p={id:'pay_'+n,order_id:o.order_id,currency:'INR',amount:b.advancePaise,status,captured:status==='captured',amount_refunded:0};
 provider.set(p.id,p);
 const callback={razorpay_order_id:o.order_id,razorpay_payment_id:p.id,razorpay_signature:sign(env.RAZORPAY_KEY_SECRET,o.order_id+'|'+p.id)};
 return {b,p,callback};
}
(async()=>{
 const anchor=new Date('2026-12-29T00:00:00.000Z'),hour=3600000,day=24*hour;
 for(const [remaining,percent] of [[1,0],[48*hour,0],[48*hour+1,50],[7*day,50],[7*day+1,100],[10*day,100]]){
  const startAt=new Date(+anchor+remaining),snapshot=appointmentCancellationPolicy(startAt,anchor,50001);
  assert.equal(snapshot.percent,percent);
  assert.equal(snapshot.amountPaise,Math.floor(50001*percent/100));
  const requested={startAt:new Date(+anchor+hour),cancelRequestedAt:anchor,cancelReason:'Customer cancelled',advancePaise:50001,cancellationPolicy:snapshot};
  assert.deepEqual(cancellationPolicyFor(requested),snapshot,'recorded entitlement does not change if appointment is moved or review is delayed');
  assert.equal(cancellationPolicyFor({...requested,cancelRequestedAt:new Date(+anchor+1)}),null,'snapshot must match the active request');
 }
 assert.equal(appointmentCancellationPolicy(new Date(+anchor-1),anchor,50001),null);
 for(const [elapsed,percent] of [[hour,100],[48*hour,50],[7*day,0]]){
  const legacy=cancellationPolicyFor({cancelReason:'Customer cancelled',cancelRequestedAt:anchor,confirmedAt:new Date(+anchor-elapsed),startAt:new Date(+anchor+hour),advancePaise:50001});
  assert.equal(legacy.version,'confirmation-v1');assert.equal(legacy.percent,percent);
 }
 let {b,p,callback}=await fixtures('authorized');
 await assert.rejects(verify(b,callback,'other'),e=>e.status===404);
 await assert.rejects(verify(b,{...callback,razorpay_signature:'0'.repeat(64)}),e=>e.status===400);
 assert.equal((await verify(b,callback))[0],202);assert.equal(b.status,'Pending');
 p.status='captured';p.captured=true;p.amount=100;
 await assert.rejects(verify(b,callback),e=>e.status===400);
 p.amount=b.advancePaise;
 await Promise.all([verify(b,callback),hook('payment.captured','payment',p)]);
 assert.equal(b.status,'Confirmed');assert.equal(b.razorpayPaymentId,p.id);
 b.status='Cancelled';
 await verify(b,callback);assert.equal(providerRefundAttempts,0,'duplicate after customer cancel never opens automatic refund');
 failRefund=true;
 await assert.rejects(refund(b,{reason:'Customer support approved.'}),e=>e.status===503);
 assert.equal(b.refundStatus,'Requested');assert.equal(auditCount,1);
 await refund(b,{reason:'Customer support approved.'});
 assert.equal(b.paymentStatus,'Refunded');assert.equal(b.refundAmountPaise,20000);
 await Promise.all([refund(b,{reason:'Retry same operation.'}),hook('refund.processed','refund',refunds.get(p.id))]);
 assert.equal(providerRefundAttempts,2);assert.equal(b.refundAmountPaise,20000);
 ({b,p,callback}=await fixtures());
 b.holdUntil=new Date(Date.now()-100);b.reacquire=true;
 await verify(b,callback);assert.equal(b.status,'Confirmed');assert.equal(providerRefundAttempts,2);
 ({b,p,callback}=await fixtures());
 b.holdUntil=new Date(Date.now()-100);
 await verify(b,callback);assert.equal(b.refundStatus,'Processed');assert.equal(b.status,'Cancelled');assert.equal(releases,1);
 ({b,p,callback}=await fixtures());
 b.status='Cancelled';b.reacquire=true;
 await verify(b,callback);assert.equal(b.refundStatus,'Processed');assert.equal(b.status,'Cancelled');assert.equal(releases,2);
 await assert.rejects(call('/api/razorpay/webhook',{body:Buffer.from('{}'),headers:{'x-razorpay-signature':'0'.repeat(64)}}),e=>e.status===400);
 console.log('Mock Razorpay tests passed: active and late capture, unavailable/explicitly cancelled refunds, invalid signatures/amounts, ownership, duplicate events, failed request retry.');
})().catch(e=>{console.error(e);process.exitCode=1});
