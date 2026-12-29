'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {renderBookingConfirmation}=require('../lib/booking-confirmation.cjs');
const {createBookingMailWorker}=require('../lib/booking-mail-worker.cjs');
const {setTimeout:sleep}=require('node:timers/promises');
const booking={id:'FYA-00000123',customer:{name:'Ali <script>alert(1)</script>',email:'customer@example.test',phone:'9999999999',address:'private location'},artistName:'Artist & Co',items:[{name:'Hair <b>style</b>',quantity:2},{name:'Makeup',quantity:1}],startAt:new Date('2027-01-02T04:30:00Z'),endAt:new Date('2027-01-02T06:30:00Z'),totalPaise:350000,advancePaise:70000};
const config={user:'fixture@gmail.com'};
const render=(mode,c=config)=>renderBookingConfirmation(booking,{config:c,origin:'https://example.test',mode});
test('confirmation email uses the captured booking snapshot, customer in live mode, and safe HTML',()=>{
 const m=render('live');
 assert.deepEqual(m.from,{name:'Find Your Artist',address:config.user});
 assert.deepEqual(m.to,{address:booking.customer.email});
 assert.equal(m.subject,'Booking confirmed: FYA-00000123');
 assert.match(m.text,/Hair <b>style<\/b> × 2/);
 assert.match(m.text,/Advance received: ₹700\.00/);
 assert.match(m.text,/Remaining balance payable to your artist: ₹2,800\.00/);
 assert.match(m.html,/Hair &lt;b&gt;style&lt;\/b&gt; × 2/);
 assert.match(m.html,/Ali &lt;script&gt;/);
 assert.doesNotMatch(m.html,/<script>|\{\{/);
 assert.match(m.html,/https:\/\/example\.test\/booking\.html\?id=FYA-00000123/);
 assert.doesNotMatch(m.html,/private location|9999999999/);
 assert.match(m.messageId,/fya-confirmed-FYA-00000123/);
});
test('test bookings redirect by default; only the explicit matching test customer is allowed',()=>{
 assert.deepEqual(render('test').to,{address:config.user});
 assert.match(render('test').text,/No real payment was collected/);
 assert.deepEqual(render('test',{...config,testCustomerEmail:'another@example.test'}).to,{address:config.user});
 assert.deepEqual(render('test',{...config,testCustomerEmail:booking.customer.email}).to,{address:booking.customer.email});
 assert.match(render('test').subject,/^\[TEST\]/);
 assert.deepEqual(render('live',{...config,testCustomerEmail:'another@example.test'}).to,{address:booking.customer.email});
});
test('worker drains at startup and on subsequent retry interval; overlapping nudges coalesce',async()=>{
 let calls=0,active=0,peak=0;
 const worker=createBookingMailWorker(async()=>{calls++;active++;peak=Math.max(peak,active);await sleep(8);active--;},{intervalMs:25});
 worker.start();worker.kick();worker.kick();
 const waitFor=async check=>{for(let i=0;i<60&&!check();i++)await sleep(5);assert.ok(check());};
 try{
  await waitFor(()=>calls>=1);worker.kick();worker.kick();
  await waitFor(()=>calls>=3);assert.equal(peak,1);
 }finally{worker.stop();}
 await sleep(15);const n=calls;await sleep(50);assert.equal(calls,n);
});
