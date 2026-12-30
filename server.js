'use strict';
const express=require('express'),mongoose=require('mongoose'),helmet=require('helmet');
const {z}=require('zod'),bcrypt=require('bcryptjs'),cookieParser=require('cookie-parser');
const {rateLimit}=require('express-rate-limit');
const {randomBytes,randomUUID,createHash,timingSafeEqual}=require('node:crypto');
const path=require('node:path');
const identityProof=require('./lib/partner-id-proof.cjs');
const {renderBookingConfirmation}=require('./lib/booking-confirmation.cjs');
const {createBookingMailWorker}=require('./lib/booking-mail-worker.cjs');
const {formatPartnerCode,legacyPartnerCode,nextPartnerNumber,initializePartnerCodes}=require('./lib/partner-code.cjs');
const ENV=process.env, PORT=Number(ENV.PORT||3000), PROD=ENV.NODE_ENV==='production';
const APP_ORIGIN=new URL(ENV.APP_ORIGIN||'http://localhost:'+PORT).origin;
const PUBLIC=path.join(__dirname,'public'), app=express();
const secure=APP_ORIGIN.startsWith('https:'), cookieName=secure?'__Host-fya':'fya';
const PAID=['Confirmed','On the way','In progress','Completed'];
const dayNames=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const timeNow=()=>new Date();
const dayFmt=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'});
const today=()=>dayFmt.format(timeNow());
const dayDate=d=>new Date(d+'T00:00:00+05:30');
const at=(d,t)=>new Date(d+'T'+t+':00+05:30');
const parseTime=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const cityFmt=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short'});
const formatTime=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',minute:'2-digit',hour12:true});
const dateStr=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d=>Number.isFinite(+dayDate(d))&&dayFmt.format(dayDate(d))===d,'Invalid date');
const timeStr=z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const text=(max=200)=>z.string().trim().min(1).max(max);
const opt=(max=200)=>z.string().trim().max(max).optional().default('');
const id=text(100);
const email=z.string().trim().max(254).email().transform(v=>v.toLowerCase());
const phone=z.string().max(40).transform(v=>v.replace(/[\s().-]/g,'')).transform(v=>/^\d{10}$/.test(v)?'+91'+v:/^91\d{10}$/.test(v)?'+'+v:v).pipe(z.string().regex(/^\+[1-9]\d{7,14}$/,'Use a valid phone number'));
const password=z.string().min(8,'Use at least 8 characters.').max(72,'Password exceeds 72 characters.').refine(v=>Buffer.byteLength(v)<=72,'Password exceeds 72 bytes');
const address=text(400), pin=z.string().regex(/^\d{6}$/), lat=z.coerce.number().finite().min(-90).max(90), lng=z.coerce.number().finite().min(-180).max(180);
const coords=z.object({lat,lng});
const boolean=z.boolean();
const slotDef=z.object({id:z.string().max(100).optional(),start:timeStr,end:timeStr,period:z.enum(['','Morning','Afternoon','Evening']).optional().default(''),surcharge:z.coerce.number().min(0).max(1000000).optional().default(0)});
const maxServiceQuantity=100;
const quantity=z.number().int().min(1).max(maxServiceQuantity);
const servicePrice=z.coerce.number().min(0.01).max(1000000);
// Two- and three-field service tuples remain valid for earlier admin clients.
// Advertised price ranges are separate from actual bookable service prices.
const displayPriceAmount=z.number().min(0.01).max(1000000).refine(v=>Math.abs(v*100-Math.round(v*100))<0.000001,'Use at most two decimal places');
const displayPriceDef=z.discriminatedUnion('mode',[
 z.object({mode:z.literal('starting'),min:displayPriceAmount}).strict(),
 z.object({mode:z.literal('range'),min:displayPriceAmount,max:displayPriceAmount}).strict()
]).refine(v=>v.mode!=='range'||v.max>=v.min,'Ending price must be greater than or equal to starting price').nullable().optional();
const serviceDescription=z.string().trim().max(240).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$/,'Use plain text for the service description');
const serviceDef=z.union([z.tuple([text(100),servicePrice,quantity,serviceDescription]),z.tuple([text(100),servicePrice,quantity]),z.tuple([text(100),servicePrice])]);
const withServices=(tuples,previous=[])=>{
 const lastByName=new Map(previous.map(s=>[s.name.toLowerCase(),s.description]));
 return {services:tuples.map(([name,p,maxQuantity=1,enteredDescription])=>{
  const description=enteredDescription??lastByName.get(name.toLowerCase());
  return {name,pricePaise:paise(p),maxQuantity,active:true,...(description?{description}:{})};
 })};
};
const serviceLimit=s=>s.maxQuantity??1;
const itemQuantity=i=>i.quantity??1;
const CONTACT_INBOX='findyourartist.in@gmail.com';
const contactDef=z.object({name:z.string().trim().min(2).max(100).regex(/^[^\x00-\x1f\x7f]+$/),email,message:z.string().trim().min(10).max(3000),website:z.string().max(200).optional()});
const profileDef=z.object({name:text(100),email,phone,address:opt(400)});
const interestDef=z.object({
 name:z.string().trim().min(2).max(100).regex(/^[^\x00-\x1f\x7f]+$/),email,phone,
 address:z.string().trim().min(3).max(400).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+$/),
 website:z.string().max(200).optional()
});
const interestStatus=z.enum(['new','contacted','closed']);
const MAX_SESSION=7*86400*1000;
const ensure=(condition,status,message)=>{if(!condition){const e=new Error(message);e.status=status;throw e;}};
const safeEq=(x,y)=>{if(typeof x!=='string'||typeof y!=='string')return false;const a=Buffer.from(x),b=Buffer.from(y);return a.length===b.length&&timingSafeEqual(a,b)};
const digest=v=>createHash('sha256').update(v).digest('hex');
const token=()=>randomBytes(32).toString('hex');
const stamp=(doc={})=>({...doc,createdAt:timeNow(),updatedAt:timeNow()});
const change=(doc={})=>({...doc,updatedAt:timeNow()});
const get=(schema,source)=>schema.parse(source);
const rupee=n=>Math.round((n||0))/100;
const paise=n=>Math.round(n*100);
const geo=(lat,lng)=>({type:'Point',coordinates:[lng,lat]});
let db,dummyHash;
const col=n=>db.collection(n);
const acct=()=>col('users'), artists=()=>col('partners'), booking=()=>col('bookings');
const reply=(req,res)=>res.json({ok:true});
const safeAccount=u=>u?{id:u.id,name:u.name,email:u.email,phone:u.phone,role:u.role,address:u.address||'',artistId:u.artistId||null,blocked:!!u.blocked}:null;
const audit=(req,action,target,session)=>col('auditLogs').insertOne(stamp({adminId:req.me?.id||null,action,target}),{session});
const tx=async fn=>{
 const session=mongoose.connection.getClient().startSession();
 try{return await session.withTransaction(()=>fn(session),{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},readPreference:'primary'});}
 finally{await session.endSession();}
};
const limit=(max,windowMs)=>rateLimit({limit:max,windowMs,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Too many attempts. Please try again later.'}});
const loginLimit=limit(20,15*60*1000), bookingLimit=limit(24,10*60*1000);
app.disable('x-powered-by');
if(ENV.TRUST_PROXY_HOPS)app.set('trust proxy',Number(ENV.TRUST_PROXY_HOPS));
app.use(helmet({
 crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
 referrerPolicy:{policy:'strict-origin-when-cross-origin'},
 strictTransportSecurity:secure?undefined:false,
 contentSecurityPolicy:{directives:{
  'script-src':["'self'",'https://checkout.razorpay.com','https://*.razorpay.com'],
  'style-src':["'self'","'unsafe-inline'"],
  'img-src':["'self'",'data:','blob:','https:'],
  'font-src':["'self'",'data:'],
  'frame-src':['https://*.razorpay.com','https://razorpay.com'],
  'worker-src':["'self'"],
  'connect-src':["'self'",'https://*.razorpay.com','https://tile.openstreetmap.org','https://api.maptiler.com','https://tiles.openfreemap.org'],
  'upgrade-insecure-requests':secure?[]:null
 }},
 crossOriginEmbedderPolicy:false
}));
app.use('/api',(req,res,next)=>{res.set('Cache-Control','no-store');next()});
app.use('/api',limit(240,60000));
const cookieOpts={httpOnly:true,secure,sameSite:'lax',path:'/',maxAge:MAX_SESSION};
async function startSession(req,res,userId){
 const t=token(), row=stamp({hash:digest(t),csrf:token(),userId,expiresAt:new Date(Date.now()+MAX_SESSION)});
 if(req.fyaSession)await col('sessions').deleteOne({hash:req.fyaSession.hash});
 await col('sessions').insertOne(row);
 req.fyaSession=row;
 res.cookie(cookieName,t,cookieOpts);
 return row;
}
async function sessionMiddleware(req,res,next){
 const t=req.cookies[cookieName];
 if(typeof t==='string'&&/^[\da-f]{64}$/.test(t)){
  req.fyaSession=await col('sessions').findOne({hash:digest(t),expiresAt:{$gt:timeNow()}});
  if(req.fyaSession?.userId){
   const u=await acct().findOne({id:req.fyaSession.userId,blocked:{$ne:true}});
   if(u){
    if(u.role!=='partner'||await artists().findOne({id:u.artistId,banned:{$ne:true}},{projection:{_id:1}}))req.me=u;
   }
  }
 }
 next();
}
const csrf=(req,res,next)=>{
 ensure(!req.get('origin')||req.get('origin')===APP_ORIGIN,403,'Request origin does not match this website.');
 ensure(req.get('sec-fetch-site')!=='cross-site'&&req.fyaSession&&safeEq(req.get('x-csrf-token'),req.fyaSession.csrf),403,'Your security token expired. Reload and retry.');
 next();
};
const auth=(...roles)=>(req,res,next)=>{
 ensure(req.me,401,'Please sign in.');
 ensure(!roles.length||roles.includes(req.me.role),403,'You cannot access this action.');
 next();
};
const km=(a,b)=>{
 const [x,y]=a.coordinates.map(v=>v*Math.PI/180),[X,Y]=b.coordinates.map(v=>v*Math.PI/180);
 const v=Math.sin((Y-y)/2)**2+Math.cos(y)*Math.cos(Y)*Math.sin((X-x)/2)**2;
 return 6371*2*Math.asin(Math.min(1,Math.sqrt(v)));
};
const buffer=k=>k<=5?30:k<=10?45:60;
const reachable=(a,g)=>a&&!a.banned&&(a.days||[]).length&&(a.slots||[]).length&&a.baseLocation&&km(a.baseLocation,g)<=a.radius+1e-6;
const minDate=()=>Date.now()+3*3600000;
const maxDate=()=>Date.now()+30*86400000;
const pinIsPune=p=>/^41[012]\d{3}$/.test(p);
const puneBox=g=>{const [x,y]=g.coordinates;return y>=18.28&&y<=18.81&&x>=73.54&&x<=74.18;};
const overlaps=(a,b)=>a.startAt<b.endAt&&a.endAt>b.startAt;
async function nearbyOrders(o,session){
 return booking().find({artist:o.artist,id:{$ne:o.id},
  startAt:{$lt:new Date(+o.endAt+3*3600000)},endAt:{$gt:new Date(+o.startAt-3*3600000)},
  $or:[{status:{$in:PAID}},{status:'Pending',holdUntil:{$gt:timeNow()}}]
 },{session}).sort({startAt:1}).toArray();
}
function canFit(o,a,busy){
 if(busy.some(x=>overlaps(x,o)))return false;
 const before=busy.filter(x=>x.endAt<=o.startAt).sort((x,y)=>+y.endAt-+x.endAt)[0];
 const after=busy.find(x=>x.startAt>=o.endAt);
 const inMinutes=buffer(km(before?.location||a.baseLocation,o.location));
 if(before&&+o.startAt-+before.endAt<inMinutes*60000)return false;
 return !after||+after.startAt-+o.endAt>=buffer(km(o.location,after.location))*60000;
}
function scheduleAllows(o,a){
 const slot=a?.slots?.find(s=>s.id===o.slotId&&s.start===o.slotStart&&s.end===o.slotEnd);
 const day=dayNames[new Date(o.dateKey+'T12:00:00Z').getUTCDay()];
 return slot&&reachable(a,o.location)&&a.days.includes(day)&&!(a.leaveDates||[]).includes(o.dateKey);
}
// Every claim and schedule write takes the same partner document write lock.
// Mongo's write-conflict retry re-checks the range against the winning transaction.
async function lockArtist(id,session){
 const r=await artists().updateOne({id},{$inc:{bookingRevision:1}},{session});
 return r.matchedCount?artists().findOne({id},{session}):null;
}
async function lockHold(o,session){
 const a=await lockArtist(o.artist,session);
 return !!(scheduleAllows(o,a)&&+o.startAt>Date.now()&&canFit(o,a,await nearbyOrders(o,session)));
}
const holdAvailable=async(o,session)=>{
 if(o.holdUntil>timeNow()){
  const a=await lockArtist(o.artist,session);
  return !!(scheduleAllows(o,a)&&canFit(o,a,await nearbyOrders(o,session)));
 }
 return false;
};
const releaseHold=async()=>{};
const asArtist=(a,privateView=false,ownPartner=false,proofView=false)=>{
 const services=(a.services||[]).filter(s=>s.active!==false);
 const portfolio=(a.portfolioPhotos||[]).filter(i=>i?.url&&(privateView||ownPartner||i.watermarked===true));
 const out={id:a.id,name:a.name,category:a.category,area:a.area,services:services.map(s=>[s.name,rupee(s.pricePaise),serviceLimit(s),...(s.description?[s.description]:[])]),
  displayPrice:a.displayPrice?.mode==='starting'?{mode:'starting',min:rupee(a.displayPrice.minPaise)}:a.displayPrice?.mode==='range'?{mode:'range',min:rupee(a.displayPrice.minPaise),max:rupee(a.displayPrice.maxPaise)}:null,
  profilePhoto:a.profilePhoto?.url||'',portfolioPhotos:portfolio.map(i=>i.url),portfolioWatermarked:portfolio.filter(i=>i.watermarked===true).map(i=>i.url),photo:'',days:a.days||[],banned:!!a.banned,featured:a.featured===true,radius:a.radius,years:a.years,bio:a.bio,
  rating:a.ratingCount?Number(a.ratingAvg).toFixed(1):'New',reviews:a.ratingCount||0,slotCount:(a.slots||[]).length};
 if(privateView){out.email=a.email;out.phone=a.phone;out.lng=a.baseLocation?.coordinates[0];out.lat=a.baseLocation?.coordinates[1];}
 if(privateView||ownPartner)out.partnerCode=formatPartnerCode(a);
 if(privateView)out.partnerLegacyCode=legacyPartnerCode(a);
 if(privateView&&proofView)out.idProof=identityProof.summary(a.identityProof);
 return out;
};
const visibleBooking=o=>Boolean(o.paidAt&&(PAID.includes(o.status)||o.confirmedAt&&['Cancelled','Refunded','Refund pending'].includes(o.status)));
const displayBookingStatus=o=>o.status==='Completed'?'Completed':PAID.includes(o.status)?'Confirmed':'Cancelled';
const canCompleteBooking=o=>PAID.includes(o.status)&&o.status!=='Completed'&&!!o.paidAt&&!o.cancelRequestedAt&&!o.refundIntent&&o.startAt<=timeNow();
// A partner's completion attests to the offline balance, but does not independently
// verify it. Legacy completion claims used one timestamp for both fields.
const completionBalance=o=>!!o.balancePaidAt&&(o.balancePaidSource==='partner-completion'||(!o.balancePaidSource&&o.completedAt&&+o.balancePaidAt===+o.completedAt));
const hasRefundEvidence=o=>!!(o.refundIntent||o.razorpayRefundId||o.refundAmountPaise||(o.processedRefunds||[]).length||['Requested','Pending','Processed','Failed','Requires review'].includes(o.refundStatus)||['Refunded','Partially refunded'].includes(o.paymentStatus));
const canRejectCancellation=o=>o.status==='Confirmed'&&!!o.paidAt&&!!o.cancelRequestedAt&&o.cancelReason==='Customer cancelled'&&o.refundStatus==='review'&&!hasRefundEvidence(o);
async function rejectCancellation(req,o,reason,session){
 ensure(canRejectCancellation(o),409,'Only a confirmed cancellation request that has not started a refund can be rejected.');
 const now=timeNow();
 const r=await booking().updateOne({id:o.id,status:o.status,cancelRequestedAt:o.cancelRequestedAt,refundStatus:'review',refundIntent:{$exists:false}},
  {$set:change({cancelRejectedAt:now,cancelRejectionReason:reason,statusChangedAt:now}),$unset:{cancelRequestedAt:'',cancelReason:'',cancellationPolicy:'',refundStatus:'',refundStatusChangedAt:''}},{session});
 ensure(r.modifiedCount===1,409,'The booking changed. Reload and review it again.');
 const policy=cancellationPolicyFor(o);
 await audit(req,'Rejected customer cancellation requested '+new Date(o.cancelRequestedAt).toISOString()+(policy?' ('+policy.version+', '+policy.percent+'%, '+policy.amountPaise+' paise)':'')+': '+reason,o.id,session);
}

const orderView=(o,role,viewerId)=>{
 const customer=role==='partner'?(PAID.includes(o.status)?{name:o.customer?.name,address:o.customer?.address}:{}):{...o.customer};
 const advancePaid=o.paidAt?rupee(o.advancePaise):0,requestTime=timeNow();
 const canRequestCancellation=!!o.paidAt&&o.status==='Confirmed'&&!o.cancelRequestedAt&&!hasRefundEvidence(o)&&o.startAt>requestTime;
 return {id:o.id,userId:role==='admin'?o.userId:undefined,artist:o.artist,artistName:o.artistName,requiresAdminReview:role==='admin'?!!o.requiresAdminReview:undefined,name:customer.name||'Customer',customer,
  own:o.userId===viewerId,service:o.items.map(i=>i.name+' × '+itemQuantity(i)).join(', '),
  items:o.items.map(i=>({name:i.name,quantity:itemQuantity(i),price:rupee(i.pricePaise),unitPrice:rupee(i.pricePaise),lineTotal:rupee(i.pricePaise*itemQuantity(i))})),
  itemCount:o.items.reduce((sum,i)=>sum+itemQuantity(i),0),surcharge:rupee(o.surchargePaise),
  slotStart:o.slotStart,slotEnd:o.slotEnd,date:cityFmt.format(o.startAt),dateKey:o.dateKey,
  time:formatTime.format(o.startAt)+'–'+formatTime.format(o.endAt),total:rupee(o.totalPaise),advancePaid,
  balance:!!o.balancePaidAt,balanceRemaining:['Cancelled','Refunded','Refund pending'].includes(o.status)||o.balancePaidAt?0:rupee(o.totalPaise-o.advancePaise),status:displayBookingStatus(o),cancelRequested:!!o.cancelRequestedAt&&displayBookingStatus(o)==='Confirmed',canComplete:role==='partner'&&canCompleteBooking(o),
  refundAmount:o.refundAmountPaise?rupee(o.refundAmountPaise):null,...(role==='admin'||role==='customer'?{cancellationPolicy:cancellationPolicyFor(o),...(role==='customer'?{canRequestCancellation,cancellationEstimate:canRequestCancellation?appointmentCancellationPolicy(o.startAt,requestTime,o.advancePaise):null}:{})}:{}),paymentStatus:o.paymentStatus||'Captured',refundStatus:o.refundStatus||null,bookedAt:o.createdAt,...(role==='admin'?{confirmedAt:o.confirmedAt||null,cancelRequestedAt:o.cancelRequestedAt||null,cancelledAt:o.cancelledAt||null,cancelReason:o.cancelReason||null,canRejectCancellation:canRejectCancellation(o),cancelRejected:!!o.cancelRejectedAt&&!o.cancelRequestedAt,balanceResetOnReopen:completionBalance(o)}:{})};
};
const reviewView=r=>({id:r.id,order:r.bookingId,name:r.name,artist:r.artistName,artistId:r.artistId,rating:r.rating,text:r.text,hidden:!!r.hidden});
function servicesFor(a,selections){
 return selections.map(({name,quantity})=>{
  const s=a.services.find(s=>s.name===name&&s.active!==false);
  ensure(s,422,'A selected service is not available.');
  ensure(quantity<=serviceLimit(s),422,'Quantity exceeds the maximum for '+s.name+'.');
  return {name:s.name,pricePaise:s.pricePaise,quantity,lineTotalPaise:s.pricePaise*quantity};
 });
}
const weekday=d=>dayNames[new Date(d+'T12:00:00Z').getUTCDay()];
const slotShape=s=>({id:s.id,start:s.start,end:s.end,period:s.period,surcharge:rupee(s.surchargePaise)});
const SLOT_MESSAGES={
 outside:'This address is outside the current Pune service area.',
 unreachable:'This artist does not serve the selected location. Move the pin or choose another artist.',
 unavailable:'This artist is not accepting bookings right now.',
 paused:'This artist has no active working days or appointment slots.',
 closed:'This is not one of the artist’s working days.',
 leave:'The artist is off on this date.',
 window:'These times are outside the booking window. Book at least 3 hours ahead, up to 30 days in advance.',
 taken:'No selectable times remain for this date. Try another day or check again shortly.',
 empty:'No open date was found in the next 30 days for this address.'
};
async function availableArtist(id,g){
 const a=await artists().findOne({id});
 if(!puneBox(g))return {reason:'outside'};
 if(!a||a.banned||!await col('categories').findOne({name:a.category,visible:true},{projection:{_id:1}}))return {reason:'unavailable'};
 if(!(a.days||[]).length||!(a.slots||[]).length)return {reason:'paused'};
 if(!reachable(a,g))return {reason:'unreachable'};
 return {a};
}
function evaluateDay(a,d,g,busy,from,to){
 if(!a.days.includes(weekday(d)))return {slots:[],reason:'closed'};
 if((a.leaveDates||[]).includes(d))return {slots:[],reason:'leave'};
 const candidates=a.slots.map(s=>({slot:s,startAt:at(d,s.start),endAt:at(d,s.end),location:g}))
  .filter(o=>Number.isFinite(+o.startAt)&&o.startAt<o.endAt&&+o.startAt>=from&&+o.startAt<=to);
 if(!candidates.length)return {slots:[],reason:'window'};
 const slots=candidates.filter(o=>canFit(o,a,busy)).map(o=>slotShape(o.slot));
 const confirmedSlots=candidates.filter(o=>busy.some(x=>PAID.includes(x.status)&&overlaps(o,x))).map(o=>slotShape(o.slot));
 return {slots,confirmedSlots,reason:slots.length?null:'taken'};
}
async function calendarBookings(id,start,end){
 return booking().find({artist:id,startAt:{$lt:new Date(end+3*3600000)},endAt:{$gt:new Date(start-3*3600000)},
  $or:[{status:{$in:PAID}},{status:'Pending',holdUntil:{$gt:timeNow()}}]},
  {projection:{_id:0,startAt:1,endAt:1,location:1,status:1}}
 ).sort({startAt:1}).toArray();
}
const isoOffset=(d,n)=>new Date(Date.parse(d+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const slotMessage=reason=>reason?SLOT_MESSAGES[reason]||SLOT_MESSAGES.empty:'';
const selectedService=z.union([text(100).transform(name=>({name,quantity:1})),z.object({name:text(100),quantity})]);
const bookingServices=z.object({
 service:text(100).optional(),
 services:z.array(selectedService).min(1).max(30).optional()
}).superRefine((b,ctx)=>{
 if(Boolean(b.service)===Boolean(b.services))ctx.addIssue({code:'custom',path:['services'],message:'Choose one or more services using a single selection format.'});
 if(b.services&&new Set(b.services.map(s=>s.name.toLowerCase())).size!==b.services.length)ctx.addIssue({code:'custom',path:['services'],message:'Select each service only once.'});
}).transform(b=>b.services||[{name:b.service,quantity:1}]);
function bookingDoc(a,slot,details,me,selected,sequence){
 const totalPaise=selected.reduce((sum,s)=>sum+s.lineTotalPaise,slot.surchargePaise||0);
 ensure(Number.isSafeInteger(totalPaise)&&totalPaise>0,422,'Invalid booking total.');
 return stamp({id:'FYA-'+sequence.toString().padStart(8,'0'),razorpayReceipt:'fya-'+randomBytes(16).toString('hex'),userId:me.id,artist:a.id,artistName:a.name,items:selected,surchargePaise:slot.surchargePaise||0,
  dateKey:details.date,slotId:slot.id,slotStart:slot.start,slotEnd:slot.end,startAt:at(details.date,slot.start),endAt:at(details.date,slot.end),totalPaise,advancePaise:Math.round(totalPaise/5),
  customer:{name:me.name,email:me.email,phone:details.phone,address:details.address+', '+details.pin},pin:details.pin,location:geo(details.lat,details.lng),
  status:'Pending',holdUntil:new Date(Date.now()+10*60000)});
}
function installCore(payment){
 app.get('/api/health',(req,res)=>res.json({ok:true}));
 const catalogCache=new Map();
 const catalogTtl=15000;
 const publicPages=new Set(['index','artists','artist','about','contact','become-partner','policy','404']);
 const authPages=new Set(['login','register']);
 const customerPages=new Set(['account','book','booking','bookings']);
 const adminPages=new Set(['admin-profile','admin-dashboard','admin-partners','admin-partner-form','admin-slots','admin-orders','admin-users','admin-categories','admin-reviews','admin-partner-interests']);
 const partnerPages=new Set(['partner-orders','partner-order','partner-schedule','partner-profile']);
 const mapConfig=()=>ENV.MAP_PROVIDER==='off'?{provider:'off'}:ENV.MAP_PROVIDER==='maptiler'?{provider:ENV.MAPTILER_PUBLIC_KEY?'maptiler':'off',key:ENV.MAPTILER_PUBLIC_KEY||undefined}:{provider:ENV.MAP_PROVIDER==='osm'?'osm':'openfreemap'};
 // Order by addition, not the category name. Existing documents fall back to creation time.
 const readCategories=(all=false)=>col('categories').aggregate([
  {$match:{deletedAt:{$exists:false},...(all?{}:{visible:true})}},
  {$addFields:{catalogAddedAt:{$ifNull:['$addedAt','$createdAt']}}},
  {$sort:{catalogAddedAt:1,_id:1}},
  {$project:{_id:0,name:1,visible:1}}
 ]).toArray();
 const browseProjection={_id:0,accountId:0,email:0,phone:0,baseLocation:0,bio:0,leaveDates:0,identityProof:0,partnerNumber:0};
 const canList={banned:{$ne:true}};
 const publicCatalog=scope=>{
  const hit=catalogCache.get(scope);
  if(hit&&hit.until>Date.now())return hit.value;
  const entry={until:Date.now()+catalogTtl,value:null};
  entry.value=Promise.all([
   artists().find(scope==='index'?{...canList,featured:true}:canList,{projection:browseProjection}).sort({name:1}).toArray(),
   readCategories()
  ]).then(([rows,categories])=>{
   const visible=new Set(categories.map(x=>x.name));
   return {artists:rows.filter(x=>visible.has(x.category)).map(x=>asArtist(x)),categories};
  }).catch(err=>{if(catalogCache.get(scope)===entry)catalogCache.delete(scope);throw err});
  catalogCache.set(scope,entry);
  return entry.value;
 };
 // Cache only projected public catalog data, never sessions, reviews, booking data or availability.
 app.use('/api',(req,res,next)=>{
  if(req.method!=='GET'&&req.method!=='HEAD'&&(/^\/admin\/(?:partners|categories|reviews)(?:\/|$)/.test(req.path)||/^\/bookings\/[^/]+\/review$/.test(req.path))){
   res.once('finish',()=>{if(res.statusCode>=200&&res.statusCode<300)catalogCache.clear();});
  }
  next();
 });
 app.get('/api/state',limit(160,60000),async(req,res)=>{
  const role=req.me?.role, who=req.me?.id, artistId=req.me?.artistId;
  const page=typeof req.query.page==='string'?req.query.page:'';
  ensure(!page||publicPages.has(page)||authPages.has(page)||customerPages.has(page)||adminPages.has(page)||partnerPages.has(page),400,'Unknown page.');
  const id=typeof req.query.id==='string'&&req.query.id.length<=100?req.query.id:'';
  const identity=(authPages.has(page)||page==='contact'||page==='become-partner')?req.fyaSession||await startSession(req,res,null):req.fyaSession;
  const base={mapProvider:mapConfig(),csrf:identity?.csrf||'',me:safeAccount(req.me)};
  if(page==='index'||page==='artists')return res.json({...base,...await publicCatalog(page)});
  if(authPages.has(page)||['about','contact','become-partner','policy','404','account','admin-profile','admin-partner-interests'].includes(page)
   ||(customerPages.has(page)&&role!=='customer')||(adminPages.has(page)&&role!=='admin')||(partnerPages.has(page)&&role!=='partner'))return res.json(base);
  const all=!page; // Existing API callers without page keep the legacy response.
  const session=all?(req.fyaSession||await startSession(req,res,null)):identity;
  const mine=role==='admin'?{}:role==='partner'?{artist:artistId}:role==='customer'?{userId:who}:null;
  const orderNeeded=all||['bookings','booking','admin-dashboard','admin-partners','admin-users','admin-orders'].includes(page)||partnerPages.has(page);
  const categoryNeeded=all||['artist','book','admin-partner-form','admin-categories'].includes(page);
  const profilesNeeded=all||!['bookings','booking','admin-categories','admin-reviews'].includes(page);
  const onlyArtist=['artist','book','admin-partner-form','admin-slots'].includes(page);
  const filters=page==='artist'||page==='book'?canList:role==='admin'?{}:role==='partner'?{id:artistId}:canList;
  const artistFilter=onlyArtist?{...filters,id}:filters;
  const privateCards=role==='admin'&&(all||adminPages.has(page));
  const privateReview=role==='admin'&&(all||page==='admin-reviews');
  const reviewsNeeded=all||page==='artist'||page==='admin-reviews'||page==='partner-profile';
  const ratingFilter=page==='artist'?{artistId:id,hidden:false}:privateReview?{deleted:{$ne:true}}:role==='partner'?{artistId,hidden:false}:{hidden:false};
  const [a,o,c,u,r,logs,reviewed]=await Promise.all([
   profilesNeeded?artists().find(artistFilter).sort({name:1}).toArray():[],
   orderNeeded&&mine?booking().find({...mine,paidAt:{$exists:true}}).sort({createdAt:-1}).toArray():[],
   categoryNeeded?readCategories(privateCards):[],
   role==='admin'&&(all||page==='admin-users')?acct().find({role:'customer'},{projection:{passwordHash:0}}).sort({name:1}).toArray():[],
   reviewsNeeded?col('reviews').find(ratingFilter).sort({createdAt:-1}).toArray():[],
   role==='admin'&&(all||page==='admin-dashboard')?col('auditLogs').find().sort({createdAt:-1}).limit(25).toArray():[],
   role==='customer'&&(all||page==='booking')?col('reviews').distinct('bookingId',{userId:who}):[]
  ]);
  const visible=new Set(c.map(x=>x.name));
  const ownDetail=page==='booking'&&role==='customer'?o.find(x=>visibleBooking(x)&&(!id||x.id===id.replace(/^FMA-/i,"FYA-"))):null;
  const bookingPortrait=ownDetail?await artists().findOne({id:ownDetail.artist,...canList},{projection:{_id:0,profilePhoto:1}}):null;
  const publicDetail=page==='artist'||page==='book';
  const cards=a.filter(x=>!publicDetail&&(privateCards||role==='partner')||visible.has(x.category)).map(x=>asArtist(x,privateCards,role==='partner'&&!publicDetail&&x.id===artistId&&(all||partnerPages.has(page)),page==='admin-partner-form'));
  if(role==='customer'){
   const ids=new Set(cards.map(x=>x.id));
   for(const rec of o)if(!ids.has(rec.artist)){cards.push({id:rec.artist,name:rec.artistName,services:[],days:[],banned:true});ids.add(rec.artist);}
  }
  res.json({...base,csrf:session?.csrf||'',artists:cards,orders:o.filter(visibleBooking).map(x=>({...orderView(x,role,who),...(role==='customer'?{reviewed:reviewed.includes(x.id),...(ownDetail?.id===x.id?{artistPhoto:bookingPortrait?.profilePhoto?.url||''}:{})}:{})})),users:u.map(safeAccount),categories:c,reviews:r.map(reviewView),
   weeklySlots:!publicDetail&&(role==='admin'||role==='partner')?Object.fromEntries(a.map(x=>[x.id,(x.slots||[]).map(s=>({...s,surcharge:rupee(s.surchargePaise)}))])):{},
   leaveDates:!publicDetail&&(role==='partner'||role==='admin')?Object.fromEntries(a.map(x=>[x.id,x.leaveDates||[]])):{},log:logs.map(x=>new Date(x.createdAt).toISOString()+' · '+x.action+' · '+x.target)});
 });
 app.post('/api/auth/register',loginLimit,csrf,async(req,res)=>{
  const b=get(profileDef.extend({password}),req.body);
  const u=stamp({id:randomUUID(),name:b.name,email:b.email,phone:b.phone,address:b.address,role:'customer',passwordHash:await bcrypt.hash(b.password,12)});
  await acct().insertOne(u);
  const s=await startSession(req,res,u.id);res.status(201).json({csrf:s.csrf,me:safeAccount(u)});
 });
 app.post('/api/auth/login',loginLimit,csrf,async(req,res)=>{
  const b=get(z.object({identity:text(254),password:z.string().min(1).max(72)}),req.body);
  const cell=phone.safeParse(b.identity);
  const u=await acct().findOne(b.identity.includes('@')?{email:b.identity.toLowerCase()}:{phone:cell.success?cell.data:'!' });
  const ok=await bcrypt.compare(b.password,u?.passwordHash||dummyHash);
  ensure(ok&&u&&!u.blocked,401,'Email, phone or password is invalid.');
  if(u.role==='partner')ensure(await artists().findOne({id:u.artistId,banned:false}),401,'This partner account is unavailable.');
  const s=await startSession(req,res,u.id);res.json({csrf:s.csrf,me:safeAccount(u)});
 });
 app.post('/api/auth/logout',csrf,async(req,res)=>{
  await col('sessions').deleteOne({hash:req.fyaSession.hash});const {maxAge,...rest}=cookieOpts;
  res.clearCookie(cookieName,rest);reply(req,res);
 });
 app.patch('/api/profile',auth('customer'),csrf,async(req,res)=>{
  const b=get(profileDef,req.body);
  await acct().updateOne({id:req.me.id},{$set:change(b)});
  res.json({me:safeAccount({...req.me,...b})});
 });
 app.get('/api/nearby',limit(80,60000),async(req,res)=>{
  const b=get(coords.extend({pin:pin.optional()}),req.query),g=geo(b.lat,b.lng);
  const activeCategories=await col('categories').distinct('name',{visible:true});
  const result=puneBox(g)&&(!b.pin||pinIsPune(b.pin))?await artists().aggregate([
   {$geoNear:{near:g,distanceField:'distanceM',spherical:true,maxDistance:50000,query:{banned:false,category:{$in:activeCategories},'days.0':{$exists:true},'slots.0':{$exists:true}}}},
   {$match:{$expr:{$lte:['$distanceM',{$multiply:['$radius',1000]}]}}},
   {$limit:100}
  ]).toArray():[];
  if(!result.length&&b.pin){
   try{await col('unservedPincodes').updateOne({pin:b.pin},{$inc:{count:1},$set:{updatedAt:timeNow()},$setOnInsert:{createdAt:timeNow()}},{upsert:true});}catch(e){if(e.code!==11000)throw e;}
  }
  res.json({artists:result.map(x=>asArtist(x))});
 });
 app.get('/api/artists/:id/availability',limit(60,60000),async(req,res)=>{
  const b=get(coords,req.query),g=geo(b.lat,b.lng),result=await availableArtist(req.params.id,g);
  const base=today(),from=minDate(),to=maxDate(),last=dayFmt.format(new Date(to));
  if(!result.a)return res.json({dates:[],minDate:base,maxDate:last,reason:result.reason,message:slotMessage(result.reason)});
  const busy=await calendarBookings(result.a.id,+dayDate(base),+dayDate(isoOffset(last,1)));
  const dates=[];
  for(let offset=0;offset<=31;offset++){
   const d=isoOffset(base,offset);
   if(d>last)break;
   const day=evaluateDay(result.a,d,g,busy,from,to);
   if(day.slots.length)dates.push({date:d,slots:day.slots,confirmedSlots:day.confirmedSlots});
  }
  res.json({dates,minDate:base,maxDate:last,reason:dates.length?null:'empty',message:dates.length?'':slotMessage('empty')});
 });
 app.get('/api/artists/:id/slots',limit(100,60000),async(req,res)=>{
  const b=get(coords.extend({date:dateStr}),req.query),g=geo(b.lat,b.lng),result=await availableArtist(req.params.id,g);
  if(!result.a)return res.json({slots:[],reason:result.reason,message:slotMessage(result.reason)});
  const start=+dayDate(b.date),end=start+86400000,from=minDate(),to=maxDate();
  if(end<from||start>to)return res.json({slots:[],reason:'window',message:slotMessage('window')});
  const day=evaluateDay(result.a,b.date,g,await calendarBookings(result.a.id,start,end),from,to);
  res.json({...day,message:slotMessage(day.reason)});
 });
 app.post('/api/bookings',auth('customer'),bookingLimit,csrf,async(req,res)=>{
  const b=get(coords.extend({artistId:id,date:dateStr,slotId:id,address,pin,phone}),req.body);
  const selections=get(bookingServices,req.body);
  ensure(puneBox(geo(b.lat,b.lng))&&pinIsPune(b.pin),422,'Bookings are only available in the Pune service area.');
  if(!payment.paymentsEnabled)throw Object.assign(new Error('Online checkout is not configured. Contact support.'),{status:503,publicCode:'RAZORPAY_NOT_CONFIGURED',operation:'create_order'});
  const sequence=await col('sequences').findOneAndUpdate({_id:'bookings'},{$inc:{value:1}},{returnDocument:'after'});
  ensure(sequence?.value>0&&sequence.value<100000000,503,'Booking number range exhausted. Contact support.');
  const o=await tx(async session=>{
   // All checkout creations for this customer take the same transactional
   // write lock, even on separate artists or different server instances.
   // An expired/closed hold no longer counts; verified payment paths remain
   // independent so retries, reconciliation and late captures can settle.
   const customerLock=await acct().updateOne({id:req.me.id,role:'customer',blocked:{$ne:true}},{$inc:{checkoutRevision:1}},{session});
   ensure(customerLock.matchedCount===1,403,'This customer cannot start a checkout.');
   const activeHold=await booking().findOne({userId:req.me.id,status:'Pending',holdUntil:{$gt:timeNow()}},{session,projection:{_id:1}});
   ensure(!activeHold,409,'You already have an unpaid checkout. Complete or close it before starting another, or wait up to 10 minutes for the hold to expire.');
   const a=await lockArtist(b.artistId,session);
   ensure(reachable(a,geo(b.lat,b.lng))&&await col('categories').findOne({name:a.category,visible:true},{session,projection:{_id:1}}),422,'Not available in your area yet.');
   const s=a.slots.find(x=>x.id===b.slotId);
   ensure(s,409,'That slot is not available anymore.');
   const selected=servicesFor(a,selections);
   const o=bookingDoc(a,s,b,req.me,selected,sequence.value);
   ensure(+o.startAt>=minDate()&&+o.startAt<=maxDate(),422,'Choose a slot between 3 hours and 30 days from now.');
   ensure(scheduleAllows(o,a)&&canFit(o,a,await nearbyOrders(o,session)),409,'That time is no longer available.');
   await booking().insertOne(o,{session});return o;
  });
  try{
   const razorpay=await payment.createPayment(o);
   res.status(201).json({bookingId:o.id,razorpay});
  }catch(e){await booking().updateOne({id:o.id,status:'Pending',razorpayOrderId:{$exists:false}},{$set:change({status:'Payment failed',paymentStatus:'Checkout could not start',holdUntil:timeNow()})});throw e;}
 });
 app.post('/api/bookings/:id/cancel',auth('customer'),csrf,async(req,res)=>{
  const now=timeNow();
  const policy=await tx(async session=>{
   const filter={id:req.params.id,userId:req.me.id,status:'Confirmed',startAt:{$gt:now},paidAt:{$type:'date'},cancelRequestedAt:{$exists:false}};
   const o=await booking().findOne(filter,{session});
   ensure(o,409,'This booking cannot be cancelled, or a request is already under review.');
   ensure(!hasRefundEvidence(o),409,'A refund already exists for this booking. Contact support to review the cancellation.');
   const cancellationPolicy=appointmentCancellationPolicy(o.startAt,now,o.advancePaise);
   ensure(cancellationPolicy,409,'The cancellation amount cannot be calculated. Contact support.');
   const result=await booking().updateOne(filter,{$set:change({cancelRequestedAt:now,cancelReason:'Customer cancelled',cancellationPolicy,refundStatus:'review'})},{session});
   ensure(result.matchedCount,409,'This booking cannot be cancelled, or a request is already under review.');
   return cancellationPolicy;
  });
  res.status(202).json({ok:true,cancellationPolicy:policy,message:'Cancellation request sent for admin review.'});
 });
 app.post('/api/bookings/:id/approve-cancellation',auth('admin'),csrf,async(req,res)=>{
  await tx(async session=>{
   const o=await booking().findOne({id:req.params.id,status:{$in:['Confirmed','Cancelled']},cancelRequestedAt:{$exists:true},refundStatus:{$ne:'Not due'}},{session});
   const policy=o&&cancellationPolicyFor(o);
   ensure(o&&o.paidAt&&policy?.amountPaise===0&&!hasRefundEvidence(o),409,'This request is not eligible for cancellation without refund.');
   if(req.body?.expectedCancelRequestedAt!=null)ensure(typeof req.body.expectedCancelRequestedAt==='string'&&new Date(o.cancelRequestedAt).toISOString()===req.body.expectedCancelRequestedAt,409,'The cancellation request changed. Reload and review it again.');
   const now=timeNow();
   const r=await booking().updateOne({id:o.id,status:o.status,cancelRequestedAt:o.cancelRequestedAt,refundIntent:{$exists:false}},{$set:change({status:'Cancelled',cancelledAt:o.cancelledAt||now,refundStatus:'Not due',...(o.status==='Confirmed'?{statusChangedAt:now}:{})})},{session});
   ensure(r.modifiedCount===1,409,'The booking changed. Reload and review it again.');
   await audit(req,'Approved cancellation without refund',o.id,session);
  });reply(req,res);
 });
 app.post('/api/bookings/:id/reject-cancellation',auth('admin'),csrf,async(req,res)=>{
  const {reason}=get(z.object({reason:z.string().trim().min(3).max(280)}),req.body);
  await tx(async session=>{
   const o=await booking().findOne({id:req.params.id},{session});
   ensure(o&&visibleBooking(o),404,'Paid order not found.');
   await rejectCancellation(req,o,reason,session);
  });reply(req,res);
 });
 app.post('/api/bookings/:id/status',auth('partner','admin'),csrf,async(req,res)=>{
  if(req.me.role==='partner'){
   ensure(req.body?.status==='Completed',403,'Partners may only complete an order. Cancellation and other status changes require an admin.');
   get(z.object({status:z.literal('Completed'),balanceReceived:z.literal(true)}),req.body);
   const now=timeNow();
   const r=await booking().updateOne({id:req.params.id,artist:req.me.artistId,status:{$in:['Confirmed','On the way','In progress']},cancelRequestedAt:{$exists:false},refundIntent:{$exists:false},paidAt:{$type:'date'},startAt:{$lte:now}},
    [{$set:{status:'Completed',completedAt:now,statusChangedAt:now,updatedAt:now,balancePaidAt:{$ifNull:['$balancePaidAt',now]},balancePaidSource:{$cond:[{$eq:[{$ifNull:['$balancePaidAt',null]},null]},'partner-completion',{$ifNull:['$balancePaidSource','legacy-recorded']}]}}}]);
   ensure(r.matchedCount,409,'The appointment must have started, work must be complete, and the customer must have paid the balance. Contact admin about cancellation requests.');return reply(req,res);
  }
  const {status,reason}=get(z.object({status:z.enum(['Confirmed','Completed','Cancelled']),reason:z.string().trim().min(3).max(280)}),req.body);
  await tx(async session=>{
   const o=await booking().findOne({id:req.params.id},{session});
   ensure(o&&visibleBooking(o),404,'Paid order not found.');
   if(displayBookingStatus(o)===status){
    // Keeping a confirmed booking can explicitly resolve the customer's request.
    if(status==='Confirmed'&&o.cancelRequestedAt)await rejectCancellation(req,o,reason,session);
    return;
   }
   const a=await lockArtist(o.artist,session);
   const now=timeNow(),restoring=displayBookingStatus(o)==='Cancelled'&&status!=='Cancelled';
   if(status!=='Cancelled'){
    ensure(!o.refundIntent,409,'An order with an initiated refund cannot be changed back to active.');
    if(o.cancelRequestedAt&&!restoring)ensure(canRejectCancellation(o),409,'Review the cancellation and its refund state before changing the order.');
    if(restoring){
     ensure(o.confirmedAt&&!o.razorpayRefundId&&!o.refundAmountPaise&&!(o.processedRefunds||[]).length&&!['Requested','Pending','Processed','Failed','Requires review'].includes(o.refundStatus)&&!['Refunded','Partially refunded'].includes(o.paymentStatus),409,'An order with any initiated or processed refund cannot be reactivated.');
     ensure(a?.baseLocation&&canFit(o,a,await nearbyOrders(o,session)),409,'The appointment now conflicts with another booking.');
     if(o.startAt>now)ensure(scheduleAllows(o,a),409,'The original appointment is no longer on the available schedule.');
    }
   }
   const set={status,statusChangedAt:now,updatedAt:now,adminStatusReason:reason},unset={};
   if(status==='Cancelled'){
    set.cancelledAt=now;set.cancelReason=o.cancelReason||'Admin status override';
   }else{
    // An explicit admin override resolves any prior cancellation review, not the financial record.
    if(o.cancelRequestedAt){
     unset.cancelRequestedAt='';unset.cancellationPolicy='';
     set.cancelRejectedAt=now;set.cancelRejectionReason=reason;
     await audit(req,'Rejected customer cancellation while overriding status: '+reason,o.id,session);
    }
    if(o.cancelledAt)unset.cancelledAt='';
    if(o.cancelReason)unset.cancelReason='';
    if(o.cancellationPolicy)unset.cancellationPolicy='';
    if(['review','Not due'].includes(o.refundStatus))unset.refundStatus='';
   }
   const resetBalance=status==='Confirmed'&&completionBalance(o);
   if(resetBalance){
    // Undo only the erroneous partner-completion claim, never an independently
    // recorded admin receipt or any verified online payment/refund.
    unset.balancePaidAt='';unset.balancePaidSource='';
    await audit(req,'Cleared partner completion balance claim recorded '+new Date(o.balancePaidAt).toISOString()+': '+reason,o.id,session);
   }else if(status!=='Completed'&&completionBalance(o)&&!o.balancePaidSource){
    // Preserve legacy provenance if a completed order is cancelled first.
    set.balancePaidSource='partner-completion';
   }
   if(status==='Completed')set.completedAt=now;
   else if(o.completedAt)unset.completedAt='';
   await booking().updateOne({id:o.id},{$set:set,...(Object.keys(unset).length?{$unset:unset}:{})},{session});
   await audit(req,'Changed order status '+displayBookingStatus(o)+' → '+status+': '+reason,o.id,session);
  });reply(req,res);
 });
 app.post('/api/bookings/:id/balance',auth('admin'),csrf,async(req,res)=>{
  await tx(async session=>{
   const r=await booking().updateOne({id:req.params.id,status:'Completed',balancePaidAt:{$exists:false}},{$set:change({balancePaidAt:timeNow(),balancePaidSource:'admin-recorded'})},{session});
   ensure(r.matchedCount,409,'The balance has already been recorded or the service is not completed.');
   await audit(req,'Recorded partner balance',req.params.id,session);
  });reply(req,res);
 });
 app.post('/api/bookings/:id/review',auth('customer'),csrf,async(req,res)=>{
  const b=get(z.object({rating:z.coerce.number().int().min(1).max(5),text:text(1200)}),req.body);
  await tx(async session=>{
   const o=await booking().findOne({id:req.params.id,userId:req.me.id,status:'Completed'},{session});
   ensure(o,404,'Completed booking not found.');
   await lockArtist(o.artist,session);
   await col('reviews').insertOne(stamp({id:randomUUID(),bookingId:o.id,userId:req.me.id,artistId:o.artist,artistName:o.artistName,name:req.me.name,rating:b.rating,text:b.text,hidden:false}),{session});
   await refreshRating(o.artist,session);
  });res.status(201).json({ok:true});
 });
 app.get('/api/bookings/:id/receipt',auth('customer','admin'),async(req,res)=>{
  const o=await booking().findOne({id:req.params.id,...(req.me.role==='admin'?{}:{userId:req.me.id}),paidAt:{$exists:true}});
  ensure(o,404,'Receipt not found.');
  const v=orderView(o,req.me.role,req.me.id);
  const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money=n=>'INR '+Number(n).toFixed(2);
  const lines=[['Booking',v.id],['Customer',v.customer.name],['Partner',o.artistName],['Services',v.service],...v.items.map(i=>[i.name, i.quantity+' × '+money(i.unitPrice)+' = '+money(i.lineTotal)]),...(v.surcharge?[['Slot surcharge',money(v.surcharge)]]:[]),['Appointment',v.dateKey+' '+v.time],['Service address',v.customer.address],['Status',v.status],['Total',money(v.total)],['Advance paid',money(v.advancePaid)],['Balance remaining',money(v.balanceRemaining)],...(v.refundAmount?[['Refunded',money(v.refundAmount)]]:[])];
  // Keep the same public contact markup used on the booking page.
  const src=require('node:fs').readFileSync(path.join(PUBLIC,'booking.html'),'utf8');
  const contactSource=(src.match(/<template\s+id="booking-support"[^>]*>([\s\S]*?)<\/template>/)?.[1]||'').replace(/<!--[\s\S]*?-->/g,'');
  const support=/href="tel:/.test(contactSource)?contactSource:'';
  const receiptLogo=require('node:fs').readFileSync(path.join(PUBLIC,'assets','brand-art.webp')).toString('base64');
  res.attachment(v.id+'-receipt.html').type('html').send('<!doctype html><html lang="en"><meta charset="utf-8"><title>'+esc(v.id)+' Booking receipt</title><style>body{font:16px system-ui;max-width:44rem;margin:2rem auto;padding:1rem}dt{font-weight:bold;margin-top:.7em}dd{margin-left:0}</style><h1><img src="data:image/webp;base64,'+receiptLogo+'" width="150" style="display:block;height:auto" alt="Find Your Artist"></h1><p>Booking receipt · Not a GST tax invoice</p><dl>'+lines.map(([k,x])=>'<dt>'+esc(k)+'</dt><dd>'+esc(x||'')+'</dd>').join('')+'</dl>'+support+'</html>');
 });
}
async function refreshRating(id,session){
 const [x]=await col('reviews').aggregate([{$match:{artistId:id,hidden:false}},{$group:{_id:null,avg:{$avg:'$rating'},n:{$sum:1}}}],{session}).toArray();
 await artists().updateOne({id},{$set:change({ratingAvg:x?.avg||0,ratingCount:x?.n||0})},{session});
}
const photoData=z.string().max(2_000_000).nullable().optional();
async function uploadPhoto(input,old,portfolio=false){
 if(!input)return null;
 if(old?.url===input)return old;
 const m=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(input);
 ensure(m,422,'Choose a JPG, PNG or WebP file.');
 ensure(ENV.IMAGEKIT_PRIVATE_KEY,503,'Image uploads have not been configured.');
 let bytes;
 try{
  const sharp=require('sharp');
  const source=Buffer.from(m[2],'base64');
  ensure(source.toString('base64')===m[2]&&require('./lib/raster-format.cjs').rasterFormat(source)===m[1],422,'Invalid image format.');
  const im=sharp(source,{limitInputPixels:20_000_000,failOn:'warning'});
  const metadata=await im.metadata();
  ensure(metadata.format===m[1]&&(!metadata.pages||metadata.pages===1),422,'Invalid image format.');
  const normalized=im.rotate().resize({width:1200,height:1200,fit:'inside',withoutEnlargement:true});
  bytes=portfolio?await require('./lib/portfolio-watermark.cjs').watermarkPortfolio(await normalized.png().toBuffer()):await normalized.webp({quality:82}).toBuffer();
 }catch{ensure(false,422,'This image could not be opened.');}
 const form=new FormData();
 form.append('file',new Blob([bytes],{type:'image/webp'}),'photo.webp');
 form.append('fileName',randomUUID()+'.webp');form.append('folder','/find-your-artist');form.append('useUniqueFileName','true');
 const r=await fetch('https://upload.imagekit.io/api/v1/files/upload',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(ENV.IMAGEKIT_PRIVATE_KEY+':').toString('base64')},body:form,signal:AbortSignal.timeout(15000)});
 const data=await r.json().catch(()=>null);
 ensure(r.ok&&typeof data?.fileId==='string'&&/^https:\/\//.test(data?.url||''),502,'Image upload failed. Please retry.');
 return {url:data.url,fileId:data.fileId,...(portfolio?{watermarked:true}:{})};
}
const partnerForm=z.object({name:text(100),email,phone,password:z.union([password,z.literal('')]).optional(),bio:opt(600),category:text(100),area:text(120),radius:z.coerce.number().min(1).max(50),years:z.coerce.number().int().min(0).max(80),lat,lng,
 days:z.array(z.enum(dayNames)).max(7),services:z.array(serviceDef).min(1).max(30),displayPrice:displayPriceDef,slots:z.array(slotDef).max(48),profilePhoto:photoData,portfolioPhotos:z.array(photoData).max(6).optional(),idProof:z.object({type:z.enum(identityProof.TYPES),data:z.string().max(identityProof.MAX_ENCODED+64)}).strict().nullable().optional()});
let identityCleanupBusy=false,identityCleanupAgain=false;
async function cleanIdentityProofs(){
 if(!ENV.IMAGEKIT_PRIVATE_KEY)return;
 if(identityCleanupBusy){identityCleanupAgain=true;return;}
 identityCleanupBusy=true;
 try{
  const jobs=await col('identityProofCleanup').find({notBefore:{$lte:timeNow()}}).limit(20).toArray();
  for(const job of jobs){
   if(await artists().findOne({'identityProof.fileId':job._id},{projection:{_id:1}}))continue;
   if(await identityProof.remove(job._id,ENV))await col('identityProofCleanup').deleteOne({_id:job._id});
   else await col('identityProofCleanup').updateOne({_id:job._id},{$set:{notBefore:new Date(Date.now()+30*60000)}});
  }
 }catch{console.warn('Private ID proof cleanup will retry.');}
 finally{identityCleanupBusy=false;if(identityCleanupAgain){identityCleanupAgain=false;setImmediate(cleanIdentityProofs);}}
}
const queueProofCleanup=(proof,notBefore,session)=>col('identityProofCleanup').updateOne({_id:proof.fileId},{$set:{notBefore}},{upsert:true,...(session?{session}:{})});
async function savePartner(req,res,editing){
 const b=get(partnerForm,req.body), location=geo(b.lat,b.lng);
 ensure(puneBox(location),422,'The artist base location must be in the Pune service area.');
 ensure(editing||b.password,422,'Set a password for the partner.');
 ensure(b.days.length===0||b.slots.length,422,'Add a slot or clear all working days.');
 ensure(new Set(b.days).size===b.days.length&&new Set(b.services.map(x=>x[0].toLowerCase())).size===b.services.length,422,'Remove repeated working days or services.');
 const slots=b.slots.map(s=>({id:s.id||randomUUID(),start:s.start,end:s.end,period:s.period,surchargePaise:paise(s.surcharge)})).sort((x,y)=>parseTime(x.start)-parseTime(y.start));
 ensure(new Set(slots.map(s=>s.id)).size===slots.length&&slots.every((x,i)=>x.start<x.end&&(!i||slots[i-1].end<=x.start)),422,'Slots must have valid, non-overlapping time ranges.');
 const partnerId=editing?req.params.id:randomUUID(), old=editing?await artists().findOne({id:partnerId}):null;
 ensure(!editing||old,404,'Partner not found.');
 // A deleted category may remain on its existing partner until reassigned or restored.
 // New assignments must reference a category that has not been deleted.
 const categoryUnchanged=old?.category===b.category;
 ensure(categoryUnchanged||await col('categories').findOne({name:b.category,deletedAt:{$exists:false}}),422,'Choose an existing category.');
 const collision=await acct().findOne({$or:[{email:b.email},{phone:b.phone}],...(old?{id:{$ne:old.accountId}}:{})},{projection:{_id:1}});
 ensure(!collision,409,'An account already uses that email or phone.');
 const profilePhoto=b.profilePhoto===undefined?old?.profilePhoto||null:await uploadPhoto(b.profilePhoto,old?.profilePhoto);
 const portfolioPhotos=b.portfolioPhotos===undefined?old?.portfolioPhotos||[]:(await Promise.all(b.portfolioPhotos.map(x=>uploadPhoto(x,old?.portfolioPhotos?.find(y=>y.url===x),true)))).filter(Boolean);
 // Undefined preserves the current document; null explicitly removes it.
 const newProof=b.idProof?await identityProof.upload(b.idProof,partnerId,ENV):null;
 if(newProof){
  // Grace period keeps an interrupted upload recoverable, without racing the save.
  try{await queueProofCleanup(newProof,new Date(Date.now()+60*60000));}
  catch(error){await identityProof.remove(newProof.fileId,ENV);throw error;}
 }
 const passwordHash=b.password?await bcrypt.hash(b.password,12):null;
 const accountId=old?.accountId||randomUUID();
 const displayPrice=b.displayPrice===undefined?undefined:b.displayPrice===null?null:{
  mode:b.displayPrice.mode,minPaise:paise(b.displayPrice.min),...(b.displayPrice.mode==='range'?{maxPaise:paise(b.displayPrice.max)}:{})
 };
 const fields={...(displayPrice!==undefined?{displayPrice}:{}),name:b.name,email:b.email,phone:b.phone,bio:b.bio,category:b.category,area:b.area,radius:b.radius,years:b.years,days:b.days,baseLocation:location,slots,profilePhoto,portfolioPhotos};
 await tx(async session=>{
  if(!categoryUnchanged){
   const category=await col('categories').updateOne({name:b.category,deletedAt:{$exists:false}},{$inc:{assignmentRevision:1}},{session});
   ensure(category.matchedCount,422,'Choose an existing category.');
  }
  if(editing){
   const current=await lockArtist(partnerId,session);ensure(current,404,'Partner not found.');
   if(b.idProof!==undefined&&current.identityProof)await queueProofCleanup(current.identityProof,timeNow(),session);
   await artists().updateOne({id:partnerId},{$set:change({...fields,...withServices(b.services,current.services),...(b.idProof!==undefined?{identityProof:newProof}:{})})},{session});
   await acct().updateOne({id:accountId},{$set:change({name:b.name,email:b.email,phone:b.phone,...(passwordHash?{passwordHash}:{})})},{session});
   if(passwordHash)await col('sessions').deleteMany({userId:accountId},{session});
  }else{
   const partnerNumber=await nextPartnerNumber(db,session);
   await acct().insertOne(stamp({id:accountId,name:b.name,email:b.email,phone:b.phone,passwordHash,role:'partner',artistId:partnerId}),{session});
   await artists().insertOne(stamp({id:partnerId,accountId,partnerNumber,...fields,...withServices(b.services),...(newProof?{identityProof:newProof}:{}),banned:false,featured:false,ratingAvg:0,ratingCount:0,leaveDates:[]}),{session});
  }
  if(newProof)await col('identityProofCleanup').deleteOne({_id:newProof.fileId},{session});
  if(b.idProof!==undefined)await audit(req,newProof?'Saved partner ID proof':'Removed partner ID proof',partnerId,session);
  await audit(req,editing?'Updated partner':'Created partner',partnerId,session);
 });
 if(b.idProof!==undefined)void cleanIdentityProofs();
 res.status(editing?200:201).json({ok:true,id:partnerId});
}
function installAdmin(){
 app.patch('/api/partner/leave',auth('partner'),csrf,async(req,res)=>{
  const {days}=get(z.object({days:z.array(dateStr).max(366)}),req.body);
  const upcoming=[...new Set(days.filter(d=>d>=today()))].sort();
  await tx(async session=>{
   const a=await lockArtist(req.me.artistId,session);ensure(a&&!a.banned,403,'Partner unavailable.');
   await artists().updateOne({id:a.id},{$set:change({leaveDates:upcoming})},{session});
  });res.json({ok:true,days:upcoming});
 });
 app.post('/api/admin/partners',auth('admin'),csrf,(req,res)=>savePartner(req,res,false));
 app.put('/api/admin/partners/:id',auth('admin'),csrf,(req,res)=>savePartner(req,res,true));
 app.get('/api/admin/partners/:id/id-proof',auth('admin'),limit(30,60000),async(req,res)=>{
  ensure(req.get('sec-fetch-site')!=='cross-site',403,'Open this document from your admin workspace.');
  const artist=await artists().findOne({id:req.params.id},{projection:{identityProof:1}});
  ensure(artist?.identityProof,404,'No ID proof document has been submitted.');
  const proof=artist.identityProof,bytes=await identityProof.retrieve(proof,req.params.id,ENV);
  await audit(req,'Viewed partner ID proof',req.params.id);
  res.set({'Cache-Control':'private, no-store, max-age=0','Pragma':'no-cache','Referrer-Policy':'no-referrer',
   'Content-Security-Policy':"sandbox; default-src 'none'; frame-ancestors 'none'",'X-Content-Type-Options':'nosniff',
   'Content-Type':proof.mime,'Content-Disposition':(proof.mime==='application/pdf'?'attachment':'inline')+'; filename="partner-id-proof.'+identityProof.EXT[proof.mime]+'"'});
  res.send(bytes);
 });
 app.patch('/api/admin/partners/:id/featured',auth('admin'),csrf,async(req,res)=>{
  const {featured}=get(z.object({featured:z.boolean()}),req.body);
  await tx(async session=>{
   const result=await artists().updateOne({id:req.params.id},{$set:change({featured})},{session});
   ensure(result.matchedCount,404,'Partner not found.');
   await audit(req,featured?'Featured artist on homepage':'Removed artist from homepage',req.params.id,session);
  });reply(req,res);
 });
 app.post('/api/admin/partners/:id/ban',auth('admin'),csrf,async(req,res)=>{
  const {banned}=get(z.object({banned:boolean}),req.body);
  await tx(async session=>{
   const a=await lockArtist(req.params.id,session);ensure(a,404,'Partner not found.');
   await artists().updateOne({id:a.id},{$set:change({banned})},{session});
   if(banned)await col('sessions').deleteMany({userId:a.accountId},{session});
   await booking().updateMany({artist:a.id,status:{$in:['Confirmed','On the way','In progress']},startAt:{$gt:timeNow()}},{$set:change({requiresAdminReview:banned})},{session});
   await audit(req,banned?'Banned partner; check upcoming bookings':'Unbanned partner',a.id,session);
  });reply(req,res);
 });
 app.post('/api/admin/users/:id/block',auth('admin'),csrf,async(req,res)=>{
  const {blocked}=get(z.object({blocked:boolean}),req.body);
  await tx(async session=>{
   const r=await acct().updateOne({id:req.params.id,role:'customer'},{$set:change({blocked})},{session});
   ensure(r.matchedCount,404,'Customer not found.');
   if(blocked)await col('sessions').deleteMany({userId:req.params.id},{session});
   await audit(req,blocked?'Blocked customer':'Unblocked customer',req.params.id,session);
  });reply(req,res);
 });
 app.post('/api/admin/users/:id/password',auth('admin'),csrf,loginLimit,async(req,res)=>{
  const b=get(z.object({password}),req.body),passwordHash=await bcrypt.hash(b.password,12);
  await tx(async session=>{
   const r=await acct().updateOne({id:req.params.id,role:{$in:['customer','partner']}},{$set:change({passwordHash})},{session});
   ensure(r.matchedCount,404,'Account not found.');
   await col('sessions').deleteMany({userId:req.params.id},{session});
   await audit(req,'Set replacement password',req.params.id,session);
  });reply(req,res);
 });
 app.post('/api/admin/categories',auth('admin'),csrf,async(req,res)=>{
  const {name}=get(z.object({name:text(45)}),req.body);
  await tx(async session=>{
   const key=name.toLowerCase(),existing=await col('categories').findOne({key},{session});
   if(existing){
    ensure(existing.deletedAt,409,'That category already exists.');
    // Keep the original spelling so existing partner references remain valid.
    await col('categories').updateOne({_id:existing._id},{$set:change({visible:true,addedAt:timeNow()}),$unset:{deletedAt:''}},{session});
    await audit(req,'Restored category',existing.name,session);
   }else{
    await col('categories').insertOne(stamp({name,key,visible:true}),{session});
    await audit(req,'Created category',name,session);
   }
  });
  res.status(201).json({ok:true});
 });
 app.patch('/api/admin/categories/:name',auth('admin'),csrf,async(req,res)=>{
  const {visible}=get(z.object({visible:boolean}),req.body);
  await tx(async session=>{
   const r=await col('categories').updateOne({name:req.params.name,deletedAt:{$exists:false}},{$set:change({visible})},{session});ensure(r.matchedCount,404,'Category not found.');
   await audit(req,visible?'Showed category':'Hid category',req.params.name,session);
  });reply(req,res);
 });
 app.delete('/api/admin/categories/:name',auth('admin'),csrf,async(req,res)=>{
  await tx(async session=>{
   // Preserve the category key (including built-in categories across restarts).
   // Existing partner and booking records remain intact.
   const r=await col('categories').updateOne({name:req.params.name,deletedAt:{$exists:false}},{$set:change({visible:false,deletedAt:timeNow()})},{session});
   ensure(r.matchedCount,404,'Category not found.');
   await audit(req,'Deleted category',req.params.name,session);
  });reply(req,res);
 });
 app.post('/api/admin/reviews/:id/visibility',auth('admin'),csrf,async(req,res)=>updateReview(req,res,false));
 app.delete('/api/admin/reviews/:id',auth('admin'),csrf,async(req,res)=>updateReview(req,res,true));
}
async function updateReview(req,res,remove){
 const b=remove?null:get(z.object({hidden:boolean}),req.body);
 await tx(async session=>{
  const review=await col('reviews').findOne({id:req.params.id},{session});ensure(review,404,'Review not found.');
  await lockArtist(review.artistId,session);
  if(remove){await col('reviews').updateOne({id:review.id},{$set:change({hidden:true,deleted:true,text:'',name:''})},{session});}
  else{ensure(!review.deleted,409,'Review was removed.');await col('reviews').updateOne({id:review.id},{$set:change({hidden:b.hidden})},{session});}
  await refreshRating(review.artistId,session);
  await audit(req,remove?'Removed review':b.hidden?'Hid review':'Restored review',review.id,session);
 });reply(req,res);
}
// Booking notification events are projected into a compact, indexed collection.
// The indexed catch-up scan is shared by the process, not repeated over 90 days
// by every open tab. Receipts retain their original deterministic IDs.
const NOTIFICATION_RETENTION=90*86400000;
const NOTIFICATION_OVERLAP=2*60000; // overlaps the normal Mongo transaction lifetime
const NOTIFICATION_REPAIR=30*60000;
const notificationReceipts=()=>col('notificationReceipts');
const notificationIndex=()=>col('bookingNotificationIndex');
const notificationCache=new Map();
let notificationSync=null,notificationWatermark=null,notificationRepairAt=0,notificationVersion=0;
const notificationProjection={_id:0,id:1,userId:1,artist:1,status:1,paidAt:1,confirmedAt:1,completedAt:1,cancelledAt:1,cancelRequestedAt:1,statusChangedAt:1,refundStatus:1,refundStatusChangedAt:1,updatedAt:1};
function indexedNotificationEvents(b,since,now){
 const items=[];
 if(!visibleBooking(b))return items;
 const add=(kind,at)=>{
  if(!(at instanceof Date)||!Number.isFinite(+at)||at<since||at>now)return;
  items.push({id:digest(JSON.stringify([b.id,kind,+at])),kind,at});
 };
 add('confirmed',b.confirmedAt);add('complete',b.completedAt);add('cancelled',b.cancelledAt);
 add('cancel_request',b.cancelRequestedAt);
 if(b.statusChangedAt&&![b.confirmedAt,b.completedAt,b.cancelledAt].some(d=>d&&+d===+b.statusChangedAt))add('status_'+displayBookingStatus(b),b.statusChangedAt);
 if(['Pending','Processed','Failed'].includes(b.refundStatus))add('refund_'+b.refundStatus,b.refundStatusChangedAt);
 return items;
}
function notificationView(me,event){
 const {id,bookingId,kind,at}=event;
 let title,message;
 if(kind==='confirmed'){title=me.role==='customer'?'Booking confirmed':'New order';message=me.role==='customer'?'Your booking is confirmed:':'A new confirmed order arrived:';}
 else if(kind==='complete'){title='Order completed';message='The service is complete for';}
 else if(kind==='cancelled'){title='Order cancelled';message='The booking was cancelled:';}
 else if(kind==='cancel_request'){title='Cancellation requested';message='The customer requested cancellation for';}
 else if(kind.startsWith('status_')){title='Order status updated';message='The order is now '+kind.slice(7).toLowerCase()+':';}
 else{title='Refund update';message={refund_Pending:'A refund is processing for',refund_Processed:'A refund was processed for',refund_Failed:'A refund needs attention for'}[kind];}
 return {id,bookingId,kind,at,title,message:message+' '+bookingId+'.',...(event.read!==undefined?{read:event.read,shown:event.shown}:{})};
}
const notificationOwner=me=>me.role==='customer'?{userId:me.id}:me.role==='partner'?{artist:me.artistId}:{};
const notificationKinds=me=>me.role==='customer'?{$ne:'cancel_request'}:me.role==='partner'?{$nin:['refund_Pending','refund_Processed','refund_Failed']}:{};
const notificationSince=async now=>{
 const settings=await col('sequences').findOne({_id:'booking-notifications'},{projection:{enabledAt:1}});
 return new Date(Math.max(+new Date(settings?.enabledAt||now),+now-NOTIFICATION_RETENTION));
};
async function syncNotificationIndex(){
 if(notificationSync)return notificationSync;
 const job=(async()=>{
  // Capture the watermark before reading, not afterwards. Delayed commits and
  // exact timestamp ties are covered by the overlapping indexed range.
  // A periodic streaming repair also recovers after unusually long transactions
  // or unexpected backdated writes. No real order/receipt is changed here.
  const now=timeNow(),since=await notificationSince(now);
  const repair=!notificationWatermark||+now-notificationRepairAt>=NOTIFICATION_REPAIR;
  const cutoff=repair?since:new Date(Math.max(+since,+notificationWatermark-NOTIFICATION_OVERLAP));
  const cursor=booking().find({paidAt:{$exists:true},updatedAt:{$gte:cutoff}},{projection:notificationProjection,batchSize:200}).sort({updatedAt:1});
  let changed=false,batch=[];
  const flush=async()=>{
   if(!batch.length)return;
   try{
    const result=await notificationIndex().bulkWrite(batch,{ordered:false});
    changed=changed||Boolean(result.modifiedCount||result.upsertedCount);
   }catch(e){
    // Another process may already have indexed a newer snapshot. The unique
    // booking ID rejects that older conditional upsert, but any other error
    // must leave the watermark untouched for a retry.
    if(!Array.isArray(e.writeErrors)||!e.writeErrors.length||e.writeErrors.some(x=>x.code!==11000)||e.writeConcernErrors?.length)throw e;
    changed=true;
   }
   batch=[];
  };
  try{
   for await(const b of cursor){
    if(!b.id||!(b.updatedAt instanceof Date))continue;
    const events=indexedNotificationEvents(b,since,now);
    const latestAt=events.reduce((last,e)=>e.at>last?e.at:last,new Date(0));
    // Empty projections explicitly replace stale events (e.g. cancellation
    // rejected/completion corrected), preserving existing receipt semantics.
    const sourceUpdatedAt=b.updatedAt,expiresAt=new Date(Math.max(+latestAt,+sourceUpdatedAt)+NOTIFICATION_RETENTION+86400000);
    batch.push({updateOne:{filter:{_id:b.id,$or:[{sourceUpdatedAt:{$lte:sourceUpdatedAt}},{sourceUpdatedAt:{$exists:false}}]},update:{$set:{bookingId:b.id,userId:b.userId,artist:b.artist,sourceUpdatedAt,events,latestAt,expiresAt}},upsert:true}});
    if(batch.length>=200)await flush();
   }
   await flush();
   notificationWatermark=now;
   if(repair)notificationRepairAt=+now;
  }finally{await cursor.close();if(changed){notificationVersion++;notificationCache.clear();}}
  return {since,now};
 })();
 notificationSync=job;
 try{return await job;}finally{if(notificationSync===job)notificationSync=null;}
}
function notificationPipeline(me,since,now){
 const kind=notificationKinds(me);
 const eventFilter={'events.at':{$gte:since,$lte:now}};
 if(Object.keys(kind).length)eventFilter['events.kind']=kind;
 return [
  {$match:{...notificationOwner(me),latestAt:{$gte:since}}},
  {$unwind:'$events'},
  {$match:eventFilter},
  {$project:{_id:0,id:'$events.id',bookingId:1,kind:'$events.kind',at:'$events.at',receiptKey:{$concat:[me.id,':','$events.id']}}},
  {$lookup:{from:'notificationReceipts',localField:'receiptKey',foreignField:'_id',as:'receipt'}},
  {$set:{read:{$ne:[{$ifNull:[{$arrayElemAt:['$receipt.readAt',0]},null]},null]},shown:{$ne:[{$ifNull:[{$arrayElemAt:['$receipt.shownAt',0]},null]},null]}}},
  {$unset:['receipt','receiptKey']}
 ];
}
async function notificationState(me){
 const {since,now}=await syncNotificationIndex(),key=JSON.stringify([me.id,me.role,me.artistId||'']),cached=notificationCache.get(key);
 // Reuse a bounded result across concurrent tabs. Mutating receipts or a
 // changed booking projection invalidates the cache; TTL bounds cross-process
 // receipt changes and expiry. No 90-day arrays are materialized in Node.
 if(cached&&cached.version===notificationVersion&&cached.until>Date.now())return cached.promise;
 const entry={version:notificationVersion,until:Date.now()+10000};
 entry.promise=(async()=>{
  const sort={$sort:{at:-1,id:1}};
  const pipeline=[...notificationPipeline(me,since,now),{$facet:{
   count:[{$match:{read:false}},{$group:{_id:'$bookingId'}},{$count:'value'}],
   unread:[{$match:{read:false}},sort,{$limit:100}],
   items:[sort,{$limit:12}],
   pending:[{$match:{read:false,shown:false}},sort,{$limit:4}]
  }}];
  const [data]=await notificationIndex().aggregate(pipeline,{allowDiskUse:true}).toArray();
  const activity=me.role==='admin'?await col('auditLogs').find({},{projection:{_id:0,action:1,target:1,createdAt:1}}).sort({createdAt:-1}).limit(5).toArray():[];
  return {unreadCount:data?.count[0]?.value||0,unread:(data?.unread||[]).map(e=>notificationView(me,e)),items:(data?.items||[]).map(e=>notificationView(me,e)),pending:me.role==='admin'?[]:(data?.pending||[]).map(e=>notificationView(me,e)),activity};
 })();
 // Bound the number of per-account snapshots even with many distinct accounts.
 for(const [k,v] of notificationCache)if(v.until<=Date.now())notificationCache.delete(k);
 if(notificationCache.size>=256)notificationCache.delete(notificationCache.keys().next().value);
 notificationCache.set(key,entry);
 try{return await entry.promise;}catch(error){if(notificationCache.get(key)===entry)notificationCache.delete(key);throw error;}
}
function installNotifications(){
 app.get('/api/notifications',auth('customer','partner','admin'),async(req,res)=>res.json(await notificationState(req.me)));
 const payload=z.object({ids:z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(100)});
 const readPayload=z.union([payload,z.object({bookingIds:z.array(z.string().min(1).max(100)).max(100)})]);
 const touch=async(me,mode,ids,bookingIds)=>{
  const {since,now}=await syncNotificationIndex(),kind=notificationKinds(me);
  const filter={...notificationOwner(me),latestAt:{$gte:since},...(bookingIds?{_id:{$in:[...new Set(bookingIds)]}}:{'events.id':{$in:[...new Set(ids)]}})};
  const allowed=new Set(ids||[]),result=[];
  const rows=notificationIndex().find(filter,{projection:{_id:0,bookingId:1,events:1}});
  for await(const b of rows){
   for(const e of b.events){
    if(e.at<since||e.at>now||(!bookingIds&&!allowed.has(e.id))||(kind.$ne===e.kind)||kind.$nin?.includes(e.kind))continue;
    const event=notificationView(me,{...e,bookingId:b.bookingId});
    const _id=me.id+':'+e.id,at=timeNow();
    const insert={userId:me.id,eventId:e.id,expiresAt:new Date(+e.at+NOTIFICATION_RETENTION+86400000)};
    if(mode==='claim'){
     // The unique ID and conditional write permit one winning tab/device.
     try{
      const r=await notificationReceipts().updateOne({_id,readAt:{$exists:false},shownAt:{$exists:false}},{$setOnInsert:insert,$set:{shownAt:at}},{upsert:true});
      if(r.upsertedCount||r.modifiedCount)result.push(event);
     }catch(e){if(e.code!==11000)throw e;}
    }else{
     try{await notificationReceipts().updateOne({_id},{$setOnInsert:insert,$set:{readAt:at}},{upsert:true});}
     catch(e){if(e.code!==11000)throw e;await notificationReceipts().updateOne({_id},{$set:{readAt:at}});}
     result.push(event);
    }
   }
  }
  notificationCache.delete(JSON.stringify([me.id,me.role,me.artistId||'']));
  return result;
 };
 app.post('/api/notifications/read',auth('customer','partner','admin'),csrf,async(req,res)=>{
  const {ids,bookingIds}=get(readPayload,req.body);
  const items=await touch(req.me,'read',ids,bookingIds);res.json({ids:items.map(e=>e.id)});
 });
 app.post('/api/notifications/claim',auth('customer','partner'),csrf,async(req,res)=>{
  const {ids}=get(payload,req.body);res.json({items:await touch(req.me,'claim',ids.slice(0,4))});
 });
}

async function indexes(){
 // Explicitly create collections before any transaction, including on Atlas.
 const list=['users','partners','bookings','categories','sessions','reviews','auditLogs','unservedPincodes','sequences','mailOutbox','notificationReceipts','bookingNotificationIndex','identityProofCleanup','partnerInterests'];
 for(const name of list){
  try{await db.createCollection(name);}catch(e){if(e.code!==48)throw e;}
 }
 const unique={unique:true},sparse={unique:true,sparse:true};
 await Promise.all([
  acct().createIndexes([{key:{id:1},...unique},{key:{email:1},...unique},{key:{phone:1},...unique}]),
  artists().createIndexes([{key:{id:1},...unique},{key:{baseLocation:'2dsphere'}}]),
  booking().createIndexes([{key:{id:1},...unique},{key:{razorpayOrderId:1},...sparse},{key:{razorpayPaymentId:1},...sparse},{key:{userId:1,createdAt:-1}},{key:{artist:1,startAt:1}},{key:{status:1,holdUntil:1}},{key:{userId:1,status:1,holdUntil:1}}]),
  booking().createIndexes([{key:{updatedAt:-1}},{key:{userId:1,updatedAt:-1}},{key:{artist:1,updatedAt:-1}}]),
  notificationReceipts().createIndexes([{key:{userId:1}},{key:{expiresAt:1},expireAfterSeconds:0}]),
  notificationIndex().createIndexes([{key:{latestAt:-1}},{key:{userId:1,latestAt:-1}},{key:{artist:1,latestAt:-1}},{key:{'events.id':1}},{key:{expiresAt:1},expireAfterSeconds:0}]),
  col('auditLogs').createIndex({createdAt:-1}),
  col('partnerInterests').createIndexes([{key:{id:1},...unique},{key:{contactKey:1},...unique},{key:{createdAt:-1,id:1}},{key:{status:1,createdAt:-1,id:1}}]),
  col('categories').createIndex({key:1},unique),
  col('mailOutbox').createIndex({mode:1,status:1,nextAttemptAt:1}),
  col('sessions').createIndexes([{key:{hash:1},...unique},{key:{expiresAt:1},expireAfterSeconds:0},{key:{userId:1}}]),
  col('unservedPincodes').createIndex({pin:1},unique),
  col('reviews').createIndexes([{key:{id:1},...unique},{key:{bookingId:1},...unique},{key:{artistId:1,hidden:1}}])
 ]);
}
async function createAdmin(){
 const b=get(z.object({email,phone,password,name:opt(100)}),{email:ENV.ADMIN_EMAIL,phone:ENV.ADMIN_PHONE,password:ENV.ADMIN_PASSWORD,name:ENV.ADMIN_NAME});
 await acct().insertOne(stamp({id:randomUUID(),name:b.name||'Admin',email:b.email,phone:b.phone,role:'admin',passwordHash:await bcrypt.hash(b.password,12)}));
 console.log('Admin account created. Remove ADMIN_PASSWORD from the environment after setup.');
}
async function start(){
 const cli=process.argv[2];
 const gmail=gmailConfig(ENV);
 const mailTransport=gmail?createGmailTransport(gmail):null;
 const mode=String(ENV.RAZORPAY_MODE||'test').trim();
 if(cli==='mail-verify'||cli==='mail-test'){
  ensure(gmail,500,'Set GMAIL_USER and GMAIL_APP_PASSWORD in .env first.');
  try{
   if(cli==='mail-verify'){
    await mailTransport.verify();
    console.log('Gmail SMTP authentication succeeded. No email was sent.');
   }else{
    const info=await mailTransport.sendMail({
     from:{name:'Find Your Artist',address:gmail.user},to:{address:gmail.user},
     subject:'Find Your Artist SMTP setup test',
     text:'This test was sent only to the configured Gmail address. No booking or payment was created.'
    });
    ensure(info?.accepted?.length===1,502,'Gmail did not accept the test email.');
    console.log('Gmail accepted the test email. Check your inbox and spam folder.');
   }
  }catch(e){
   if(e?.code==='EAUTH')ensure(false,503,'Gmail rejected sign-in. Check 2-Step Verification, the Gmail address and the App Password.');
   ensure(false,503,'Gmail SMTP check failed. Check SMTP connectivity (port 465), Google account restrictions, and credentials.');
  }finally{mailTransport.close()}
  return;
 }
 validateRazorpayConfig(ENV);
 ensure(mode!=='live'||(PROD&&secure&&!/^(?:localhost|127\.|0\.0\.0\.0|\[?::1\]?$)/i.test(new URL(APP_ORIGIN).hostname)),500,'Razorpay live mode requires NODE_ENV=production and an HTTPS public APP_ORIGIN.');
 if(cli==='payments-verify'){
  const gateway=createRazorpayGateway(ENV);
  await gateway.verifyAccount();
  console.log('Razorpay '+gateway.mode+' API authentication succeeded. No order or payment was created. Verify webhook delivery separately.');
  return;
 }
 ensure(ENV.MONGODB_URI,500,'Set MONGODB_URI before starting.');
 ensure(!PROD||secure,500,'Production requires an HTTPS APP_ORIGIN.');
 await mongoose.connect(ENV.MONGODB_URI,{dbName:ENV.MONGODB_DB||'find_your_artist',serverSelectionTimeoutMS:6500,maxPoolSize:20,autoIndex:false});
 db=mongoose.connection.db;
 if(mode==='live'){
  const testBooking=await booking().findOne({razorpayOrderId:{$exists:true},razorpayMode:{$ne:'live'}},{projection:{_id:1}});
  ensure(!testBooking,500,'Use a separate production database for Razorpay live mode; test orders exist in this database.');
 }
 await indexes();
 await initializePartnerCodes(db,tx);
 // On the first upgraded startup, do not flood staff with historic notifications.
 await col('sequences').updateOne({_id:'booking-notifications'},{$setOnInsert:{enabledAt:timeNow()}},{upsert:true});
 await col('sequences').updateOne({_id:'bookings'},{$setOnInsert:{value:0}},{upsert:true});
 if(cli==='create-admin'){try{await createAdmin();}finally{await mongoose.disconnect()}return;}
 const mail=installBookingMail({db,config:gmail,transport:mailTransport,origin:APP_ORIGIN,mode});
 if(cli==='mail-retry'){
  try{
   ensure(gmail,500,'Gmail is not configured. Set GMAIL_USER and GMAIL_APP_PASSWORD.');
   console.log('Booking email queue results:',JSON.stringify(await mail.retry()));
  }finally{mailTransport?.close();await mongoose.disconnect();}
  return;
 }
 dummyHash=await bcrypt.hash(token(),12);
 for(const name of ['Makeup','Mehndi','Nails','Hair'])await col('categories').updateOne({key:name.toLowerCase()},{$setOnInsert:stamp({name,key:name.toLowerCase(),visible:true})},{upsert:true});
 const payment=installPayments(app,{db,auth,csrf,tx,holdAvailable,lockHold,releaseHold,ensure,ENV,express,audit,onConfirmed:mail.enqueue,afterConfirmed:mail.kick});
 // The signed raw Razorpay webhook was registered before these parsers.
 // Only authenticated, CSRF-checked admin partner saves may parse upload JSON;
 // 10 MiB covers a 5 MiB proof encoded as base64 plus the compressed portfolio.
 // Guests and normal API requests are limited to 32 KiB; compressed bodies are
 // not accepted, and static files never pass through a JSON parser.
 app.use('/api',cookieParser(),sessionMiddleware);
 const uploadJson=express.json({limit:'10mb',inflate:false});
 app.post('/api/admin/partners',auth('admin'),csrf,limit(20,60000),uploadJson);
 app.put('/api/admin/partners/:id',auth('admin'),csrf,limit(24,60000),uploadJson);
 app.use('/api',express.json({limit:'32kb',inflate:false}));
 payment.mountRoutes();
 installCore(payment);
 installContact(gmail,mailTransport);
 installPartnerInterests();
 installAdmin();
 installNotifications();
 void cleanIdentityProofs();
 setInterval(cleanIdentityProofs,30*60000).unref();
 app.use('/api',(req,res)=>res.status(404).json({error:'This route does not exist.'}));
 app.use('/vendor/maplibre',express.static(path.join(__dirname,'node_modules','maplibre-gl','dist'),{fallthrough:false,maxAge:'1d'}));
 app.use('/vendor/leaflet',express.static(path.join(__dirname,'node_modules','leaflet','dist'),{fallthrough:false,maxAge:'1d'}));
 app.use(express.static(PUBLIC,{index:'index.html',dotfiles:'deny',setHeaders:(res,file)=>{if(/\.(?:webp|png|jpe?g|svg|woff2)$/i.test(file))res.set('Cache-Control','public, max-age=3600');}}));
 app.use((req,res)=>res.status(404).sendFile(path.join(PUBLIC,'404.html')));
 app.use((err,req,res,next)=>{
  if(res.headersSent)return next(err);
  if(err instanceof z.ZodError)return res.status(400).json({error:err.issues.slice(0,3).map(x=>x.path.join('.')+': '+x.message).join('; ')});
  if(err.code===11000)return res.status(409).json({error:'That record already exists.'});
  const status=(Number.isInteger(err.status)&&err.status>=400&&err.status<=599)?err.status:500;
  const code=err.publicCode|| (status>=500?'SERVER_ERROR':undefined);
  const reference=status>=500?randomUUID().slice(0,12):undefined;
  if(reference){
   const route=typeof req.route?.path==='string'?req.route.path:'(unmatched route)';
   console.error('Request failed',req.method,route,'http='+status,'code='+code,'ref='+reference,
    ...(err.operation?['operation='+err.operation]:[]),
    ...(err.providerStatus?['upstream='+err.providerStatus]:[]),
    ...(err.networkCode?['network='+err.networkCode]:[]));
  }
  res.status(status).json({error:status===413?'Request body is too large.':status>=500&&!err.status?'The server could not complete this request.':status===400&&err.type==='entity.parse.failed'?'Invalid JSON.':err.status?err.message:'Request failed.',
   ...(code?{code}:{}),...(reference?{reference}:{})});
 });
 const server=app.listen(PORT,ENV.HOST||'0.0.0.0',()=>{
  console.log('Find Your Artist listening on port '+PORT);
  mail.start();
 });
 process.once('SIGTERM',()=>{mail.stop();server.close(()=>mongoose.disconnect().finally(()=>process.exit()));});
}
start().catch(async e=>{
 const reason=e instanceof z.ZodError?e.issues.map(x=>x.path.join('.')+': '+x.message).join('; '):e.code===11000?'That account already exists.':e.status?e.message:e.name;
 console.error(process.argv[2]==='payments-verify'?'Razorpay verification failed:':'Could not start Find Your Artist:',reason, e.publicCode?'['+e.publicCode+']':'',e.providerStatus?'upstream='+e.providerStatus:'',e.operation?'operation='+e.operation:'',e.networkCode?'network='+e.networkCode:'');
 await mongoose.disconnect().catch(()=>{});
 process.exitCode=1;
});

// Razorpay Standard Checkout: https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/
// New customer cancellation requests snapshot the appointment-based refund entitlement.
function appointmentCancellationPolicy(startAt,requestedAt,advancePaise){
 const remaining=+new Date(startAt)-+new Date(requestedAt);
 if(!startAt||!requestedAt||!Number.isFinite(remaining)||remaining<0||!Number.isSafeInteger(advancePaise)||advancePaise<0)return null;
 const percent=remaining<=48*3600000?0:remaining<=7*86400000?50:100;
 return {version:'appointment-v2',percent,amountPaise:Math.floor(advancePaise*percent/100),requestedAt:new Date(requestedAt),startAt:new Date(startAt)};
}
function cancellationPolicyFor(o){
 if(!o?.cancelRequestedAt||o.cancelReason!=='Customer cancelled')return null;
 if(o.cancellationPolicy){
  const p=o.cancellationPolicy;
  const original=appointmentCancellationPolicy(p.startAt,p.requestedAt,o.advancePaise);
  // Do not recompute against a later appointment or review date. Invalid or
  // unknown snapshots require staff review rather than guessing an entitlement.
  return p.version==='appointment-v2'&&original&&+new Date(p.requestedAt)===+new Date(o.cancelRequestedAt)&&original.percent===p.percent&&original.amountPaise===p.amountPaise?original:null;
 }
 // Requests already recorded before the policy revision keep their old terms.
 const elapsed=+new Date(o.cancelRequestedAt)-+new Date(o.confirmedAt);
 if(!o.confirmedAt||!Number.isFinite(elapsed)||elapsed<0||!Number.isSafeInteger(o.advancePaise)||o.advancePaise<0)return null;
 const percent=elapsed<48*3600000?100:elapsed<7*86400000?50:0;
 return {version:'confirmation-v1',percent,amountPaise:Math.floor(o.advancePaise*percent/100),requestedAt:new Date(o.cancelRequestedAt)};
}
// API: https://razorpay.com/docs/api/orders/create/ and https://razorpay.com/docs/api/payments/fetch-with-id/
// Order reconciliation: https://razorpay.com/docs/api/payments/fetch-payments-orders/
// Webhooks: https://razorpay.com/docs/webhooks/validate-test/
// Startup validation is local only: it never pings the provider or creates an order.
function validateRazorpayConfig(env=process.env) {
 const {RAZORPAY_KEY_ID:keyId,RAZORPAY_KEY_SECRET:keySecret,RAZORPAY_WEBHOOK_SECRET:webhookSecret,RAZORPAY_PREVIOUS_WEBHOOK_SECRET:previousWebhookSecret}=env;
 const mode=env.RAZORPAY_MODE||'test';
 const bad=message=>{throw Object.assign(new Error(message),{status:500,code:'RAZORPAY_CONFIG'});};
 if(mode!=='test'&&mode!=='live')bad('RAZORPAY_MODE must be test or live.');
 const configured=[keyId,keySecret,webhookSecret].filter(v=>typeof v==='string'&&v.trim()).length;
 if((configured>0&&configured<3)||((mode==='live'||previousWebhookSecret)&&configured!==3))
  bad('Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET together.');
 if(configured&&(!new RegExp('^rzp_'+mode+'_[a-zA-Z0-9]+$').test(keyId)||(keySecret.trim()!==keySecret||webhookSecret.trim()!==webhookSecret)))
  bad('RAZORPAY_KEY_ID must match RAZORPAY_MODE; remove stray whitespace from payment credentials.');
 if(mode==='live'){
  let origin;
  try {origin=new URL(env.APP_ORIGIN);}catch {/* validated below */}
  if(origin?.protocol!=='https:'||['localhost','127.0.0.1','[::1]'].includes(origin.hostname))
   bad('Live Razorpay requires a public HTTPS APP_ORIGIN.');
 }
 return {mode,keyId,keySecret,webhookSecret,previousWebhookSecret,enabled:configured===3};
}
function createRazorpayGateway(env=process.env,fetchImpl=globalThis.fetch) {
 const {createHmac,timingSafeEqual}=require('node:crypto');
 const {mode,keyId,keySecret,webhookSecret,previousWebhookSecret,enabled}=validateRazorpayConfig(env);
 const error=(status,message)=>Object.assign(new Error(message),{status,statusCode:status});
 const id=(value,prefix)=>typeof value==='string'&&new RegExp('^'+prefix+'_[a-zA-Z0-9]{1,64}$').test(value);
 const signature=(secret,body,value)=>{
  if(!secret||typeof value!=='string'||!/^[0-9a-f]{64}$/i.test(value))return false;
  const expected=createHmac('sha256',secret).update(body).digest();
  return timingSafeEqual(expected,Buffer.from(value,'hex'));
 };
 function upstreamError(status,publicCode,message,details={}){
  return Object.assign(error(status,message),{publicCode,...details});
 }
 async function request(path,method='GET',body,idempotency) {
  const operation=path==='/orders'&&method==='POST'?'create_order':path==='/orders?count=1'?'check_credentials':path.endsWith('/refund')&&method==='POST'?'request_refund':'read_payment_state';
  if(!enabled)throw upstreamError(503,'RAZORPAY_NOT_CONFIGURED','Online checkout is not configured.',{operation});
  let response;
  try {
   response=await fetchImpl('https://api.razorpay.com/v1'+path,{
    method,redirect:'error',signal:AbortSignal.timeout(8000),
    headers:{Authorization:'Basic '+Buffer.from(keyId+':'+keySecret).toString('base64'),
     'Accept':'application/json',...(body?{'Content-Type':'application/json'}:{}),...(idempotency?{'X-Refund-Idempotency':idempotency}:{})},
    ...(body?{body:JSON.stringify(body)}:{})
   });
  } catch(e){
   const allowed=['ENOTFOUND','EAI_AGAIN','ECONNRESET','ECONNREFUSED','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UNABLE_TO_VERIFY_LEAF_SIGNATURE','SELF_SIGNED_CERT_IN_CHAIN','CERT_HAS_EXPIRED'];
   const networkCode=allowed.includes(e?.cause?.code)?e.cause.code:e?.name==='TimeoutError'?'TIMEOUT':undefined;
   throw upstreamError(503,'RAZORPAY_NETWORK','The server could not reach Razorpay. Try again shortly.',{operation,networkCode});
  }
  const data=await response.json().catch(()=>null);
  if(!response.ok){
   const details={providerStatus:response.status,operation};
   const meta=data?.error, desc=String(meta?.description||'');
   // Provider descriptions can echo request data; keep diagnostics safe for production logs.
   console.error('Razorpay rejected:', operation, response.status, /^([A-Z_]{1,40})$/.test(String(meta?.code||''))?meta.code:'UNKNOWN');
   if(response.status===401||/authentication failed|invalid api key|api key (?:provided )?is invalid|invalid key id|invalid credentials/i.test(desc))
    throw upstreamError(502,'RAZORPAY_AUTH','Razorpay rejected the credentials. Check that the key ID and secret are from the same account and mode.',details);
   if(response.status===403||/account.{0,24}(?:not activated|disabled|suspended)|not authorised|not authorized|permission denied|access denied|kyc/i.test(desc))
    throw upstreamError(502,'RAZORPAY_ACCESS','Razorpay did not allow this request. Check your account and payment mode in the Razorpay Dashboard.',details);
   if(operation==='create_order'&&(meta?.field==='receipt'||/receipt.{0,50}(?:duplicate|already|unique)/i.test(desc)))
    throw upstreamError(502,'RAZORPAY_RECEIPT','Razorpay rejected the order reference. Retry checkout with a new payment attempt.',details);
   if(operation==='create_order'&&meta?.field==='amount')
    throw upstreamError(502,'RAZORPAY_AMOUNT','Razorpay rejected the advance amount. Ask support to check the service price and account limits.',details);
   // Only a safe category and HTTP status leave the provider boundary. Never expose raw responses.
   if(response.status===429||response.status>=500||response.status===409)
    throw upstreamError(503,'RAZORPAY_UNAVAILABLE','Razorpay is temporarily unable to complete this request. Try again shortly.',details);
   throw upstreamError(502,'RAZORPAY_REQUEST_REJECTED','Razorpay rejected the request. Ask support to check the payment setup.',details);
  }
  if(!data||typeof data!=='object')
   throw upstreamError(502,'RAZORPAY_RESPONSE','Razorpay returned an unreadable response. Try again shortly.',{operation});
  return data;
 }
 const requireId=(v,prefix)=>{
  if(!id(v,prefix))throw error(400,'Invalid payment identifier.');
  return v;
 };
 async function createOrder(amount,receipt) {
  if(!Number.isSafeInteger(amount)||amount<100||typeof receipt!=='string'||receipt.length>40)
   throw error(422,'Online advance must be at least ₹1.');
  const order=await request('/orders','POST',{amount,currency:'INR',receipt,partial_payment:false});
  if(order.amount!==amount||order.currency!=='INR'||!id(order.id,'order')||order.receipt!==receipt)
   throw upstreamError(502,'RAZORPAY_ORDER_MISMATCH','Razorpay returned an order that did not match the booking. No checkout was opened.',{operation:'create_order'});
  return order;
 }
 async function paymentFor(paymentId){
  requireId(paymentId,'pay');
  const payment=await request('/payments/'+paymentId);
  if(payment.id!==paymentId||!id(payment.order_id,'order'))throw error(502,'Payment provider returned an invalid payment.');
  return payment;
 }
 async function paymentsForOrder(orderId){
  requireId(orderId,'order');
  const collection=await request('/orders/'+orderId+'/payments');
  if(!Array.isArray(collection?.items)||collection.items.some(p=>p?.order_id!==orderId||!id(p?.id,'pay')))
   throw upstreamError(502,'RAZORPAY_RESPONSE','Razorpay returned an invalid payment collection. Try again shortly.',{operation:'read_payment_state'});
  return collection.items;
 }
 function verifyCheckout(expectedOrderId,body){
  if(!enabled)throw error(503,'Online payments are not configured.');
  const paymentId=requireId(body?.razorpay_payment_id,'pay');
  requireId(expectedOrderId,'order');
  if(body.razorpay_order_id!==expectedOrderId||!signature(keySecret,expectedOrderId+'|'+paymentId,body.razorpay_signature))
   throw error(400,'Payment verification failed.');
  return paymentId;
 }
 function parseWebhook(raw,sig){
  if(!enabled)throw error(503,'Online payments are not configured.');
  if(!Buffer.isBuffer(raw)||(!signature(webhookSecret,raw,sig)&&!signature(previousWebhookSecret,raw,sig)))throw error(400,'Invalid payment webhook signature.');
  try{return JSON.parse(raw.toString('utf8'));}catch{throw error(400,'Invalid payment webhook.');}
 }
 async function requestRefund(paymentId,amount,receipt) {
  requireId(paymentId,'pay');
  if(!Number.isSafeInteger(amount)||amount<1||typeof receipt!=='string'||!/^[a-zA-Z0-9_-]{10,40}$/.test(receipt))
   throw error(422,'Invalid refund request.');
  const valid=r=>id(r?.id,'rfnd')&&r.payment_id===paymentId&&r.amount===amount&&r.receipt===receipt;
  let refund;
  try {refund=await request('/payments/'+paymentId+'/refund','POST',{amount,speed:'normal',receipt},receipt);}
  catch(e){
   if(e.providerStatus!==400)throw e;
   // Some duplicate receipt retries answer 400; look up the already accepted request.
   const existing=await request('/payments/'+paymentId+'/refunds?count=100');
   refund=existing.items?.find(valid);
   if(!refund)throw e;
  }
  if(!valid(refund))throw error(502,'Payment provider returned an invalid refund.');
  return refund;
 }
 async function refundFor(paymentId,refundId){
  requireId(paymentId,'pay');requireId(refundId,'rfnd');
  const refund=await request('/payments/'+paymentId+'/refunds/'+refundId);
  if(refund.id!==refundId||refund.payment_id!==paymentId)throw error(502,'Payment provider returned an invalid refund.');
  return refund;
 }
 async function verifyAccount(){
  const result=await request('/orders?count=1');
  if(!Array.isArray(result?.items))throw error(502,'Razorpay did not return a valid order collection.');
 }
 return {enabled,mode,keyId,verifyAccount,createOrder,paymentFor,paymentsForOrder,verifyCheckout,parseWebhook,requestRefund,refundFor,error,id};
}

function installPayments(app,{db,auth,csrf,tx,holdAvailable,lockHold,releaseHold,ensure,ENV,express,fetchImpl,audit,onConfirmed,afterConfirmed}) {
 const gateway=createRazorpayGateway({...process.env,...ENV},fetchImpl);
 const bookings=db.collection('bookings');
 const stamp=()=>new Date();
 const byId=(id,session)=>bookings.findOne({id},{session});
 const wrap=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res)).catch(next);
 // Orders made by the older test-only release are never queried with live credentials.
 const modeMatches=b=>(b.razorpayMode||'test')===gateway.mode;
 const requireMode=b=>ensure(modeMatches(b),409,'This booking was created in a different payment mode.');
 const statusResponse=(res,b)=>res.status(b.status==='Pending'||b.refundStatus==='Requested'||b.refundStatus==='Pending'?202:200)
  .json({id:b.id,status:b.status,paymentStatus:b.paymentStatus,refundStatus:b.refundStatus});


 async function createPayment(booking){
  ensure(booking?.status==='Pending'&&booking.holdUntil>stamp(),409,'This appointment hold expired.');
  ensure(gateway.enabled,503,'Online payments are not configured.');
  if(booking.razorpayOrderId)requireMode(booking);
  const order=booking.razorpayOrderId||(
   await gateway.createOrder(booking.advancePaise,booking.razorpayReceipt||booking.id)
  ).id;
  if(!booking.razorpayOrderId){
   const stored=await bookings.updateOne({id:booking.id,status:'Pending',holdUntil:{$gt:stamp()},razorpayOrderId:{$exists:false}},
    {$set:{razorpayOrderId:order,razorpayMode:gateway.mode,paymentStatus:'Awaiting payment',updatedAt:stamp()}});
   ensure(stored.modifiedCount===1,409,'This appointment hold is no longer available.');
  }
  return {key:gateway.keyId,order_id:order,amount:booking.advancePaise,currency:'INR'};
 }

 function newIntent(b,amountPaise,reason,mode,actor){
  return {amountPaise,reason,mode,actor,receipt:'refund-'+b.id,createdAt:stamp()};
 }

 // Record the refund request before calling Razorpay. Retrying uses the same
 // receipt and provider idempotency key; a timeout cannot generate a new refund.
 async function submitRefund(id){
  const b=await byId(id);
  if(!b?.refundIntent||!b.razorpayPaymentId||b.refundStatus==='Processed'||b.refundStatus==='Failed')return b;
  requireMode(b);
  const intent=b.refundIntent;
  const refund=b.razorpayRefundId
   ? await gateway.refundFor(b.razorpayPaymentId,b.razorpayRefundId)
   : await gateway.requestRefund(b.razorpayPaymentId,intent.amountPaise,intent.receipt);
  return reconcileRefund(b.razorpayPaymentId,refund);
 }

 // Serialize refunds and capture with the booking record. Distinct processed
 // refunds (including ones initiated in Razorpay Dashboard) are counted once.
 async function reconcileRefund(paymentId,refund){
  ensure(gateway.id(refund.id,'rfnd')&&refund.payment_id===paymentId&&refund.currency==='INR'&&Number.isSafeInteger(refund.amount)&&refund.amount>0,
   502,'Payment provider returned an invalid refund.');
  return tx(async session=>{
   const b=await bookings.findOne({razorpayPaymentId:paymentId},{session});
   if(!b||!modeMatches(b))return null;
   const old=b.processedRefunds||[],intent=b.refundIntent;
   const owned=intent?.receipt===refund.receipt||b.razorpayRefundId===refund.id;
   if(owned)ensure(intent&&refund.amount===intent.amountPaise,502,'Refund amount did not match the recorded request.');
   const set={};
   if(refund.status==='processed'&&!old.some(x=>x.id===refund.id)){
    const all=[...old,{id:refund.id,amountPaise:refund.amount}];
    const sum=all.reduce((n,x)=>n+x.amountPaise,0);
    ensure(sum<=b.advancePaise,502,'Refund total exceeds the recorded advance.');
    Object.assign(set,{processedRefunds:all,refundAmountPaise:sum,paymentStatus:sum===b.advancePaise?'Refunded':'Partially refunded'});
   }
   if(owned){
    set.razorpayRefundId=refund.id;
    const next={processed:'Processed',pending:'Pending',failed:'Failed'}[refund.status];
    if(next&&(b.refundStatus!=='Processed'||next==='Processed'))set.refundStatus=next;
   }else if(refund.status==='processed'&&!intent){
    set.refundStatus='Processed';
   }
   if(['pending','processed'].includes(refund.status)&&(owned&&intent?.mode==='admin'||b.cancelRequestedAt&&refund.status==='processed')&&['Confirmed','On the way','In progress'].includes(b.status)){
    Object.assign(set,{status:'Cancelled',cancelledAt:b.cancelledAt||stamp(),cancelReason:b.cancelReason||intent?.reason||'Refunded after cancellation request'});
   }
   if(!Object.keys(set).length)return b;
   set.updatedAt=stamp();
   if(set.refundStatus&&set.refundStatus!==b.refundStatus)set.refundStatusChangedAt=set.updatedAt;
   await bookings.updateOne({id:b.id},{$set:set},{session});
   return {...b,...set};
  });
 }

 async function settle(payment,b){
  requireMode(b);
  ensure(payment.order_id===b.razorpayOrderId&&payment.currency==='INR'&&payment.amount===b.advancePaise,
   400,'Payment does not match the booking.');
  if(!['captured','refunded'].includes(payment.status)||payment.captured!==true)return b;
  const recorded=await tx(async session=>{
   const live=await byId(b.id,session);
   ensure(live&&live.razorpayOrderId===payment.order_id,409,'The payment order is no longer attached to this booking.');
   requireMode(live);
   if(live.razorpayPaymentId){
    ensure(live.razorpayPaymentId===payment.id,409,'A different payment is already recorded for this booking.');
    return live;
   }
   const now=stamp();
  //  const active=!(payment.amount_refunded>0)&&live.status==='Pending'&&live.startAt>now&&(
  const active=!(payment.amount_refunded>0)&&['Pending','Checkout closed'].includes(live.status)&&live.startAt>now&&(
    await holdAvailable(live,session)||await lockHold(live,session)
   );
   const values={razorpayPaymentId:payment.id,paidAt:now,updatedAt:now,paymentStatus:'Captured'};
   if(active){
    Object.assign(values,{status:'Confirmed',confirmedAt:now});
   }else{
    const reason=live.cancelReason||'The appointment was no longer available when payment was captured.';
    Object.assign(values,{status:'Cancelled',cancelReason:reason,cancelledAt:live.cancelledAt||now});
    if(payment.amount_refunded>0){
     // A dashboard refund already exists; do not request the same funds again.
     values.refundStatus='Requires review';
    }else{
     values.refundStatus='Requested';
     values.refundIntent=newIntent(live,live.advancePaise,reason,'late_capture',null);
    }
    await releaseHold(live,session);
   }
   await bookings.updateOne({id:live.id},{$set:values,$unset:{holdUntil:''}},{session});
   const result={...live,...values,holdUntil:undefined};
   if(active&&onConfirmed)await onConfirmed(result,session);
   return result;
  });
  // This hook may be nudged by duplicate deliveries; its durable sends must be
  // idempotent. Provider retries never change the settled status because of mail.
  if(recorded.status==='Confirmed'&&afterConfirmed){
   try {await afterConfirmed(recorded);}catch(e){console.error('Booking confirmation follow-up failed',e?.name||'Error');}
  }
  if(recorded.refundIntent?.mode==='late_capture'&&recorded.refundStatus!=='Processed'&&recorded.refundStatus!=='Failed')return submitRefund(recorded.id);
  return recorded;
 }

 // Register BEFORE app's JSON parser. verified provider API responses are used
 // to reconcile state even if callback and duplicated webhooks run together.
 app.post('/api/razorpay/webhook',express.raw({type:'application/json',limit:'128kb',inflate:false}),wrap(async(req,res)=>{
  const event=gateway.parseWebhook(req.body,req.get('x-razorpay-signature'));
  if(event?.event==='payment.captured'){
   const raw=event.payload?.payment?.entity;
   if(gateway.id(raw?.id,'pay')&&gateway.id(raw?.order_id,'order')){
    const b=await bookings.findOne({razorpayOrderId:raw.order_id});
    if(b&&modeMatches(b))await settle(await gateway.paymentFor(raw.id),b);
   }
  }else if(['refund.created','refund.processed','refund.failed'].includes(event?.event)){
   const raw=event.payload?.refund?.entity;
   if(gateway.id(raw?.payment_id,'pay')&&gateway.id(raw?.id,'rfnd')){
    const gatewayRefund=await gateway.refundFor(raw.payment_id,raw.id);
    const recorded=await reconcileRefund(raw.payment_id,gatewayRefund);
    if(!recorded){
     // A refund notification may precede payment.captured. Resolve the
     // captured payment first, then account for the refund in this delivery.
     const p=await gateway.paymentFor(raw.payment_id);
     const b=await bookings.findOne({razorpayOrderId:p.order_id});
     if(b&&modeMatches(b)){await settle(p,b);await reconcileRefund(raw.payment_id,gatewayRefund);}
    }
   }
  }
  res.json({received:true});
 }));

 function mountRoutes(){
  app.post('/api/bookings/:id/verify',auth('customer'),csrf,wrap(async(req,res)=>{
   const b=await byId(req.params.id);
   ensure(b&&b.userId===req.me.id,404,'Booking not found.');
   ensure(b.razorpayOrderId,409,'Payment has not been started for this booking.');
   requireMode(b);
   const paymentId=gateway.verifyCheckout(b.razorpayOrderId,req.body);
   const result=await settle(await gateway.paymentFor(paymentId),b);
   statusResponse(res,result);
  }));

  app.post('/api/bookings/:id/payment-status',auth('customer'),csrf,wrap(async(req,res)=>{
   const b=await byId(req.params.id);
   ensure(b&&b.userId===req.me.id,404,'Booking not found.');
   ensure(b.razorpayOrderId,409,'Payment has not been started for this booking.');
   requireMode(b);
   if(b.razorpayPaymentId||!['Pending','Cancelled','Checkout closed'].includes(b.status))return statusResponse(res,b);
   // Single cross-process lookup lease per booking. Reading local state remains
   // cheap even if a customer retries immediately or opens multiple tabs.
   const leaseAt=stamp();
   const lease=await bookings.updateOne({id:b.id,razorpayPaymentId:{$exists:false},
    $or:[{paymentCheckedAt:{$exists:false}},{paymentCheckedAt:{$lt:new Date(+leaseAt-4000)}}]},
    {$set:{paymentCheckedAt:leaseAt}});
   if(!lease.modifiedCount)return statusResponse(res,await byId(b.id)||b);
   const all=await gateway.paymentsForOrder(b.razorpayOrderId);
   const captured=all.filter(p=>p.captured===true&&['captured','refunded'].includes(p.status));
   ensure(captured.length<=1,409,'Multiple captured payments require a support review.');
   const result=captured.length?await settle(await gateway.paymentFor(captured[0].id),b):await byId(b.id)||b;
   statusResponse(res,result);
  }));

  app.post('/api/bookings/:id/abandon',auth('customer'),csrf,wrap(async(req,res)=>{
   const b=await byId(req.params.id);
   ensure(b&&b.userId===req.me.id,404,'Booking not found.');
   if(b.status!=='Pending'||b.razorpayPaymentId){
    return res.json({checking:Boolean(b.razorpayPaymentId),released:b.status==='Checkout closed'});
   }
   ensure(b.razorpayOrderId,409,'This checkout cannot be closed yet.');
   requireMode(b);
   const all=await gateway.paymentsForOrder(b.razorpayOrderId);
   const captured=all.filter(p=>p.captured===true&&['captured','refunded'].includes(p.status));
   ensure(captured.length<=1,409,'Multiple captured payments require a support review.');
   if(captured.length){
    await settle(await gateway.paymentFor(captured[0].id),b);
    return res.json({checking:true,released:false});
   }
  //  if(all.some(p=>p.status==='authorized'))return res.json({checking:true,released:false});
  const inFlight=p=>p.status==='authorized'||(p.status==='created'&&Date.now()-p.created_at*1000<5*60000);
  if(all.some(inFlight))return res.json({checking:true,released:false});
   // CAS protects a concurrent webhook. A genuinely late capture after release
   // is reconciled and refunded by settle(), never used to displace a newer booking.
   const closed=await bookings.updateOne({id:b.id,status:'Pending',razorpayPaymentId:{$exists:false}},
    {$set:{status:'Checkout closed',paymentStatus:'Checkout closed',updatedAt:stamp()},$unset:{holdUntil:''}});
   return res.json({checking:!closed.modifiedCount,released:!!closed.modifiedCount});
  }));

  app.post('/api/bookings/:id/refund',auth('admin'),csrf,wrap(async(req,res)=>{
   ensure(gateway.enabled,503,'Online payments are not configured.');
   const b=await byId(req.params.id);
   ensure(b?.razorpayPaymentId,404,'No captured advance was found for this booking.');
   requireMode(b);
   const reason=typeof req.body?.reason==='string'?req.body.reason.trim():'';
   ensure(reason.length>=3&&reason.length<=280,422,'Enter a refund reason (3–280 characters).');
   const payment=await gateway.paymentFor(b.razorpayPaymentId);
   ensure(payment.order_id===b.razorpayOrderId&&payment.amount===b.advancePaise&&payment.currency==='INR'&&payment.captured===true,
    409,'The captured payment does not match this booking.');
   ensure(Number.isSafeInteger(payment.amount_refunded)&&payment.amount_refunded>=0,502,'Payment provider returned an invalid refund balance.');
   await tx(async session=>{
    const live=await byId(b.id,session);
    ensure(live?.razorpayPaymentId===b.razorpayPaymentId,409,'Payment state changed. Please reload.');
    if(live.refundIntent){
     ensure(req.body?.amountPaise==null||req.body.amountPaise===live.refundIntent.amountPaise,409,'A different refund is already recorded.');
     return;
    }
    ensure(!['Requested','Pending','Failed','Requires review'].includes(live.refundStatus),409,'An existing refund needs review before a new refund can be requested.');
    ensure(!(live.cancelRejectedAt&&!live.cancelRequestedAt&&['Confirmed','On the way','In progress','Completed'].includes(live.status)),409,'This cancellation request was rejected. A new request or an explicit admin cancellation is required before a refund.');
    if(req.body?.expectedCancelRequestedAt!=null){
     ensure(typeof req.body.expectedCancelRequestedAt==='string'&&live.cancelRequestedAt&&new Date(live.cancelRequestedAt).toISOString()===req.body.expectedCancelRequestedAt,409,'The cancellation request changed. Reload and review it again.');
    }
    // The customer's cancellation entitlement is fixed when the request is made.
    // Admin-only cancellations without a customer request keep their separate
    // reviewed refund action. An existing refund intent above remains idempotent.
    const refunded=Math.max(live.refundAmountPaise||0,payment.amount_refunded);
    const remaining=live.advancePaise-refunded,policy=cancellationPolicyFor(live);
    ensure(!live.cancellationPolicy||policy,409,'The recorded cancellation policy needs manual review. Contact support.');
    if(policy?.amountPaise===0)ensure(false,409,'Use the cancellation approval for a request with no refund due.');
    const due=policy?Math.max(0,policy.amountPaise-refunded):null;
    if(policy)ensure(due>0,409,'The policy refund is already covered. Review existing refunds before approving a cancellation.');
    const amount=req.body?.amountPaise??due??remaining;
    if(policy)ensure(amount===due,422,'Refund amount must match the recorded cancellation policy ('+(due/100).toFixed(2)+' INR still due).');
    ensure(Number.isSafeInteger(amount)&&amount>=1&&amount<=remaining,422,'Refund must be within the remaining captured advance.');
    const at=stamp(),set={refundIntent:newIntent(live,amount,reason,'admin',req.me.id),refundStatus:'Requested',updatedAt:at};
    await bookings.updateOne({id:live.id},{$set:set,$unset:{holdUntil:''}},{session});
    if(audit)await audit(req,'Refund requested',live.id,session);
   });
   const result=await submitRefund(b.id);
   res.status(result.refundStatus==='Requested'||result.refundStatus==='Pending'?202:200)
    .json({id:result.id,status:result.status,paymentStatus:result.paymentStatus,refundStatus:result.refundStatus,refundAmountPaise:result.refundAmountPaise||0});
  }));
 }
 return {createPayment,mountRoutes,submitRefund,paymentsEnabled:gateway.enabled,paymentsMode:gateway.mode};
}

// End Razorpay module

function installContact(config,transport){
 let sending=0;
 app.post('/api/contact',limit(5,15*60*1000),csrf,async(req,res)=>{
  ensure(req.is('application/json'),415,'Use the contact form to send a message.');
  const b=get(contactDef,req.body);
  if(b.website)return res.json({ok:true}); // Off-screen field; automated form fillers are silently discarded.
  ensure(config&&transport,503,'The contact form is temporarily unavailable. You can still email us directly.');
  ensure(sending<4,503,'The contact form is busy. Try again shortly or email us directly.');
  sending++;
  try{
   const info=await transport.sendMail({
    from:{name:'Find Your Artist',address:config.user},to:{address:CONTACT_INBOX},
    replyTo:{name:b.name,address:b.email},subject:'New message from Find Your Artist',
    text:['Name: '+b.name,'Email: '+b.email,'','Message:',b.message].join('\n')
   });
   if(!info?.accepted?.length)throw Error('Recipient not accepted.');
  }catch{
   ensure(false,502,'We couldn’t confirm your message was sent. Try again later or email us directly.');
  }finally{sending--;}
  res.json({ok:true});
 });
}

// Expressions of interest are private leads, not accounts. A same-contact
// retry leaves the original lead and admin disposition intact.
function installPartnerInterests(){
 const interests=()=>col('partnerInterests');
 app.post('/api/partner-interests',limit(5,15*60*1000),csrf,async(req,res)=>{
  ensure(req.is('application/json'),415,'Use the partner interest form to send your details.');
  const {website,...lead}=get(interestDef,req.body);
  if(website)return reply(req,res);
  const contactKey=digest(JSON.stringify([lead.email,lead.phone]));
  try{
   await interests().updateOne({contactKey},{$setOnInsert:stamp({id:randomUUID(),contactKey,...lead,status:'new'})},{upsert:true});
  }catch(e){if(e.code!==11000)throw e;} // Same successful response even on a concurrent duplicate.
  reply(req,res);
 });
 app.get('/api/admin/partner-interests',auth('admin'),limit(60,60000),async(req,res)=>{
  const {status,page}=get(z.object({status:interestStatus.optional(),page:z.coerce.number().int().min(0).max(100000).default(0)}),req.query);
  const size=25;
  const rows=await interests().find(status?{status}:{},{projection:{_id:0,id:1,name:1,phone:1,email:1,address:1,status:1,createdAt:1,updatedAt:1}})
   .sort({createdAt:-1,id:1}).skip(page*size).limit(size+1).toArray();
  res.json({interests:rows.slice(0,size),page,hasMore:rows.length>size});
 });
 app.patch('/api/admin/partner-interests/:id',auth('admin'),csrf,limit(60,60000),async(req,res)=>{
  const {status}=get(z.object({status:interestStatus}),req.body);
  await tx(async session=>{
   const lead=await interests().findOne({id:req.params.id},{session,projection:{status:1}});
   ensure(lead,404,'Partner interest not found.');
   if(lead.status===status)return;
   await interests().updateOne({id:req.params.id},{$set:change({status})},{session});
   await audit(req,'Partner interest marked '+status,req.params.id,session);
  });
  reply(req,res);
 });
}

// Gmail is optional. A confirmed booking remains confirmed if SMTP is down.
function gmailConfig(env){
 const user=String(env.GMAIL_USER||'').trim();
 const pass=String(env.GMAIL_APP_PASSWORD||'').replace(/\s+/g,'');
 if(!user&&!pass)return null;
 ensure(/^[A-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@gmail\.com$/i.test(user)&&/^[A-Z0-9]{16}$/i.test(pass),500,
  'Set GMAIL_USER to your Gmail address and GMAIL_APP_PASSWORD to a Google App Password, or leave both blank.');
 const testAddress=String(env.GMAIL_TEST_CUSTOMER_EMAIL||'').trim().toLowerCase();
 ensure(!testAddress||email.safeParse(testAddress).success,500,'GMAIL_TEST_CUSTOMER_EMAIL must be one valid email address or left blank.');
 return {user,pass,testCustomerEmail:testAddress||null};
}
function createGmailTransport(config){
 return require('nodemailer').createTransport({
  host:'smtp.gmail.com',port:465,secure:true,
  auth:{user:config.user,pass:config.pass},
  connectionTimeout:7000,greetingTimeout:7000,socketTimeout:12000,
  disableFileAccess:true,disableUrlAccess:true
 });
}
function installBookingMail({db,config,transport,origin,mode}){
 const outbox=db.collection('mailOutbox');
 const bookings=db.collection('bookings');
 const maxAttempts=5, sendLease=120000;
 const next=(n)=>new Date(Date.now()+Math.min(60,Math.pow(2,n-1)*2)*60000);
 const jobKey=id=>'booking-confirmed:'+id;
 async function enqueue(o,session){
  if(!config||!o.customer?.email||o.status!=='Confirmed'||!o.paidAt)return;
  await outbox.updateOne({_id:jobKey(o.id)},{$setOnInsert:{
   bookingId:o.id,type:'booking-confirmation',mode,status:'queued',attempts:0,nextAttemptAt:new Date(),createdAt:new Date()
  }},{session,upsert:true});
 }
 const queueFilter=()=>({type:'booking-confirmation',mode,attempts:{$lt:maxAttempts},
  $or:[{status:{$in:['queued','retry']},nextAttemptAt:{$lte:new Date()}},{status:'sending',leaseUntil:{$lte:new Date()}}]});
 async function sendOne(id){
  if(!config)return null;
  const lock=randomUUID();
  const job=await outbox.findOneAndUpdate({...queueFilter(),...(id?{_id:jobKey(id)}:{})},
   {$set:{status:'sending',lock,leaseUntil:new Date(Date.now()+sendLease)},$inc:{attempts:1}},
   {sort:{nextAttemptAt:1,createdAt:1},returnDocument:'after'});
  if(!job)return null;
  const match={_id:job._id,lock,status:'sending'};
  const done=(props)=>outbox.updateOne(match,{$set:props,$unset:{lock:'',leaseUntil:''}});
  try{
   const o=await bookings.findOne({id:job.bookingId});
   if(!o?.paidAt||!o.confirmedAt||!o.customer?.email||(o.razorpayMode||'test')!==job.mode||!['Confirmed','On the way','In progress','Completed'].includes(o.status)){
    await done({status:'skipped',completedAt:new Date()});return 'skipped';
   }
   const result=await transport.sendMail(renderBookingConfirmation(o,{config,origin,mode:job.mode}));
   if(result?.accepted?.length!==1)throw Object.assign(new Error('Recipient not accepted'),{code:'ERECIPIENT'});
   await done({status:'sent',completedAt:new Date(),lastErrorCode:null});
   return 'sent';
  }catch(e){
   const code=typeof e.code==='string'&&/^[A-Z0-9_-]{1,30}$/.test(e.code)?e.code:'SEND_FAILED';
   const exhausted=job.attempts>=maxAttempts;
   await done({status:exhausted?'failed':'retry',nextAttemptAt:next(job.attempts),lastErrorCode:code,...(exhausted?{completedAt:new Date()}:{})});
   console.warn('Booking email delivery incomplete:',code,job.bookingId);
   return exhausted?'failed':'retry';
  }
 }
 async function retry(){
  if(!config)return {};
  // A process can die after claiming its final lease. Avoid leaving a stuck job flagged as sending.
  await outbox.updateMany({type:'booking-confirmation',mode,status:'sending',attempts:{$gte:maxAttempts},leaseUntil:{$lte:new Date()}},
   {$set:{status:'failed',lastErrorCode:'LEASE_EXPIRED',completedAt:new Date()},$unset:{lock:'',leaseUntil:''}});
  const counts={};
  for(let i=0;i<10;i++){
   const status=await sendOne();
   if(!status)break;
   counts[status]=(counts[status]||0)+1;
  }
  return counts;
 }
 const worker=createBookingMailWorker(retry);
 // SMTP never blocks payment confirmation; retry due jobs automatically on
 // startup and each minute, and nudge the queue as soon as capture is verified.
 return {enqueue,kick:o=>{if(config&&o?.id)worker.kick();},retry,sendOne,
  start:()=>{if(config)worker.start();},stop:()=>worker.stop()};
}
// End Gmail module
