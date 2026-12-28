/* Resize selected photos before the partner form uploads them. */
(() => {
'use strict';
const states=new WeakMap(),limit=6, size=135000, allowed=['image/jpeg','image/png','image/webp'];
const isImage=v=>typeof v==='string'&&v.length<=size&&/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
const sourceOk=v=>isImage(v)||typeof v==='string'&&/^https:\/\/[^\s"<>]+$/i.test(v);
const esc=v=>v.replaceAll('&','&amp;').replaceAll('"','&quot;');
const previews=(p,imgs,marked=[])=>[
 p?renderTemplate("admin-partner-form-photos-previews", {
  p_1: esc(p)
 }):renderTemplate("admin-partner-form-photos-previews-2"),
 imgs.length?imgs.map((x,i)=>renderTemplate("admin-partner-form-photos-previews-3", {
  x_1: esc(x),
  i_2: i+1,
  i_3: i,
  i_4: i+1,
  mark_5: marked.includes(x)?'portfolio-watermarked':'portfolio-watermark-fallback'
 })).join(''):renderTemplate("admin-partner-form-photos-previews-4")
];
function initialize(root,a){
 const form=root.querySelector('[data-fya-photos]');if(!form)return;
 const p=sourceOk(a?.profilePhoto)?a.profilePhoto:'',g=Array.isArray(a?.portfolioPhotos)?a.portfolioPhotos.filter(sourceOk).slice(0,limit):[];
 const [avatar,gallery]=previews(p,g,Array.isArray(a?.portfolioWatermarked)?a.portfolioWatermarked:[]);
 form.querySelector('[data-photo-avatar]').innerHTML=avatar;
 form.querySelector('[data-photo-gallery]').innerHTML=gallery;
 bind(root);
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
 const state={profilePhoto:avatar.querySelector('img')?.getAttribute('src')||'',portfolioPhotos:[...gallery.querySelectorAll('img')].map(x=>x.getAttribute('src')).filter(sourceOk),watermarked:[...gallery.querySelectorAll('.portfolio-watermarked img')].map(x=>x.getAttribute('src')),busy:false};
 states.set(form,state);
 const draw=()=>{
  [avatar.innerHTML,gallery.innerHTML]=previews(state.profilePhoto,state.portfolioPhotos,state.watermarked);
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
window.FYAPhotos=Object.freeze({initialize,bind,data,isImage});
})();

