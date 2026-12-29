'use strict';
// Explicitly verify that editing the page's live HTML does not get overwritten by
// asynchronous data binding. Use fixture data; this test never contacts a provider.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'../public'),base='https://fya.test',types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp'};
const artist={id:'artist-1',name:'Fixture Artist',area:'Pune',category:'Makeup',services:[['Makeup',1000,1]],days:['Mon'],slotCount:1,featured:true};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:850}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));let apiGate,gateResolve,apiCalls=0,shellCalls=0;
  function gate(){apiGate=new Promise(resolve=>{gateResolve=resolve})}
  gate();
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());if(url.origin!==base)return route.abort();
   if(url.pathname.endsWith('/shell.html'))shellCalls++;
   if(url.pathname==='/api/state'){
    apiCalls++;await apiGate;
    const scope=url.searchParams.get('page');
    const me=scope==='account'?{name:'Ali & Co',email:'test@example.test',phone:'9999999999',address:'1 < Test > Lane',id:'c1',role:'customer'}:null;
    return route.fulfill({json:{csrf:'test',me,artists:[artist],categories:[{name:'Makeup',visible:true}]}});
   }
   if(url.pathname.startsWith('/api/'))return route.fulfill({json:{unreadCount:0,unread:[],items:[]}});
   const file=path.join(root,url.pathname);if(!fs.existsSync(file))return route.abort();
   return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)]||'application/octet-stream'});
  });
  await page.goto(base+'/index.html',{waitUntil:'domcontentloaded'});
  const hero=page.locator('.hero h1');
  await hero.waitFor();await page.locator('#header .nav').waitFor({state:'attached'});
  assert.equal(await page.locator('#header .header-signin').isVisible(),false);
  await hero.evaluate(el=>{el.textContent='My edited home heading';window.savedHero=el;});
  await page.locator('#featured').evaluate(el=>{el.dataset.kept='yes';});
  gateResolve();await page.locator('#featured-list .catalog-card').waitFor();
  assert.equal(await hero.textContent(),'My edited home heading');
  assert.equal(await hero.evaluate(el=>el===window.savedHero),true);
  assert.equal(await page.locator('#featured').getAttribute('data-kept'),'yes');
  gate();await page.goto(base+'/artists.html',{waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('main h1:visible').count(),1);
  assert.equal(await page.locator('#searchArtists').isEnabled(),false);
  await page.locator('main h1:visible').evaluate(el=>{el.textContent='Edited directory title';});
  gateResolve();await page.getByText('Fixture Artist',{exact:true}).waitFor();
  assert.equal(await page.locator('main h1:visible').textContent(),'Edited directory title');
  assert.equal(await page.locator('#searchArtists').isEnabled(),true);
  gate();await page.goto(base+'/account.html',{waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('#page-content').isVisible(),false);
  gateResolve();await page.locator('[name=name]').waitFor();
  assert.equal(await page.locator('[name=name]').inputValue(),'Ali & Co');
  assert.equal(await page.locator('[name=address]').inputValue(),'1 < Test > Lane');
  assert.equal(apiCalls,3);assert.equal(shellCalls,0);assert.deepEqual(errors,[]);
  console.log('PASS: editable live headings survive data binding; guest/member forms, escaped values, one scoped state request per page and zero shell downloads.');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
