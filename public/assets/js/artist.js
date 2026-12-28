'use strict';
/* artist.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'artist',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}

function artistPortfolio(a){
 const photos=(a.portfolioPhotos||[]).filter(safeURL);
 return photos.length?photos.map((url,i)=>photoButton(localPhoto(url,a.name+' portfolio photo '+(i+1)),a.name+' portfolio photo '+(i+1),portfolioPhotoClass(a,url)+(i>=4?' portfolio-extra':''))).join(''):renderTemplate("artist-artistportfolio-item");
}
const pageView=()=>{const a=currentArtist();if(!artists.some(x=>x.id===a.id))return showPageMessage(missingPageView());return bindPage({
  "profile-portrait": artistPortrait(a,'profile-portrait',true,false),
  "portfolio-photos": artistPortfolio(a),
  "category": esc(a.category),
  "area": esc(a.area),
  "artist-name": esc(a.name),
  "rating": esc(a.rating??"New"),
  "review-count": a.reviews,
  "experience": a.years,
  "booking-url": artistLink(a,'book'),
  "services": a.services.map((s,i)=>renderTemplate("artist-pageview-item", {
  s_1: esc(s[0]),
  content_2: canBook(a)?btn(money(s[1]),artistLink(a,'book')+'&service='+i,''):renderTemplate("artist-pageview-item-item", {
  s_1: money(s[1])
 })
 })).join(''),
  "reviews": reviews.filter(r=>r.artistId===a.id&&!r.hidden).map(r=>renderTemplate("artist-pageview-item-2", {
  repeat_r_rating_1: '★'.repeat(r.rating),
  r_text_2: esc(r.text),
  r_name_3: esc(r.name)
 })).join('')||renderTemplate("artist-pageview-item-3")
 })};
async function perform(e){
 const portfolioToggle=e.target.closest('[data-action="portfolio-more"]');
 if(portfolioToggle){
  const open=portfolioToggle.getAttribute('aria-expanded')!=='true';
  portfolioToggle.setAttribute('aria-expanded',String(open));
  portfolioToggle.closest('.artist-portfolio').classList.toggle('is-expanded',open);
  portfolioToggle.querySelector('span').textContent=open?'View fewer':'View all';
  return;
 }
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act]=b.dataset.action.split(':');
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
}

function render(){
 if(!pageView())return;
 const a=currentArtist();
 $('#artistBookLink').hidden=!canBook(a);
 $('#artistUnavailable').hidden=canBook(a);
 const more=$('#portfolioMore');more.hidden=(a.portfolioPhotos||[]).filter(safeURL).length<=4;
 more.setAttribute('aria-expanded','false');more.querySelector('span').textContent='View all';
 more.closest('.artist-portfolio').classList.remove('is-expanded');
}

main.addEventListener('click',e=>{
 const preview=e.target.closest('[data-preview-photo]');
 if(preview){showPhoto(preview);return;}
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
