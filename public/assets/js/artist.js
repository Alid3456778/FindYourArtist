'use strict';
/* artist.html: page-specific rendering, actions and state. */
function artistPortfolio(a){
 const photos=(a.portfolioPhotos||[]).filter(safeURL);
 return renderTemplate("artist-artistportfolio", {
  content_1: photos.length?photos.map((url,i)=>photoButton(localPhoto(url,a.name+' portfolio photo '+(i+1)),a.name+' portfolio photo '+(i+1),i>=4?'portfolio-extra':'')).join(''):renderTemplate("artist-artistportfolio-item"),
  content_2: photos.length>4?renderTemplate("artist-artistportfolio-item-2", {
  chevron_1: chevron
 }):''
 });
}
const pageView=()=>{const a=currentArtist();if(!artists.some(x=>x.id===a.id))return views['404']();return renderTemplate("artist-pageview", {
  content_1: artistPortrait(a,'profile-portrait',true,true),
  artistPortfolio_a_2: artistPortfolio(a),
  a_category_3: esc(a.category),
  a_area_4: esc(a.area),
  a_name_5: esc(a.name),
  a_rating_New_6: esc(a.rating??"New"),
  a_reviews_7: a.reviews,
  a_years_8: a.years,
  content_9: canBook(a)?btn('Book now →',artistLink(a,'book')):status('Not taking bookings'),
  content_10: a.services.map((s,i)=>renderTemplate("artist-pageview-item", {
  s_1: esc(s[0]),
  content_2: canBook(a)?btn(money(s[1]),artistLink(a,'book')+'&service='+i,''):renderTemplate("artist-pageview-item-item", {
  s_1: money(s[1])
 })
 })).join(''),
  content_11: reviews.filter(r=>r.artist===a.name&&!r.hidden).map(r=>renderTemplate("artist-pageview-item-2", {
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
 $('#header').innerHTML=renderTemplate("artist-initialloading", {
  logo_1: logo
 });
 main.className='wrap '+(page==='index'?'':'pad');
 main.setAttribute('aria-busy','true');
 main.innerHTML=renderTemplate("artist-initialloading-intro", {
  content_1: page==='artists'?renderTemplate("artist-initialloading-title"):page==='artist'?renderTemplate("artist-initialloading-title-2"):renderTemplate("artist-initialloading-title-3")
 })+renderTemplate("artist-initialloading-2", {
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
  if((isInternal&&me?.role!==role)||(!isInternal&&restricted&&me?.role!=='customer')){renderShell();main.innerHTML=renderTemplate("artist-boot-intro");return;}
  renderShell();render();
  if(['index','policy','about'].includes(page)&&location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView();

 }catch(error){main.removeAttribute('aria-busy');renderShell();if(page==='contact'){main.innerHTML=renderTemplate("artist-boot-intro-2")+contactChannels();return;}main.innerHTML=renderTemplate("artist-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
