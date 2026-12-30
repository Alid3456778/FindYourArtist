'use strict';
// Public directory and featured cards use a shared, manually operated carousel.
// Only the selected portfolio image is fetched. Actual profile photos are never
// substituted for portfolio images.
const cardGalleryState=new WeakMap();
const galleryPhotos=a=>(a.portfolioPhotos||[]).filter(safeURL).slice(0,6);
const renderCatalogCard=(a,template)=>{
 const photos=galleryPhotos(a),displayPrice=artistPriceDisplay(a);
 return renderTemplate(template,{
  artist_id:esc(a.id),url:esc(artistLink(a)),name:esc(a.name),category:esc(artistCategoryLabel(a.category)),
  rating:esc(a.rating??'New'),reviews:esc(a.reviews||0),experience:esc(artistExperience(a)),
  price:esc(artistPriceLabel(a)),price_caption:esc(displayPrice.caption),price_amount:esc(displayPrice.amount),featured_badge:a.featured===true?'Featured':'',availability:canBook(a)?'':status('Unavailable'),
  portfolio:photos.length?localPhoto(photos[0],a.name+' portfolio photo 1','catalog-photo'):'<div class="catalog-photo-empty"><span aria-hidden="true">✧</span><p>Portfolio coming soon</p></div>',
  gallery_count:photos.length?'<span class="catalog-photo-count" data-gallery-count aria-live="polite">1 / '+photos.length+'</span>':'',
  controls:photos.length>1?'<button class="gallery-arrow catalog-photo-arrow prev" type="button" data-gallery-step="-1" aria-label="Previous portfolio photo"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M15 6 9 12l6 6"/></svg></button><button class="gallery-arrow catalog-photo-arrow next" type="button" data-gallery-step="1" aria-label="Next portfolio photo"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 6 6 6-6 6"/></svg></button><div class="catalog-photo-dots" role="group" aria-label="Select portfolio photo">'+photos.map((_,i)=>'<button type="button" data-gallery-index="'+i+'" aria-label="Portfolio photo '+(i+1)+'" aria-current="'+(i===0?'true':'false')+'"></button>').join('')+'</div>':''
 });
};
function hydrateCatalogCards(root,list){
 const byId=new Map(list.map(a=>[String(a.id),a]));
 for(const card of root.querySelectorAll('[data-catalog-card]')){
  const artist=byId.get(card.dataset.artistId);
  if(!artist)continue;
  const photos=galleryPhotos(artist);
  const state={artist,photos,index:0,gesture:null,touchControl:null,handledTouch:null,suppressUntil:0};
  cardGalleryState.set(card,state);
  const frame=card.querySelector('.catalog-photo-frame');
  if(photos.length)frame.classList.add(portfolioPhotoClass(artist,photos[0]));
 }
}
function selectCatalogPhoto(card,index){
 const state=cardGalleryState.get(card);
 if(!state||state.photos.length<2)return;
 const n=state.photos.length;
 state.index=(index+n)%n;
 const url=state.photos[state.index],frame=card.querySelector('.catalog-photo-frame'),img=frame.querySelector('img');
 img.src=url;img.alt=state.artist.name+' portfolio photo '+(state.index+1);
 frame.classList.remove('portfolio-watermarked','portfolio-watermark-fallback');
 frame.classList.add(portfolioPhotoClass(state.artist,url));
 card.querySelector('[data-gallery-count]').textContent=(state.index+1)+' / '+n;
 for(const dot of card.querySelectorAll('[data-gallery-index]'))dot.setAttribute('aria-current',String(Number(dot.dataset.galleryIndex)===state.index));
}
function installCatalogCards(root){
 root.addEventListener('click',e=>{
  const card=e.target.closest('[data-catalog-card]');
  if(!card)return;
  const state=cardGalleryState.get(card);
  if(!state)return;
  const step=e.target.closest('[data-gallery-step]'),dot=e.target.closest('[data-gallery-index]');
  if(step||dot){
   e.preventDefault();e.stopPropagation();state.suppressUntil=0;
   const control=step||dot;
   // Some mobile browsers suppress the synthetic click immediately after a
   // swipe. A completed touch tap is handled on pointerup instead, exactly once.
   if(e.detail>0&&state.handledTouch?.control===control&&Date.now()<state.handledTouch.until){state.handledTouch=null;return;}
   selectCatalogPhoto(card,step?state.index+Number(step.dataset.galleryStep):Number(dot.dataset.galleryIndex));return;
  }
  if(Date.now()<state.suppressUntil){e.preventDefault();e.stopPropagation();return;}
  if(e.target.closest('a,button,input,select,textarea')||e.button!==0||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey)return;
  location.href=card.querySelector('a[data-card-link]').href;
 },true);
 root.addEventListener('keydown',e=>{
  const card=e.target.closest('[data-catalog-card]'),state=card&&cardGalleryState.get(card);
  if(!state||state.photos.length<2||!e.target.closest('.catalog-gallery'))return;
  if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();selectCatalogPhoto(card,state.index+(e.key==='ArrowRight'?1:-1));}
 });
 root.addEventListener('pointerdown',e=>{
  const card=e.target.closest('[data-catalog-card]'),state=card&&cardGalleryState.get(card);
  if(!state||!e.isPrimary||e.button!==0)return;
  // A fresh, intentional pointer press must not be blocked by a prior swipe.
  state.suppressUntil=0;state.handledTouch=null;state.touchControl=null;
  const control=e.target.closest('[data-gallery-step],[data-gallery-index]');
  if(control&&e.pointerType==='touch'){
   state.touchControl={control,id:e.pointerId,x:e.clientX,y:e.clientY};return;
  }
  if(state.photos.length<2||!e.target.closest('.catalog-gallery')||e.target.closest('button'))return;
  state.gesture={id:e.pointerId,x:e.clientX,y:e.clientY};
  e.target.closest('.catalog-gallery').setPointerCapture?.(e.pointerId);
 });
 root.addEventListener('pointerup',e=>{
  const card=e.target.closest('[data-catalog-card]'),state=card&&cardGalleryState.get(card),start=state?.gesture;
  const tap=state?.touchControl;
  if(tap?.id===e.pointerId){
   state.touchControl=null;
   if(Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<=12&&tap.control.contains(document.elementFromPoint(e.clientX,e.clientY))){
    state.handledTouch={control:tap.control,until:Date.now()+1000};
    selectCatalogPhoto(card,tap.control.hasAttribute('data-gallery-step')?state.index+Number(tap.control.dataset.galleryStep):Number(tap.control.dataset.galleryIndex));
   }
   return;
  }
  if(!start||start.id!==e.pointerId)return;
  state.gesture=null;
  const dx=e.clientX-start.x,dy=e.clientY-start.y;
  if(Math.abs(dx)>=40&&Math.abs(dx)>Math.abs(dy)*1.2){
   state.suppressUntil=Date.now()+350;e.preventDefault();
   selectCatalogPhoto(card,state.index+(dx<0?1:-1));
  }
 });
 root.addEventListener('pointercancel',e=>{
  const card=e.target.closest('[data-catalog-card]'),state=card&&cardGalleryState.get(card);
  if(state?.gesture?.id===e.pointerId)state.gesture=null;
  if(state?.touchControl?.id===e.pointerId)state.touchControl=null;
 });
}
