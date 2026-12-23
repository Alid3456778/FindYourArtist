'use strict';
/* index.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'index',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}

const artistCard=(a)=>renderTemplate("index-artistcard", {
  artistPortrait_a_listing_portrait_1: artistPortrait(a,'listing-portrait'),
  a_name_2: esc(a.name),
  a_rating_New_3: esc(a.rating??"New"),
  a_reviews_4: esc(a.reviews||0),
  a_category_5: esc(a.category),
  a_area_6: esc(a.area),
  canBook_a_status_Unavailable_7: canBook(a)?'':status('Unavailable'),
  content_8: money((a.services.length?Math.min(...a.services.map(s=>s[1])):0)),
  content_9: btn('View profile →',artistLink(a),'')
 });
const categoryTile=name=>{
 const key=categoryKey(name),url='artists.html?category='+encodeURIComponent(name);
 if(!Object.hasOwn(categoryArtwork,key))return renderTemplate("index-categorytile", {
  url_1: url,
  name_2: esc(name)
 });
 const [width,height]=categoryArtwork[key];
 return renderTemplate("index-categorytile-2", {
  url_1: url,
  name_2: esc(name),
  key_3: key,
  key_4: key,
  key_5: key,
  width_6: width,
  width_7: width,
  height_8: height
 });
};
const featuredHomeArtists=()=>artists.filter(a=>a.featured===true&&!a.banned&&listedCategories().includes(a.category));
const pageView=()=>renderTemplate("index-pageview", {
  content_1: img('hero','Indian bride in traditional red attire','',true),
  icon_pin_2: icon('pin'),
  icon_calendar_3: icon('calendar'),
  icon_shield_4: icon('shield'),
  listedCategories_map_categoryTile_join_5: listedCategories().map(categoryTile).join(''),
  content_6: featuredHomeArtists().length?renderTemplate("index-pageview-item", {
  content_1: featuredHomeArtists().map(a=>artistCard(a)).join('')
 }):'',
  icon_calendar_7: icon('calendar'),
  icon_heart_8: icon('heart')
 });
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
}

function render(){
 main.innerHTML=pageView();
}
async function reloadState(msg){
 await refresh();render();if(msg)toast(msg);
}

main.addEventListener('click',e=>{
 const preview=e.target.closest('[data-preview-photo]');
 if(preview){showPhoto(preview);return;}
 perform(e).catch(err=>toast(err.message));
});
$('#header').addEventListener('click',e=>perform(e).catch(err=>toast(err.message)));
function initialLoading(){
 $('#header').className='top';
 $('#header').innerHTML=renderTemplate("index-initialloading", {
  logo_1: logo
 });
 main.className='wrap';
 main.setAttribute('aria-busy','true');
  // Render the story and preloaded hero immediately; leave data-dependent sections to the catalog.
  const home=document.createElement('template');home.innerHTML=pageView();
  main.append(home.content.querySelector('.hero')); // Only move the hero, no extra image requests.
  main.insertAdjacentHTML('beforeend',renderTemplate("index-initialloading-2", {
  content_1: brushLoader('Loading services and artists…'),
  skeletonCards_2: skeletonCards(2)
 }));

}
async function boot(){
 try{
  initialLoading();
  await refresh();
  main.removeAttribute('aria-busy');
  renderShell();render();
  if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();

 }catch(error){main.removeAttribute('aria-busy');renderShell();main.innerHTML=renderTemplate("index-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
