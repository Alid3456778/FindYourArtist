/* Resize selected photos before the partner form uploads them. */
(() => {
'use strict';
const states=new WeakMap(),limit=6, size=135000, allowed=['image/jpeg','image/png','image/webp'];
const isImage=v=>typeof v==='string'&&v.length<=size&&/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
const sourceOk=v=>isImage(v)||typeof v==='string'&&/^https:\/\/[^\s"<>]+$/i.test(v);
const esc=v=>v.replaceAll('&','&amp;').replaceAll('"','&quot;');
const previews=(p,imgs)=>[
 p?`<img src="${esc(p)}" width="80" height="80" alt="Profile photo preview"><button type="button" class="btn" data-photo-remove="profile">Remove profile photo</button>`:'<small>No custom photo.</small>',
 imgs.length?imgs.map((x,i)=>`<div><img src="${esc(x)}" width="96" height="72" alt="Portfolio photo ${i+1}"><button type="button" class="btn" data-photo-remove="${i}" aria-label="Remove portfolio photo ${i+1}">Remove</button></div>`).join(''):'<small>No portfolio photos added.</small>'
];
function markup(a){
 const p=sourceOk(a?.profilePhoto)?a.profilePhoto:'',g=Array.isArray(a?.portfolioPhotos)?a.portfolioPhotos.filter(sourceOk).slice(0,limit):[];
 const [av,ga]=previews(p,g);
 return `<section class="card form" data-fya-photos><h2>Partner photos</h2><p>Choose a profile photo separately from up to six portfolio images. Photos are uploaded when you save the partner.</p>
 <label>Profile photo<input type="file" accept="image/jpeg,image/png,image/webp" data-photo-profile></label><div class="row" data-photo-avatar>${av}</div>
 <label>Portfolio images<input type="file" accept="image/jpeg,image/png,image/webp" multiple data-photo-portfolio></label><div class="row" data-photo-gallery>${ga}</div>
 <small data-photo-status role="status" aria-live="polite"></small></section>`;
}
async function compress(file,max){
 if(!allowed.includes(file.type)||file.size>12*1024*1024)throw Error('Choose a JPG, PNG or WebP image up to 12 MB.');
 const url=URL.createObjectURL(file),im=new Image();
 try{
  im.src=url;try{await im.decode()}catch{throw Error('This image could not be opened.');}
  if(!im.naturalWidth||!im.naturalHeight||im.naturalWidth*im.naturalHeight>36000000)throw Error('Choose an image up to 36 megapixels.');
  const ca=document.createElement('canvas'),ctx=ca.getContext('2d');if(!ctx)throw Error('Photo preparation is unavailable.');
  for(const ratio of [1,.75,.55,.4]){
   const scale=Math.min(1,max*ratio/Math.max(im.naturalWidth,im.naturalHeight));
   ca.width=Math.max(1,Math.round(im.naturalWidth*scale));ca.height=Math.max(1,Math.round(im.naturalHeight*scale));
   ctx.fillStyle='#fff';ctx.fillRect(0,0,ca.width,ca.height);ctx.drawImage(im,0,0,ca.width,ca.height);
   for(const quality of [.84,.72,.6]){
    let data=ca.toDataURL('image/webp',quality);if(!data.startsWith('data:image/webp;'))data=ca.toDataURL('image/jpeg',quality);
    if(isImage(data))return data;
   }
  }
  throw Error('Could not compress this image. Try a smaller one.');
 }finally{URL.revokeObjectURL(url)}
}
function bind(root){
 const form=root.querySelector('[data-fya-photos]');if(!form||states.has(form))return;
 const avatar=form.querySelector('[data-photo-avatar]'),gallery=form.querySelector('[data-photo-gallery]'),profile=form.querySelector('[data-photo-profile]'),portfolio=form.querySelector('[data-photo-portfolio]'),notice=form.querySelector('[data-photo-status]');
 const state={profilePhoto:avatar.querySelector('img')?.getAttribute('src')||'',portfolioPhotos:[...gallery.querySelectorAll('img')].map(x=>x.getAttribute('src')).filter(sourceOk),busy:false};
 states.set(form,state);
 const draw=()=>{
  [avatar.innerHTML,gallery.innerHTML]=previews(state.profilePhoto,state.portfolioPhotos);
  profile.disabled=state.busy;portfolio.disabled=state.busy||state.portfolioPhotos.length>=limit;
  form.querySelectorAll('[data-photo-remove]').forEach(b=>b.disabled=state.busy);
 };
 form.addEventListener('change',async e=>{
  if(e.target!==profile&&e.target!==portfolio)return;
  const files=[...e.target.files]; e.target.value='';
  if(state.busy||!files.length)return;
  if(e.target===portfolio&&files.length+state.portfolioPhotos.length>limit){notice.textContent='Choose fewer images. The portfolio limit is six.';return;}
  state.busy=true;notice.textContent='Preparing photos…';draw();
  try{
   if(e.target===profile)state.profilePhoto=await compress(files[0],720);
   else{const next=[];for(const file of files)next.push(await compress(file,960));state.portfolioPhotos.push(...next);}
   notice.textContent='Preview ready. Save the partner to keep these photos.';
  }catch(error){notice.textContent=error.message}
  finally{state.busy=false;draw()}
 });
 form.addEventListener('click',e=>{
  const b=e.target.closest('[data-photo-remove]');if(!b||state.busy)return;
  if(b.dataset.photoRemove==='profile')state.profilePhoto='';else state.portfolioPhotos.splice(Number(b.dataset.photoRemove),1);
  draw();(b.dataset.photoRemove==='profile'?profile:portfolio).focus();notice.textContent='Photo removed. Save the partner to keep the change.';
 });
}
function data(root){
 bind(root);const v=states.get(root.querySelector('[data-fya-photos]'));if(v?.busy)throw Error('Wait for the photos to finish preparing.');
 return {profilePhoto:v?.profilePhoto||'',portfolioPhotos:[...(v?.portfolioPhotos||[])]};
}
window.FYAPhotos=Object.freeze({markup,bind,data,isImage});
})();
