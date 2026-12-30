'use strict';
const {chromium}=require('playwright'), assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../public'),base='https://fya.test';
const longAddress='Flat 2402, Lotus Apartment, Building 12, next to Example Garden, Example Road, Pune, Maharashtra 411001. Landmark: Long entrance behind the reception.';
const artist={id:'artist-1',name:'Test Artist',category:'Makeup',area:'Pune',services:[['Makeup',1000]],days:['Mon'],slotCount:1,years:5,rating:'New',reviews:0,featured:false,portfolioPhotos:[]};
const customer={name:'Test Customer',address:longAddress}, order={id:'FYA-00001042',artist:artist.id,name:customer.name,customer,status:'Confirmed',date:'Fixture date',time:'10:00 AM–1:00 PM',service:'Makeup',total:1000,advancePaid:200,canComplete:true};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await browser.newPage({viewport:{width:390,height:850}});
  const failures=[];p.on('pageerror',e=>failures.push(e.message));
  await p.route('**/*',async r=>{
   const url=new URL(r.request().url());
   if(url.origin!==base)return r.abort();
   if(url.pathname.startsWith('/api/')){
    const partner=url.searchParams.get('page')?.startsWith('partner-');
    return r.fulfill({json:{csrf:'fixture',me:partner?{role:'partner',artistId:artist.id,name:artist.name}:null,orders:partner?[order]:[],artists:[artist],categories:['Makeup','Mehndi','Nails','Hair'].map(name=>({name,visible:true})),users:[],reviews:[],weeklySlots:{},leaveDates:{},log:[]}});
   }
   const filename=path.join(root,url.pathname), type={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp'};
   return fs.existsSync(filename)&&fs.statSync(filename).isFile()?r.fulfill({body:fs.readFileSync(filename),contentType:type[path.extname(filename)]}):r.abort();
  });
  await p.goto(base+'/index.html');
  for(const width of [320,390,1280]){
   await p.setViewportSize({width,height:850});
   const items=p.locator('.hero .trust span');
   assert.equal(await items.count(),4);
   assert.deepEqual((await items.allTextContents()).map(x=>x.trim()),['Verified artist','Genuine portfolio','At-home service','Choose your time']);
   assert.equal(await p.locator('.hero .trust').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),width<=650?2:4);
   for(const item of await items.all()){
    assert.ok(await item.isVisible());assert.ok(await item.evaluate(el=>{const r=el.getBoundingClientRect(),hero=el.closest('.hero').getBoundingClientRect();return r.left>=hero.left&&r.right<=hero.right&&r.bottom<=hero.bottom;}),'benefit must stay inside hero');
   }
   if(process.env.FYA_SCREENSHOTS)await p.screenshot({path:path.join(process.env.FYA_SCREENSHOTS,'home-benefits-'+width+'.png')});
  }
  const hair=p.locator('#home-categories a[href="artists.html?category=Hair"]');
  await hair.waitFor();
  for(const width of [320,390,1280]){
   await p.setViewportSize({width,height:850});
   await hair.scrollIntoViewIfNeeded();
   const dimensions=await hair.locator('img').evaluate(async img=>{await img.decode();return {w:img.naturalWidth,h:img.naturalHeight,src:img.currentSrc};});
   assert.match(dimensions.src,/category-hair(?:-400)?\.webp$/);
   assert.ok(dimensions.w>0&&dimensions.h>0);
   if(process.env.FYA_SCREENSHOTS)await p.locator('#home-categories').screenshot({path:path.join(process.env.FYA_SCREENSHOTS,'category-grid-'+width+'.png')});
  }
  for(const page of ['partner-orders.html','partner-order.html?id='+order.id]){
   await p.setViewportSize({width:390,height:850});
   await p.goto(base+'/'+page);
   const disclosure=p.locator('.partner-address-mobile');
   await disclosure.waitFor();
   assert.ok(!(await p.locator('.partner-address-desktop').isVisible()));
   assert.ok(!(await disclosure.locator('.partner-address-full').isVisible()));
   await disclosure.getByText('Show address',{exact:true}).click();
   assert.equal(await disclosure.locator('.partner-address-full').textContent(),longAddress);
   assert.ok(await disclosure.locator('.partner-address-full').isVisible());
   await disclosure.getByText('Hide address',{exact:true}).click();
   assert.ok(!(await disclosure.locator('.partner-address-full').isVisible()));
   await p.setViewportSize({width:1280,height:850});
   assert.ok(!(await disclosure.isVisible()));
   assert.ok(await p.locator('.partner-address-desktop').isVisible());
   assert.equal(await p.locator('.partner-address-desktop').textContent(),longAddress);
  }
  assert.deepEqual(failures,[]);
  console.log('PASS: all hero benefits at 320/390/1280px, mobile partner list and detail address disclosures, full desktop address.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
