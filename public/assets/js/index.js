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
  content_9: renderTemplate("index-link-view-profile",{url:esc(artistLink(a))})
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
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act]=b.dataset.action.split(':');
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
}

// Only server data is filled in here. All fixed content lives in index.html.
function render(){
 $('#home-categories').innerHTML=listedCategories().map(categoryTile).join('');
 const featured=featuredHomeArtists();
 $('#featured').hidden=!featured.length;
 $('#featured-list').innerHTML=featured.map(artistCard).join('');
}

main.addEventListener('click',e=>{
 const preview=e.target.closest('[data-preview-photo]');
 if(preview){showPhoto(preview);return;}
 perform(e).catch(err=>toast(err.message));
});
$('#header').addEventListener('click',e=>perform(e).catch(err=>toast(err.message)));
function initialLoading(){
 main.setAttribute('aria-busy','true');
 $('#home-categories').innerHTML=brushLoader('Loading services…');
}
async function boot(){
 initialLoading();
 try{
  await refresh();
  main.removeAttribute('aria-busy');renderShell();render();
 }catch(error){
  main.removeAttribute('aria-busy');renderShell();
  $('#home-categories').innerHTML='<p class="muted">Services could not load. Please reload the page.</p>';
 }
 if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();
}
boot();
