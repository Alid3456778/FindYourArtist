'use strict';
/* artist.html: page-specific rendering, actions and state. */
// Rearrange real HTML sections rather than CSS visual order so keyboard and
// screen-reader reading order also match on narrow screens.
const mobileProfileLayout=window.matchMedia('(max-width:650px)');
function arrangeProfileSections(){
 const sections=$('.artist-profile-content'),services=$('.artist-services'),portfolio=$('.artist-portfolio');
 if(!sections||!services||!portfolio)return;
 const first=mobileProfileLayout.matches?services:portfolio;
 if(sections.firstElementChild!==first)sections.prepend(first);
}
arrangeProfileSections();
mobileProfileLayout.addEventListener('change',arrangeProfileSections);
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'artist',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}

const categoryGlyphs={
 makeup:'<path d="m14 3 7 7-8 8-7-7zM9 14l-6 6m11-17-3 3 7 7 3-3"/><path d="M2 7v4m-2-2h4"/>',
 mehndi:'<path d="M12 3c-4 0-6 3-5 5 1 2 4 2 5 0-1 2-1 5 0 7 1-2 1-5 0-7 1 2 4 2 5 0 1-2-1-5-5-5Z"/><path d="M12 15v6m0-3c-4-1-6-3-7-6m7 6c4-1 6-3 7-6"/>',
 nails:'<path d="M9 4h6v6H9zm-3 6h12a2 2 0 0 1 2 2v8H4v-8a2 2 0 0 1 2-2Z"/><path d="M8 14v3"/>',
 hair:'<circle cx="6" cy="18" r="3"/><circle cx="18" cy="18" r="3"/><path d="M8 16 20 3M16 16 4 3M12 11l3 3"/>'
};
function serviceGlyph(category,name=''){
 const key=String(category||'').toLowerCase();
 const label=String(name||'').toLowerCase();
 const type=/hair|braid|updo/.test(label)?'hair':/mehndi|mehendi|henna|mehandi/.test(label)?'mehndi':/nail|manicure|pedicure/.test(label)?'nails':/makeup|make up/.test(label)?'makeup':
  /hair/.test(key)?'hair':/mehndi|mehendi|henna|mehandi/.test(key)?'mehndi':/nail/.test(key)?'nails':/makeup|make up/.test(key)?'makeup':'';
 return type?'<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">'+categoryGlyphs[type]+'</svg>':icon('sparkle');
}
function artistPortfolio(a){
 const photos=(a.portfolioPhotos||[]).filter(safeURL);
 return photos.length?photos.map((url,i)=>photoButton(localPhoto(url,a.name+' portfolio photo '+(i+1)),a.name+' portfolio photo '+(i+1),portfolioPhotoClass(a,url)+(i>=6?' portfolio-extra':''))).join(''):renderTemplate('artist-artistportfolio-item');
}
const publicReviews=a=>reviews.filter(r=>r.artistId===a.id&&!r.hidden);
const reviewCount=a=>Math.max(0,Number(a.reviews)||0);
function renderReviews(a){
 return publicReviews(a).map((r,i)=>{
  const rating=Math.max(0,Math.min(5,Math.round(Number(r.rating)||0)));
  const name=r.name||'Customer';
  return renderTemplate('artist-pageview-item-2',{
   extra:i>=2?'review-extra':'',initials:esc(initials({name})),rating,
   repeat_r_rating_1:'★'.repeat(rating)+'☆'.repeat(5-rating),r_text_2:esc(r.text||''),r_name_3:esc(name)
  });
 }).join('')||renderTemplate('artist-pageview-item-3');
}
const pageView=()=>{const a=currentArtist();if(!artists.some(x=>x.id===a.id))return showPageMessage(missingPageView());return bindPage({
  "profile-portrait": artistPortrait(a,'profile-portrait',true,false),
  "portfolio-photos": artistPortfolio(a),
  "category-icon":serviceGlyph(a.category),
  "category": esc(artistCategoryLabel(a.category)),
  "artist-name": esc(a.name),
  "rating": esc(reviewCount(a)>0?a.rating??'New':'New'),
  "review-count": reviewCount(a)===1?'1 review':reviewCount(a)+' reviews',
  "experience": esc(artistExperience(a)),
  "bio":esc(String(a.bio||'').trim()),
  "display-price": esc(artistPriceLabel(a)),
  "booking-url": artistLink(a,'book'),
  "services": (a.services||[]).map((s,i)=>renderTemplate(canBook(a)?'artist-pageview-item':'artist-pageview-item-item',{
   s_1:esc(s[0]),service_icon:serviceGlyph(a.category,s[0]),price:esc(money(s[1])),url:esc(artistLink(a,'book')+'&service='+i)
  })).join('')||renderTemplate('artist-no-services'),
  "reviews":renderReviews(a)
 })};
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act]=b.dataset.action.split(':');
 if(act==='portfolio-more'){
  const photos=$$('#artist-portfolio-grid [data-preview-photo]');
  if(photos.length)showPhoto(photos[0],photos,b);
  return;
 }
 if(act==='reviews-more'){
  const open=b.getAttribute('aria-expanded')!=='true';
  b.setAttribute('aria-expanded',String(open));
  $('#artistReviews').classList.toggle('is-expanded',open);
  b.querySelector('span').textContent=open?'View fewer':'View all reviews';
  return;
 }
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
}
function render(){
 if(!pageView())return;
 const a=currentArtist(),bookable=canBook(a);
 $('#artistBio').hidden=!String(a.bio||'').trim();
 $('#artistBookLink').hidden=!bookable;
 $('#artistTimeHint').hidden=!bookable;
 $('#artistUnavailable').hidden=bookable;
 $('#portfolioMore').hidden=!(a.portfolioPhotos||[]).filter(safeURL).length;
 $('#reviewsMore').hidden=publicReviews(a).length<=2;
 $('#reviewsMore').setAttribute('aria-expanded','false');
 $('#reviewsMore span').textContent='View all reviews';
 $('#artistReviews').classList.remove('is-expanded');
}

main.addEventListener('click',e=>{
 const preview=e.target.closest('[data-preview-photo]');
 if(preview){showPhoto(preview,$$('#artist-portfolio-grid [data-preview-photo]'));return;}
 perform(e).catch(err=>toast(err.message));
});
$('#header').addEventListener('click',e=>perform(e).catch(err=>toast(err.message)));
function initialLoading(){
 main.className='wrap pad';
 main.setAttribute('aria-busy','true');
 showPageMessage(renderTemplate("artist-initialloading-intro", {
  content_1: renderTemplate("artist-initialloading-title-2")
 })+renderTemplate("artist-initialloading-2", {
  content_1: brushLoader('Loading artist profile…'),
  skeletonCards_page_artists_2: skeletonCards(2)
 }));
}
async function boot(){
 try{
  initialLoading();
  await refresh();
  main.removeAttribute('aria-busy');
  renderShell();render();

 }catch(error){main.removeAttribute('aria-busy');renderShell();showPageMessage(renderTemplate("artist-boot-intro-3")+renderTemplate("artist-link-reload-page",{url:esc(location.pathname+location.search)}));}
}
boot();
