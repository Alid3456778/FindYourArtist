'use strict';
/* artists.html: page-specific rendering, actions and state. */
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
 const list=(nearby??artists).filter(a=>!a.banned&&listedCategories().includes(a.category)&&(selectedCat==='All'||a.category===selectedCat)&&[a.name,a.category,a.area,...a.services.map(s=>s[0])].join(' ').toLowerCase().includes(query));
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
  if(nearby.length){pinState={...point,pin:''};persistServicePin();}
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
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='nearby'){await findNearby(b);return;}
 if(act==='browse-all'){nearby=null;$('#nearbyStatus').textContent='Browsing all Pune artists.';updateArtists();$('[data-action=nearby]').focus();return;}
}
async function submit(f){
 const d=new FormData(f),v=n=>String(d.get(n)||'').trim(),password=String(d.get('password')||'');
}
main.addEventListener('input',e=>{if(e.target.id==='searchArtists')updateArtists();});

function render(){
 main.innerHTML=pageView();
 updateArtists();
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
 $('#header').innerHTML=renderTemplate("artists-initialloading", {
  logo_1: logo
 });
 main.className='wrap '+(page==='index'?'':'pad');
 main.setAttribute('aria-busy','true');
 main.innerHTML=renderTemplate("artists-initialloading-intro", {
  content_1: page==='artists'?renderTemplate("artists-initialloading-title"):page==='artist'?renderTemplate("artists-initialloading-title-2"):renderTemplate("artists-initialloading-title-3")
 })+renderTemplate("artists-initialloading-2", {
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
  if((isInternal&&me?.role!==role)||(!isInternal&&restricted&&me?.role!=='customer')){renderShell();main.innerHTML=renderTemplate("artists-boot-intro");return;}
  renderShell();render();
  if(['index','policy','about'].includes(page)&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();

 }catch(error){main.removeAttribute('aria-busy');renderShell();if(page==='contact'){main.innerHTML=renderTemplate("artists-boot-intro-2")+contactChannels();return;}main.innerHTML=renderTemplate("artists-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
