'use strict';
// Isolated MongoDB fixture; no provider or real business contacts.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const {setTimeout:sleep}=require('node:timers/promises');
const path=require('node:path');
const {MongoMemoryReplSet}=require('mongodb-memory-server');
async function main(){
 let replica,child,browser,logs='';
 try{
  replica=await MongoMemoryReplSet.create({replSet:{count:1,args:['--nounixsocket','--setParameter','diagnosticDataCollectionEnabled=false']}});
  const port=Number(process.env.TEST_INTEREST_PORT||34185),origin='http://127.0.0.1:'+port;
  const env={...process.env,NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(port),APP_ORIGIN:origin,
   MONGODB_URI:replica.getUri(),MONGODB_DB:'fya_interests_'+randomBytes(6).toString('hex'),
   RAZORPAY_MODE:'test',RAZORPAY_KEY_ID:'rzp_test_interests',RAZORPAY_KEY_SECRET:'fixtures_only',RAZORPAY_WEBHOOK_SECRET:'fixtures_only',
   ADMIN_EMAIL:'admin@example.test',ADMIN_PHONE:'+12025550123',ADMIN_PASSWORD:'FixturePassword!',ADMIN_NAME:'Fixture admin',
   GMAIL_USER:'',GMAIL_APP_PASSWORD:'',GMAIL_TEST_CUSTOMER_EMAIL:'',IMAGEKIT_PRIVATE_KEY:'',MAP_PROVIDER:'off',TRUST_PROXY_HOPS:'1'};
  const run=args=>{
   const p=spawn(process.execPath,args,{cwd:path.resolve(__dirname,'..'),env,stdio:['ignore','pipe','pipe']});
   p.stdout.on('data',b=>logs+=b);p.stderr.on('data',b=>logs+=b);return p;
  };
  assert.equal(await new Promise(resolve=>run(['server.js','create-admin']).on('exit',resolve)),0,logs);
  child=run(['server.js']);
  for(let i=0;i<180;i++){
   if(child.exitCode!=null)throw Error(logs);
   try{if((await fetch(origin+'/api/health')).ok)break;}catch{}
   if(i===179)throw Error('Server startup timeout: '+logs);
   await sleep(125);
  }
  let seq=0;
  const client=()=>{
   const ip='203.0.113.'+(++seq);let cookie='',csrf='';
   return async (p,body,method=body===undefined?'GET':'POST',extra={})=>{
    const res=await fetch(origin+p,{method,headers:{cookie,origin,'x-forwarded-for':ip,'content-type':'application/json','x-csrf-token':csrf,...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
    for(const value of res.headers.getSetCookie())cookie=value.split(';',1)[0];
    const data=await res.json();if(data.csrf)csrf=data.csrf;
    assert.equal(res.headers.get('cache-control'),'no-store');
    return {status:res.status,data};
   };
  };
  const must=async p=>{const r=await p;assert.ok(r.status>=200&&r.status<300,JSON.stringify(r));return r.data;};
  const fail=async(p,n)=>{const r=await p;assert.equal(r.status,n,JSON.stringify(r));};
  const guest=client(),customer=client(),admin=client(),other=client();
  const lead={name:'Fixture Artist',phone:'98765 43210',email:'Lead@Example.test',address:'Fixture studio, Pune\n<em>Literal text</em>'};
  await fail(guest('/api/partner-interests',lead),403);
  assert.ok((await must(guest('/api/state?page=become-partner'))).csrf);
  await fail(guest('/api/partner-interests',{...lead,phone:'foo'}),400);
  await must(guest('/api/partner-interests',lead));
  await must(guest('/api/partner-interests',{...lead,email:'lead@example.test',phone:'+91 98765 43210',address:'Will not overwrite original'}));
  await must(guest('/api/partner-interests',{...lead,email:'bot@example.test',website:'honeypot'}));
  await fail(guest('/api/partner-interests',lead),429);
  await fail(guest('/api/admin/partner-interests'),401);
  assert.ok(!(await must(guest('/api/state?page=admin-partner-interests'))).interests);
  await must(customer('/api/state?page=register'));
  const account=await must(customer('/api/auth/register',{name:'Regular customer',email:'customer@example.test',phone:'+12025550124',password:'FixturePassword!'}));
  await fail(customer('/api/admin/partner-interests'),403);
  await must(admin('/api/state?page=login'));
  await must(admin('/api/auth/login',{identity:env.ADMIN_EMAIL,password:env.ADMIN_PASSWORD}));
  const records=(await must(admin('/api/admin/partner-interests'))).interests;
  assert.equal(records.length,1);
  const row=records[0];
  assert.equal(row.email,'lead@example.test');assert.equal(row.phone,'+919876543210');assert.equal(row.address,lead.address);assert.equal(row.status,'new');
  assert.ok(!Object.hasOwn(row,'contactKey'));
  await fail(customer('/api/admin/partner-interests/'+row.id,{status:'closed'},'PATCH'),403);
  await fail(admin('/api/admin/partner-interests/'+row.id,{status:'closed'},'PATCH',{'x-csrf-token':''}),403);
  await fail(admin('/api/admin/partner-interests/'+row.id,{status:'invalid'},'PATCH'),400);
  await must(admin('/api/admin/partner-interests/'+row.id,{status:'contacted'},'PATCH'));
  assert.equal((await must(admin('/api/admin/partner-interests?status=new'))).interests.length,0);
  assert.equal((await must(admin('/api/admin/partner-interests?status=contacted'))).interests[0].id,row.id);
  await must(other('/api/state?page=become-partner'));
  await must(other('/api/partner-interests',lead));
  assert.equal((await must(admin('/api/admin/partner-interests'))).interests[0].status,'contacted');
  const users=await must(admin('/api/state?page=admin-users'));
  assert.equal(users.users.length,1);assert.equal(users.users[0].id,account.me.id);
  assert.ok(!(await must(admin('/api/state?page=admin-partner-interests'))).interests);
  if(process.env.CHROMIUM_PATH){
   browser=await require('playwright').chromium.launch({executablePath:process.env.CHROMIUM_PATH,headless:true,args:['--no-sandbox']});
   const mobile=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const errors=[];
   mobile.on('pageerror',e=>errors.push(e.message));
   await mobile.goto(origin+'/register.html');await mobile.getByRole('link',{name:'Interested partner',exact:true}).click();
   await mobile.waitForURL('**/become-partner.html');await mobile.getByRole('button',{name:'Submit interest'}).waitFor();
   assert.equal(await mobile.locator('body').evaluate(el=>el.classList.contains('internal')),false);
   await mobile.getByLabel('Full name').fill('Mobile applicant');
   await mobile.getByLabel('Phone number').fill('9999999999');
   await mobile.getByLabel('Email address').fill('mobile@example.test');
   await mobile.getByLabel('Address',{exact:true}).fill('Mobile applicant address');
   await mobile.getByRole('button',{name:'Submit interest'}).click();
   await mobile.getByText('Thank you! Your interest has been received for the team to review.').waitFor();
   assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   await mobile.goto(origin+'/login.html');await mobile.getByRole('link',{name:'Interested partner',exact:true}).waitFor();
   await mobile.getByLabel('Email or phone').fill(env.ADMIN_EMAIL);await mobile.getByLabel('Password',{exact:true}).fill(env.ADMIN_PASSWORD);
   await mobile.getByRole('button',{name:'Sign in',exact:true}).click();
   await mobile.waitForURL('**/admin-profile.html');
   await mobile.getByRole('link',{name:'Interested partners',exact:true}).click();await mobile.getByRole('heading',{name:'Interested partners',exact:true}).waitFor();
   await mobile.getByRole('heading',{name:'Mobile applicant',exact:true}).waitFor();
   await mobile.getByRole('heading',{name:'Fixture Artist',exact:true}).waitFor();
   assert.equal(await mobile.locator('.lead-address em').count(),0,'Addresses must not inject markup.');
   assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'Mobile lead list overflows');
   await mobile.locator('.interest-lead').filter({hasText:'Mobile applicant'}).getByLabel('Lead status').selectOption('closed');
   await mobile.locator('.interest-lead').filter({hasText:'Mobile applicant'}).getByRole('button',{name:'Save status'}).click();
   await mobile.locator('.interest-lead').filter({hasText:'Mobile applicant'}).locator('.lead-badge[data-status=closed]').waitFor();
   assert.equal((await must(admin('/api/admin/partner-interests?status=closed'))).interests.filter(x=>x.email==='mobile@example.test').length,1);
   await mobile.setViewportSize({width:1280,height:850});
   await mobile.reload();await mobile.getByRole('heading',{name:'Fixture Artist',exact:true}).waitFor();
   assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.deepEqual(errors,[]);
   console.log('PASS: both auth-page links, mobile form submission, admin lead review, mobile and desktop layout, status save and escape.');
  }
  console.log('PASS: isolated partner-interest API validation, honeypot, rate limit, CSRF, deduplication, lead-only access and status.');
 }catch(err){console.error(logs.slice(-5000));throw err;}
 finally{
  if(browser)await browser.close();
  if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),sleep(3000)]);if(child.exitCode===null)child.kill('SIGKILL');}
  if(replica)await replica.stop();
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
