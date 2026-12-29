'use strict';
// Local-only route fixture; no remote photo or production API is contacted.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../public'),base='https://fya.test';
const photo=fs.readFileSync(path.join(root,'assets/images/hero.webp'));
const artist={id:'artist-1',name:'Test Artist',category:'Makeup',area:'Pune',services:[['Makeup',1000]],days:['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],slotCount:1,lat:18.52,lng:73.86,radius:10,years:5,rating:5,reviews:0,featured:true,profilePhoto:base+'/gallery/portrait.webp',portfolioPhotos:[base+'/gallery/legacy.webp',base+'/gallery/baked.webp'],portfolioWatermarked:[base+'/gallery/baked.webp']};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await browser.newPage({viewport:{width:390,height:850}});p.setDefaultTimeout(8000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async r=>{
   const url=new URL(r.request().url());if(url.origin!==base)return r.abort();
   if(url.pathname.startsWith('/gallery/'))return r.fulfill({body:photo,contentType:'image/webp'});
   if(url.pathname.startsWith('/api/'))return r.fulfill({json:{csrf:'fixture',me:null,artists:[artist],orders:[],users:[],categories:[{name:'Makeup',visible:true}],reviews:[],weeklySlots:{},leaveDates:{},log:[]}});
   const filename=path.join(root,url.pathname),type={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp'};
   return fs.existsSync(filename)?r.fulfill({body:fs.readFileSync(filename),contentType:type[path.extname(filename)]}):r.abort();
  });
  await p.goto(base+'/artist.html?id=artist-1');
  const legacy=p.locator('.artist-portfolio .portfolio-watermark-fallback'),baked=p.locator('.artist-portfolio .portfolio-watermarked');
  await legacy.waitFor();await baked.waitFor();
  for(const viewport of [{width:390,height:850},{width:1280,height:850}]){
   await p.setViewportSize(viewport);
   assert.equal(await legacy.count(),1);assert.equal(await baked.count(),1);
   assert.match(await legacy.evaluate(el=>getComputedStyle(el,'::after').backgroundImage),/portfolio-watermark.webp/);
   assert.equal(await baked.locator('img').evaluate(el=>getComputedStyle(el).objectFit),'contain');
   assert.equal(await p.locator('.artist-portrait .portfolio-watermark-fallback,.artist-portrait .portfolio-watermarked').count(),0,'profile photo never watermarked');
   await legacy.click();
   const dialog=p.locator('dialog.photo-preview');
   await dialog.locator('.portfolio-watermark-fallback img').waitFor();
   assert.match(await dialog.locator('.portfolio-watermark-fallback').evaluate(el=>getComputedStyle(el,'::after').backgroundImage),/portfolio-watermark.webp/);
   await dialog.getByRole('button',{name:'Next photo'}).click();
   assert.equal(await dialog.locator('.portfolio-watermark-fallback').count(),0);
   assert.equal(await dialog.locator('.photo-gallery-count').textContent(),'2 / 2');
   await dialog.getByRole('button',{name:'Previous photo'}).click();
   assert.match(await dialog.locator('.portfolio-watermark-fallback').evaluate(el=>getComputedStyle(el,'::after').backgroundImage),/portfolio-watermark.webp/);
   assert.equal(await dialog.locator('.photo-gallery-count').textContent(),'1 / 2');
   assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1),'modal has no internal overflow');
   if(process.env.GALLERY_SCREENSHOTS)await p.screenshot({path:path.resolve(process.env.GALLERY_SCREENSHOTS,'gallery-'+viewport.width+'.png')});
   await p.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
   await baked.click();await dialog.locator('img').waitFor();
   assert.equal(await dialog.locator('.portfolio-watermark-fallback').count(),0,'no second watermark on embedded photo');
   await dialog.getByRole('button',{name:'Close photo'}).click();
   await dialog.waitFor({state:'detached'});
  }
  artist.portfolioPhotos=[base+'/gallery/baked.webp'];
  await p.reload();
  await p.locator('.artist-portfolio [data-preview-photo]').click();
  const single=p.locator('dialog.photo-preview');
  assert.equal(await single.locator('.photo-gallery-nav').count(),0);
  await single.getByRole('button',{name:'Close photo'}).click();
  await single.waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  console.log('PASS: mobile and desktop legacy overlay, embedded watermark thumbnail and dialog, portrait unaffected.');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
