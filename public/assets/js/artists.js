'use strict';
/* artists.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'artists',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 artists=shuffleDirectory(artists);
 stageNotificationRead();
}

let selectedCat=q.get('category')||'All',nearby=null;
// Shuffle once per page load, even when the server returns a cached catalog.
const matchesFilters=(a,category,query)=>!a.banned&&listedCategories().includes(a.category)&&(category==='All'||a.category===category)&&[a.name,a.category,a.area,...a.services.map(s=>s[0])].join(' ').toLowerCase().includes(query);
function shuffleDirectory(list){
 const shuffled=[...list];
 // Fisher–Yates: every artist has an equal chance of each position.
 for(let i=shuffled.length-1;i>0;i--){
  const j=Math.floor(Math.random()*(i+1));
  [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];
 }
 // Avoid showing the same first artist on consecutive loads of this category
 // when another matching artist exists. Store only one public artist ID.
 try{
  const key='fya:directory-first:'+selectedCat;
  const query=(q.get('q')||'').trim().toLowerCase();
  const matches=shuffled.filter(a=>matchesFilters(a,selectedCat,query));
  const previous=sessionStorage.getItem(key);
  if(matches.length>1&&matches[0].id===previous){
   const next=matches[1+Math.floor(Math.random()*(matches.length-1))];
   const i=shuffled.indexOf(matches[0]),j=shuffled.indexOf(next);
   [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];
   matches[0]=next;
  }
  if(matches.length)sessionStorage.setItem(key,matches[0].id);
 }catch{/* If storage is unavailable, the catalog is still randomly shuffled. */}
 return shuffled;
}
const artistCard=(a)=>renderTemplate("artists-artistcard", {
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
const categoryFilterIcon=name=>{
 const key=categoryKey(name);
 return Object.hasOwn(categoryArtwork,key)?renderTemplate("artists-categoryfiltericon", {
  key_1: key
 }):'';
};
const pageView=()=>renderTemplate("artists-pageview-intro")+renderTemplate("artists-pageview", {
  q_get_q_1: esc(q.get('q')||''),
  content_2: ['All',...listedCategories()].map(c=>renderTemplate("artists-pageview-item", {
  c_1: esc(c),
  selectedCat_c_2: selectedCat===c,
  categoryFilterIcon_c_3: categoryFilterIcon(c),
  c_4: esc(c)
 })).join('')
 });
function updateArtists(){
 const input=$('#searchArtists');if(!input)return;
 const query=input.value.trim().toLowerCase();
 const list=(nearby??artists).filter(a=>matchesFilters(a,selectedCat,query));
 $('#browseAll').hidden=nearby===null;
 $('#resultCount').textContent=list.length?list.length+(nearby===null?' Pune':' nearby')+' artist'+(list.length===1?'':'s'):nearby?.length===0?'No artists cover this location yet.':'No artists match your filters.';
 $('#artistList').innerHTML=list.map(a=>artistCard(a)).join('');
}
async function findNearby(button){
 const status=$('#nearbyStatus');
 if(!navigator.geolocation||!window.isSecureContext){status.textContent='Location search needs HTTPS or localhost. You can still browse Pune artists.';return;}
 button.disabled=true;
 status.textContent='Getting your location…';
 try{
  const position=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{timeout:10000,maximumAge:0,enableHighAccuracy:true}));
  const point=pointOf(position.coords.latitude,position.coords.longitude);
  if(!point)throw Error('Location unavailable.');
  status.textContent='Finding artists who cover your location…';
  $('#artistList').setAttribute('aria-busy','true');
  $('#artistList').innerHTML=skeletonCards(4);
  const result=await api('/nearby?'+new URLSearchParams({lat:point.lat,lng:point.lng}));
  nearby=result.artists||[];
  if(nearby.length)saveServicePin({...point,pin:''});
  status.textContent=nearby.length?'Showing artists who cover your location, closest first.':'No artists cover this location yet. You can still browse all Pune artists.';
  updateArtists();
 }catch(e){
  nearby=null;updateArtists();
  status.textContent=e.code===1?'Location access was denied. You can still browse artists by name, service, or area.':e.code===2||e.code===3?'Could not get your location. Try again or browse all artists.':'Could not finish the nearby search. Try again or browse all artists.';
 }finally{$('#artistList').removeAttribute('aria-busy');button.disabled=false;}
}
async function perform(e){
 const chip=e.target.closest('[data-category]');
 if(chip){selectedCat=chip.dataset.category;$$('[data-category]').forEach(b=>b.setAttribute('aria-pressed',String(b===chip)));updateArtists();return;}
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act]=b.dataset.action.split(':');
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='nearby'){await findNearby(b);return;}
 if(act==='browse-all'){nearby=null;$('#nearbyStatus').textContent='Browsing all Pune artists.';updateArtists();$('[data-action=nearby]').focus();return;}
}
main.addEventListener('input',e=>{if(e.target.id==='searchArtists')updateArtists();});

function render(){
 main.innerHTML=pageView();
 updateArtists();
}

main.addEventListener('click',e=>{
 const preview=e.target.closest('[data-preview-photo]');
 if(preview){showPhoto(preview);return;}
 perform(e).catch(err=>toast(err.message));
});
$('#header').addEventListener('click',e=>perform(e).catch(err=>toast(err.message)));
function initialLoading(){
 $('#header').className='top';
 $('#header').innerHTML=renderTemplate("artists-initialloading", {
  logo_1: logo
 });
 main.className='wrap pad';
 main.setAttribute('aria-busy','true');
 main.innerHTML=renderTemplate("artists-initialloading-intro", {
  content_1: renderTemplate("artists-initialloading-title")
 })+renderTemplate("artists-initialloading-2", {
  content_1: brushLoader('Loading artists…'),
  skeletonCards_page_artists_2: skeletonCards(4)
 });
}
async function boot(){
 try{
  initialLoading();
  await refresh();
  main.removeAttribute('aria-busy');
  renderShell();render();

 }catch(error){main.removeAttribute('aria-busy');renderShell();main.innerHTML=renderTemplate("artists-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
