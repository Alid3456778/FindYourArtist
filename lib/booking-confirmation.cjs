'use strict';
// Server-only email rendering. The template is deliberately outside public/.
const {readFileSync}=require('node:fs');
const path=require('node:path');
const template=readFileSync(path.join(__dirname,'../templates/booking-confirmation.html'),'utf8');
const inr=n=>'₹'+((Number(n)||0)/100).toLocaleString('en-IN',{minimumFractionDigits:2,maximumFractionDigits:2});
const date=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium'});
const time=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',timeStyle:'short'});
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function renderBookingConfirmation(booking,{config,origin,mode}){
 const o=booking,test=mode!=='live';
 const customerAddress=String(o.customer?.email||'').trim().toLowerCase();
 const allowlisted=test&&config.testCustomerEmail===customerAddress&&customerAddress;
 // Real customer delivery is the default ONLY in live mode. A test booking
 // may go to its own registered email if the operator explicitly allowlisted it.
 const recipient=test?(allowlisted?customerAddress:config.user):customerAddress;
 const testCopy=test?(allowlisted?'Razorpay Test Mode. No real payment was collected.':'Razorpay Test Mode. This confirmation was redirected to the configured Gmail inbox only. No real payment was collected.'):'';
 const customer=o.customer?.name||'there',artist=o.artistName||'your artist';
 const start=new Date(o.startAt),end=new Date(o.endAt);
 const appointment=Number.isFinite(+start)?date.format(start)+' · '+time.format(start)+(Number.isFinite(+end)?' – '+time.format(end):''):'See your booking';
 const services=(Array.isArray(o.items)?o.items:[]).map(item=>String(item.name||'Service')+' × '+(Number(item.quantity)||1));
 if(!services.length)services.push('See booking details');
 const link=new URL('/booking.html',origin);link.searchParams.set('id',String(o.id));
 const total=inr(o.totalPaise),advance=inr(o.advancePaise),balance=inr(Math.max(0,(o.totalPaise||0)-(o.advancePaise||0)));
 const values={customer_name:escape(customer),artist_name:escape(artist),booking_id:escape(o.id),appointment:escape(appointment),
  services:services.map(escape).join('<br>'),total:escape(total),advance:escape(advance),balance:escape(balance),booking_url:escape(link.href),
  test_notice:test?'<p style="padding:12px;background:#fff0d4;color:#754c00;font-size:13px;line-height:1.5">'+escape(testCopy)+'</p>':''};
 const html=template.replace(/\{\{([a-z_]+)\}\}/g,(_,key)=>{
  if(!Object.hasOwn(values,key))throw Error('Unknown booking email template key: '+key);return values[key];
 });
 const text=[...(test?[testCopy,'']:[]),'Your Find Your Artist appointment is confirmed.','',
  'Hi '+customer+',','Booking: '+o.id,'Artist: '+artist,'Appointment: '+appointment+' (India time)',
  'Services: '+services.join(', '),'Total: '+total,'Advance received: '+advance,
  'Remaining balance payable to your artist: '+balance,'','Sign in to view your booking and receipt: '+link.href,'',
  'Questions? Reply to this email.','Find Your Artist'].join('\n');
 return {from:{name:'Find Your Artist',address:config.user},replyTo:config.user,to:{address:recipient},
  subject:(test?'[TEST] ':'')+'Booking confirmed: '+o.id,text,html,
  messageId:'<fya-confirmed-'+o.id+'@'+new URL(origin).hostname+'>'};
}
module.exports={renderBookingConfirmation};
