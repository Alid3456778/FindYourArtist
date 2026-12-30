'use strict';
const {chromium}=require('playwright'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const root=path.resolve(__dirname,'../public'), base='https://fya.test';
const photos=['hero.webp','category-makeup.webp','category-hair.webp','category-mehndi.webp','category-nails.webp','team.webp'];
const urls=photos.map((_,i)=>base+'/gallery/'+i+'.webp');
const artist={id:'one',name:'Aarohi Sharma',category:'Makeup',area:'Private base area',bio:'Makeup for your special moments. I specialise in natural and bridal looks.',services:[['Party Makeup',1500,1,'Natural base, eye makeup and lip colour.'],['Engagement Makeup',3500,1],['Bridal Makeup',8000,1,''],['Mehndi',900,1,'Traditional bridal henna patterns.'],['Nail art',650,1,'Glossy gel polish with detailed nail art.'],['Hair styling',1200,1,'Elegant occasion-ready styling. <b>Plain text only</b>']],displayPrice:{mode:'range',min:1500,max:8000},years:8,rating:4.9,reviews:3,days:['Mon'],slotCount:1,profilePhoto:urls[0],portfolioPhotos:urls,portfolioWatermarked:[urls[1],urls[2]]};
const ratings=[{artistId:'one',name:'Priya Desai',rating:5,text:'Loved my engagement look. Thank you!',hidden:false},{artistId:'one',name:'Riya Shah',rating:4,text:'Professional and friendly.',hidden:false},{artistId:'one',name:'Neha Patil',rating:5,text:'Excellent bridal makeup.',hidden:false},{artistId:'one',name:'Hidden customer',rating:5,text:'Private hidden review',hidden:true},{artistId:'other',name:'Other customer',rating:5,text:'Not this artist.',hidden:false}];
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  const p=await browser.newPage({viewport:{width:390,height:850}});p.setDefaultTimeout(12000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async r=>{
   const url=new URL(r.request().url());
   if(url.origin!==base)return r.abort();
   if(url.pathname.startsWith('/gallery/')){
    const i=Number(url.pathname.split('/').at(-1).split('.')[0]);return r.fulfill({body:fs.readFileSync(path.join(root,'assets/images',photos[i])),contentType:'image/webp'});
   }
   if(url.pathname.startsWith('/api/'))return r.fulfill({json:{csrf:'test',me:null,artists:[artist],categories:[{name:'Makeup',visible:true}],reviews:ratings,orders:[],users:[],weeklySlots:{},leaveDates:{},log:[]}});
   const filename=path.join(root,url.pathname),type={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp'};
   return fs.existsSync(filename)&&fs.statSync(filename).isFile()?r.fulfill({body:fs.readFileSync(filename),contentType:type[path.extname(filename)]}):r.abort();
  });
  const go=async()=>{await p.goto(base+'/artist.html?id=one');await p.locator('.artist-profile-card').waitFor();};
  await go();
  assert.match(await p.locator('.artist-profile-card').textContent(),/Aarohi Sharma/);
  assert.match(await p.locator('.artist-profile-card').textContent(),/8 years of experience/);
  assert.match(await p.locator('.artist-profile-card').textContent(),/Check available times/);
  assert.equal(await p.locator('#artistTimeHint').getAttribute('href'),'book.html?id=one');
  assert.match(await p.locator('.artist-profile-card').textContent(),/Makeup for your special moments/);
  assert.doesNotMatch(await p.locator('main').textContent(),/Private base area|Private hidden review|Not this artist/);
  assert.equal(await p.locator('.artist-display-price').textContent(),'₹1,500 – ₹8,000');
  assert.equal(await p.locator('.artist-price-caption').textContent(),'Price Range');
  assert.equal(await p.locator('.profile-portrait [data-preview-photo]').count(),0);
  assert.equal(await p.locator('.portfolio-grid .photo-trigger:visible').count(),6);
  assert.equal(await p.locator('.portfolio-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),3);
  assert.equal(await p.locator('.artist-review:visible').count(),2);
  assert.equal(await p.locator('.artist-service-row[href]').count(),6);
  const rows=p.locator('.artist-service-row');
  assert.equal(await rows.nth(0).locator('.artist-service-description').textContent(),'Natural base, eye makeup and lip colour.');
  assert.equal(await rows.nth(1).locator('.artist-service-description').isVisible(),false,'legacy tuple has no empty description line');
  assert.equal(await rows.nth(2).locator('.artist-service-description').isVisible(),false,'blank description has no empty line');
  assert.equal(await rows.nth(5).locator('.artist-service-description').textContent(),'Elegant occasion-ready styling. <b>Plain text only</b>');
  assert.equal(await rows.nth(5).locator('.artist-service-description b').count(),0,'admin text is escaped');
  assert.deepEqual(await rows.locator('.artist-category-icon').evaluateAll(els=>els.map(el=>el.getAttribute('src').split('/').at(-1))),['makeup','makeup','makeup','mehndi','nails','hair'].map(key=>'category-icon-'+key+'.webp'));
  assert.equal(await p.locator('.artist-category-pill .artist-category-icon').getAttribute('src'),'assets/images/category-icon-makeup.webp');
  assert.equal(await p.locator('.artist-service-row').first().getAttribute('href'),'book.html?id=one&service=0');
  assert.equal(await p.locator('#artistBookLink').getAttribute('href'),'book.html?id=one');
  await p.getByRole('button',{name:'View all reviews'}).click();
  assert.equal(await p.locator('.artist-review:visible').count(),3);
  await p.getByRole('button',{name:'View fewer'}).click();
  assert.equal(await p.locator('.artist-review:visible').count(),2);
  await p.getByRole('button',{name:'View all photos'}).click();
  const dialog=p.locator('.photo-preview');
  await dialog.waitFor();
  const checkModalArrows=async()=>{
   const aligned=await dialog.evaluate(d=>{
    const stage=d.querySelector('.photo-gallery-stage').getBoundingClientRect();
    return [...d.querySelectorAll('.photo-gallery-nav')].map(el=>{
     const b=el.getBoundingClientRect(),i=el.querySelector('svg').getBoundingClientRect();
     return {width:b.width,height:b.height,dx:Math.abs(b.x+b.width/2-i.x-i.width/2),dy:Math.abs(b.y+b.height/2-i.y-i.height/2),stageDy:Math.abs(b.y+b.height/2-stage.y-stage.height/2),background:getComputedStyle(el).backgroundColor,opacity:getComputedStyle(el).opacity};
    });
   });
   assert.equal(aligned.length,2);
   for(const a of aligned){assert.ok(a.width>=44&&a.height>=44);assert.ok(a.dx<.6&&a.dy<.6&&a.stageDy<.6,'modal chevrons centered on buttons and stage');assert.match(a.background,/rgba\(.*0\.[6-9]\d*\)/,'semi-transparent arrow');assert.equal(a.opacity,'1');}
  };
  await checkModalArrows();
  if(process.env.ARTIST_SCREENSHOTS)await p.screenshot({path:path.resolve(process.env.ARTIST_SCREENSHOTS,'gallery-mobile.png')});
  await p.setViewportSize({width:1280,height:850});await checkModalArrows();
  if(process.env.ARTIST_SCREENSHOTS)await p.screenshot({path:path.resolve(process.env.ARTIST_SCREENSHOTS,'gallery-desktop.png')});
  await p.setViewportSize({width:390,height:850});
  assert.equal(await dialog.locator('.photo-gallery-count').textContent(),'1 / 6');
  await dialog.getByRole('button',{name:'Next photo'}).click();
  assert.equal(await dialog.locator('.photo-gallery-count').textContent(),'2 / 6');
  await p.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
  assert.equal(await p.locator('#portfolioMore').evaluate(el=>el===document.activeElement),true);
  for(const width of [320,390,1280]){
   await p.setViewportSize({width,height:850});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   const expected=['portfolioTitle','servicesTitle','reviewsTitle'];
   await p.waitForFunction(expected=>Array.from(document.querySelectorAll('.artist-profile-content > section'),el=>el.getAttribute('aria-labelledby')).join()===expected.join(),expected);
   const positions=await p.locator('.artist-profile-content > section').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().top));
   assert.ok(positions[0]<positions[1]&&(width<=650?positions[1]<positions[2]:positions[1]===positions[2]),'visible and reading order match');
   const n=await p.locator('.portfolio-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);
   assert.equal(n,width===320?2:width===390?3:6);
   assert.ok(await p.locator('.artist-services').evaluate(section=>section.scrollWidth<=section.clientWidth+1),'services descriptions fit narrow screens');
   if(process.env.ARTIST_SCREENSHOTS){
    for(const image of await p.locator('.artist-service-row .artist-category-icon').all()){
      await image.scrollIntoViewIfNeeded();await image.evaluate(el=>el.decode());
    }
    await p.locator('.artist-service-list').screenshot({path:path.resolve(process.env.ARTIST_SCREENSHOTS,'service-descriptions-'+width+'.png')});
   }
   if(process.env.ARTIST_SCREENSHOTS&&width!==320){
    await p.setViewportSize({width,height:width===390?1100:900});
    await p.evaluate(()=>scrollTo(0,0));
    await p.locator('.profile-portrait img').evaluate(img=>img.decode());
    await p.screenshot({path:path.resolve(process.env.ARTIST_SCREENSHOTS,'artist-detail-'+width+'.png'),fullPage:false});
   }
  }
  artist.days=[];artist.slotCount=0;
  await go();
  assert.equal(await p.locator('a.artist-service-row').count(),0);
  assert.equal(await p.locator('.artist-service-row').first().locator('.artist-service-description').textContent(),'Natural base, eye makeup and lip colour.');
  artist.portfolioPhotos=[];artist.services=[];artist.bio='';artist.days=[];artist.slotCount=0;artist.reviews=0;artist.rating='New';artist.profilePhoto='';
  ratings.splice(0,ratings.length);
  await go();
  assert.equal(await p.locator('#artistBio').isVisible(),false);
  assert.equal(await p.locator('#portfolioMore').isVisible(),false);
  assert.equal(await p.locator('#artistBookLink').isVisible(),false);
  assert.equal(await p.locator('#artistTimeHint').isVisible(),false);
  assert.equal(await p.locator('#artistUnavailable').isVisible(),true);
  assert.equal(await p.getByText('No portfolio photos yet.').isVisible(),true);
  assert.equal(await p.getByText('No services listed yet.').isVisible(),true);
  assert.equal(await p.getByText('No reviews yet.').isVisible(),true);
  assert.equal(await p.locator('.profile-portrait .artist-placeholder').isVisible(),true);
  assert.deepEqual(errors,[]);
  console.log('PASS: responsive profile, truthful details, service links, portfolio lightbox and focus, review expansion, empty/unavailable states.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
