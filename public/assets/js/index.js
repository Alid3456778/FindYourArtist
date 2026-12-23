'use strict';
/* index.html: page-specific rendering, actions and state. */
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
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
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
main.addEventListener('submit',async e=>{
 const f=e.target;if(!f.dataset.form)return;e.preventDefault();
 const b=f.querySelector('button[type=submit],button:not([type])');if(b)b.disabled=true;
 try{await submit(f);}catch(err){toast(err.message);}finally{if(b)b.disabled=false;}
});
function initialLoading(){
 if(!['index','artists','artist','book'].includes(page))return;
 $('#header').className='top';
 $('#header').innerHTML=renderTemplate("index-initialloading", {
  logo_1: logo
 });
 main.className='wrap '+(page==='index'?'':'pad');
 main.setAttribute('aria-busy','true');
 if(page==='index'){
  // Render the story and preloaded hero immediately; leave data-dependent sections to the catalog.
  const home=document.createElement('template');home.innerHTML=pageView();
  main.append(home.content.querySelector('.hero')); // Only move the hero, no extra image requests.
  main.insertAdjacentHTML('beforeend',renderTemplate("index-initialloading-2", {
  content_1: brushLoader('Loading services and artists…'),
  skeletonCards_2: skeletonCards(2)
 }));
 }else main.innerHTML=renderTemplate("index-initialloading-intro", {
  content_1: page==='artists'?renderTemplate("index-initialloading-title"):page==='artist'?renderTemplate("index-initialloading-title-2"):renderTemplate("index-initialloading-title-3")
 })+renderTemplate("index-initialloading-3", {
  content_1: brushLoader('Loading '+(page==='artists'?'artists':page==='artist'?'artist profile':'booking details')+'…'),
  skeletonCards_page_artists_2: skeletonCards(page==='artists'?4:2)
 });
}
async function boot(){

 try{
  initialLoading();
  await refresh();
  main.removeAttribute('aria-busy');
  if(me&&['login','register'].includes(page)){location.replace(postAuthRoute());return;}
  const restricted=isInternal||['account','book','booking','bookings'].includes(page);
  if(restricted&&!me){location.replace('login.html?next='+encodeURIComponent(location.pathname.split('/').at(-1)+location.search));return;}
  if((isInternal&&me?.role!==role)||(!isInternal&&restricted&&me?.role!=='customer')){renderShell();main.innerHTML=renderTemplate("index-boot-intro");return;}
  renderShell();render();
  if(['index','policy','about'].includes(page)&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();

 }catch(error){main.removeAttribute('aria-busy');renderShell();if(page==='contact'){main.innerHTML=renderTemplate("index-boot-intro-2")+contactChannels();return;}main.innerHTML=renderTemplate("index-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
