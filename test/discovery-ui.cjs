'use strict';
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../public'),base='https://fya.test';
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp'};
const photoFiles=['hero.webp','category-makeup.webp','category-hair.webp'];
const gallery=photoFiles.map((x,i)=>base+'/gallery/'+i+'.webp');
const artist={id:'one',name:'Fixture Artist',category:'Makeup',area:'Secret base area',services:[['Makeup',1000,3,'Includes base and eye makeup.'],['Hair',2000,1]],days:['Mon'],slotCount:1,radius:10,years:5,rating:4.8,reviews:20,featured:true,lat:18.52,lng:73.86,email:'partner@example.test',phone:'+919999999999',profilePhoto:base+'/gallery/portrait.webp',portfolioPhotos:gallery,portfolioWatermarked:gallery,displayPrice:{mode:'range',min:1800,max:5500},slots:[{id:'slot-a',start:'10:00',end:'11:00',period:'Morning'}]};
const second={...artist,id:'two',name:'Other Artist',category:'Hair',featured:false,portfolioPhotos:[],portfolioWatermarked:[],displayPrice:null};
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']});
 try{
  const p=await browser.newPage({viewport:{width:390,height:850},hasTouch:true});
  p.setDefaultTimeout(20000);
  const errors=[],requests=[];let admin=false,written=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async r=>{
   const url=new URL(r.request().url());
   if(url.origin!==base)return r.abort();
   if(url.pathname.startsWith('/gallery/')){
    requests.push(url.pathname);
    const i=Number(url.pathname.split('/').at(-1).split('.')[0]);
    return r.fulfill({body:fs.readFileSync(path.join(root,'assets/images',photoFiles[i]||'team.webp')),contentType:'image/webp'});
   }
   if(url.pathname.startsWith('/api/')){
    if(r.request().method()!=='GET'){written.push(r.request().postDataJSON());return r.fulfill({json:{ok:true}});}
    return r.fulfill({json:{csrf:'test',me:admin?{role:'admin',id:'admin1',name:'Fixture admin'}:null,mapProvider:{provider:'off'},artists:[artist,second],categories:['Makeup','Mehndi','Nails','Hair'].map(name=>({name,visible:true})),orders:[],users:[],reviews:[],weeklySlots:{one:artist.slots},leaveDates:{},log:[]}});
   }
   const filename=path.join(root,url.pathname);
   return fs.existsSync(filename)&&fs.statSync(filename).isFile()?r.fulfill({body:fs.readFileSync(filename),contentType:types[path.extname(filename)]}):r.abort();
  });
  const checkArrows=async root=>{
   const geometry=await root.locator('.catalog-photo-arrow').evaluateAll(els=>els.map(el=>{
    const b=el.getBoundingClientRect(),svg=el.querySelector('svg'),i=svg?.getBoundingClientRect();
    const g=el.closest('.catalog-gallery').getBoundingClientRect(),css=getComputedStyle(el);
    return {width:b.width,height:b.height,dx:i?Math.abs(b.x+b.width/2-i.x-i.width/2):99,dy:i?Math.abs(b.y+b.height/2-i.y-i.height/2):99,y:b.y+b.height/2,midDy:Math.abs(b.y+b.height/2-g.y-g.height/2),edge:el.classList.contains('prev')?b.x-g.x:g.right-b.right,background:css.backgroundColor,opacity:css.opacity};
   }));
   assert.equal(geometry.length,2);
   for(const a of geometry){assert.ok(a.width>=44&&a.height>=44);assert.ok(a.dx<.6&&a.dy<.6,'vector icon centered in button');assert.ok(a.midDy<.75,'arrow centered vertically in image');assert.match(a.background,/rgba\(.*0\.[6-9]\d*\)/,'semi-transparent surface');assert.equal(a.opacity,'1','icon remains fully opaque');}
   assert.ok(Math.abs(geometry[0].y-geometry[1].y)<.6,'paired arrows vertically aligned');
   assert.ok(Math.abs(geometry[0].edge-geometry[1].edge)<.75,'balanced edge spacing');
  };
  const go=async url=>{await p.goto(base+'/'+url);await p.locator('body[data-session-ready=true]').waitFor({state:'attached'});};
  await go('artists.html');
  const card=p.locator('[data-catalog-card][data-artist-id="one"]');
  await card.waitFor();
  assert.match(await p.locator('#discoveryTitle').textContent(),/Find the RightBeauty Artist Near You/);
  assert.equal(await p.locator('#resultHeading').textContent(),'Pune Artists');
  assert.equal(await p.locator('#resultCount').textContent(),'2 Pune artists');
  assert.equal(await p.locator('[data-category=All]').count(),1);
  assert.equal(await p.locator('[data-artist-id=one] .catalog-featured').textContent(),'Featured');
  assert.equal(await p.locator('[data-artist-id=two] .catalog-featured').isVisible(),false);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.equal(await p.locator('[data-category=Makeup] .category-filter-icon').count(),1);
  for(const [category,key] of [['Makeup','makeup'],['Mehndi','mehndi'],['Nails','nails'],['Hair','hair']]){
   const chip=p.locator('[data-category="'+category+'"]');
   const img=chip.locator('img.category-filter-icon');
   assert.equal(await img.getAttribute('src'),'assets/images/category-icon-'+key+'.webp');
   assert.equal(await img.getAttribute('alt'),'');
   await img.evaluate(el=>el.decode());
  }
  await p.locator('[data-category="Hair"]').click();
  assert.equal(await p.locator('[data-catalog-card]').count(),1);
  await p.locator('[data-category="All"]').click();
  assert.equal(await p.locator('[data-catalog-card]').count(),2);
  if(process.env.DISCOVERY_MOBILE_SCREENSHOT){
   await card.locator('img').scrollIntoViewIfNeeded();
   await card.locator('img').evaluate(img=>img.decode());
   await p.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
   await p.screenshot({path:process.env.DISCOVERY_MOBILE_SCREENSHOT,fullPage:true});
  }
  assert.equal(await card.locator('.catalog-card-category').textContent(),'Makeup Artist');
  assert.equal(await card.locator('.catalog-card-experience').textContent(),'5 years of experience');
  assert.equal(await card.locator('.catalog-price').textContent(),'₹1,800 – ₹5,500');
  assert.equal(await card.locator('.catalog-price-caption').textContent(),'Price Range');
  assert.doesNotMatch(await card.textContent(),/Secret base area/);
  assert.equal(await card.locator('img').count(),1);
  assert.equal(await card.locator('img').getAttribute('src'),gallery[0]);
  assert.equal(await p.locator('[data-artist-id="two"] .catalog-photo-empty').isVisible(),true);
  assert.equal(await p.locator('[data-artist-id="two"] .catalog-card-category').textContent(),'Hair Designer');
  assert.equal(await p.locator('[data-artist-id="two"] .catalog-price').textContent(),'₹1,000 – ₹2,000');
  assert.equal(await p.locator('[data-artist-id="two"] .catalog-price-caption').textContent(),'Price Range');
  await card.scrollIntoViewIfNeeded();
  const frame=card.locator('.catalog-gallery'),b=await frame.boundingBox();
  assert.ok(b.width>=104&&b.width<190,'compact horizontal gallery thumbnail');
  const imgGeometry=await card.locator('.catalog-photo-frame').evaluate(el=>{
    const gallery=el.closest('.catalog-gallery').getBoundingClientRect(),frame=el.getBoundingClientRect(),img=el.querySelector('img'),photo=img.getBoundingClientRect();
    return {frameDelta:Math.abs(gallery.height-frame.height),imgDelta:Math.abs(frame.height-photo.height),fit:getComputedStyle(img).objectFit};
  });
  assert.ok(imgGeometry.frameDelta<.75&&imgGeometry.imgDelta<.75,'photo frame and image use full thumbnail height');
  assert.equal(imgGeometry.fit,'contain','watermark remains uncropped');

  const cardBounds=await card.boundingBox();const nameBounds=await card.locator('.catalog-card-name').boundingBox();
  assert.ok(nameBounds.x>b.x+b.width&&nameBounds.y<cardBounds.y+65,'artist details appear beside the photo');
  const arrowBounds=await card.getByRole('button',{name:'Next portfolio photo'}).boundingBox();
  assert.ok(arrowBounds.width>=44&&arrowBounds.height>=44,'carousel keeps full touch targets');
  await checkArrows(card);
  // Check narrow phones, where a visible 34px circle still has a 44px hit target.
  await p.setViewportSize({width:320,height:850});
  await checkArrows(card);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const buttonGap=await card.locator('.catalog-photo-arrow').evaluateAll(els=>{
   const [prev,next]=els.map(el=>el.getBoundingClientRect());
   return next.left-prev.right;
  });
  assert.ok(buttonGap>=0,'narrow-phone carousel targets never overlap');
  if(process.env.DISCOVERY_MOBILE_SCREENSHOT)await card.screenshot({path:process.env.DISCOVERY_MOBILE_SCREENSHOT.replace(/\.png$/,'-320-card.png')});
  await p.setViewportSize({width:390,height:850});
  await card.scrollIntoViewIfNeeded();
  if(process.env.DISCOVERY_MOBILE_SCREENSHOT)await card.screenshot({path:process.env.DISCOVERY_MOBILE_SCREENSHOT.replace(/\.png$/,'-390-card.png')});
  const touchBox=await frame.boundingBox();
  const cdp=await p.context().newCDPSession(p);
  const y=touchBox.y+touchBox.height*.25,x=touchBox.x+touchBox.width*.83;
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-touchBox.width*.68,y}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  assert.equal(await card.locator('img').getAttribute('src'),gallery[1]);
  assert.match(p.url(),/artists.html/);
  assert.equal(await card.locator('[data-gallery-count]').textContent(),'2 / 3');
  assert.equal(requests.includes('/gallery/2.webp'),false,'only selected image loaded');
  // Allow the browser gesture recognizer to settle between two physical touches.
  await p.waitForTimeout(375);
  await card.getByRole('button',{name:'Previous portfolio photo'}).tap();
  await p.waitForFunction(url=>document.querySelector('[data-artist-id=one] img')?.src===url,gallery[0]);
  await card.getByRole('button',{name:'Previous portfolio photo'}).tap();
  await p.waitForFunction(url=>document.querySelector('[data-artist-id=one] img')?.src===url,gallery[2]);
  // Card body is a normal navigation target, unlike carousel buttons.
  await card.locator('.catalog-card-name').tap();
  await p.waitForURL('**/artist.html?id=one');
  await p.locator('.artist-display-price').waitFor();
  assert.equal(await p.locator('.artist-display-price').textContent(),'₹1,800 – ₹5,500');
  assert.equal(await p.locator('.artist-price-caption').textContent(),'Price Range');
  assert.doesNotMatch(await p.locator('.artist-profile-details').textContent(),/Secret base area/);
  await p.locator('a.artist-service-row').first().locator('strong').tap();
  await p.waitForURL('**/book.html?id=one&service=0');
  second.displayPrice={mode:'starting',min:1400};
  await go('artist.html?id=two');
  assert.equal(await p.locator('.artist-price-caption').textContent(),'Starting');
  assert.equal(await p.locator('.artist-display-price').textContent(),'₹1,400');
  await p.setViewportSize({width:1280,height:850});
  await go('artists.html');
  assert.equal(await p.locator('[data-artist-id="two"] .catalog-price-caption').textContent(),'Starting');
  assert.equal(await p.locator('[data-artist-id="two"] .catalog-price').textContent(),'₹1,400');
  await checkArrows(card);
  const bounds=await p.locator('[data-catalog-card]').evaluateAll(els=>els.map(x=>x.getBoundingClientRect().top));
  assert.equal(bounds[0],bounds[1]);
  if(process.env.DISCOVERY_DESKTOP_SCREENSHOT){await card.locator('img').evaluate(img=>img.decode());await p.screenshot({path:process.env.DISCOVERY_DESKTOP_SCREENSHOT,fullPage:true});}
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await card.getByRole('button',{name:'Next portfolio photo'}).click();
  assert.equal(await card.locator('img').getAttribute('src'),gallery[1]);
  await card.getByRole('button',{name:'Next portfolio photo'}).press('ArrowLeft');
  assert.equal(await card.locator('img').getAttribute('src'),gallery[0]);
  await go('index.html');assert.equal(await p.locator('#featured-list .catalog-card').count(),1);
  assert.equal(await p.locator('#featured-list .catalog-photo-dots').isVisible(),true,'homepage carousel still has dots');
  await checkArrows(p.locator('#featured-list .catalog-card'));
  admin=true;
  await go('admin-partner-form.html?id=one');
  await p.locator('#displayPriceMode').waitFor();
  assert.equal(await p.locator('#displayPriceMode').inputValue(),'range');
  assert.equal(await p.locator('[name=displayPriceMin]').inputValue(),'1800');
  assert.equal(await p.locator('[name=displayPriceMax]').inputValue(),'5500');
  await p.locator('#displayPriceMode').selectOption('starting');
  assert.equal(await p.locator('[name=displayPriceMin]').isVisible(),true);
  assert.equal(await p.locator('[name=displayPriceMax]').isVisible(),false);
  assert.equal(await p.locator('[name=displayPriceMax]').isEnabled(),false);
  await p.locator('[name=displayPriceMin]').fill('2400');
  assert.equal(await p.locator('[name=serviceDescription]').first().inputValue(),'Includes base and eye makeup.');
  assert.equal(await p.locator('[name=serviceDescription]').nth(1).inputValue(),'');
  await p.locator('[name=serviceDescription]').nth(1).fill('  Occasion-ready styling.  ');
  await p.getByRole('button',{name:'Save partner'}).click();
  await p.waitForURL('**/admin-partners.html');
  assert.deepEqual(written.at(-1).displayPrice,{mode:'starting',min:2400});
  assert.deepEqual(written.at(-1).services,[artist.services[0],[...artist.services[1],'Occasion-ready styling.']]);
  assert.deepEqual(errors,[]);
  console.log('PASS: actual mobile swipe, carousel arrows/keyboard and unchanged homepage dots, lazy fetch, card and full service row navigation, responsive grid, portfolio-only placeholder, category and advertised prices, persisted admin fields and conditional one/two inputs.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
