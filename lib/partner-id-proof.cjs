'use strict';
// Sensitive ID documents are encrypted before upload; ImageKit stores ciphertext only.
const {randomBytes,randomUUID,createCipheriv,createDecipheriv,createHmac}=require('node:crypto');
const sharp=require('sharp');
const {rasterFormat}=require('./raster-format.cjs');
const MAX_BYTES=5*1024*1024;
const MAX_ENCODED=4*Math.ceil(MAX_BYTES/3);
const FOLDER='find-your-artist-private-id-proofs';
const TYPES=['Aadhaar (masked)','Driving licence','Other identity document'];
const EXT={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','application/pdf':'pdf'};
const FILE_ID=/^[A-Za-z0-9_-]{1,100}$/;
function fail(status,message){const e=Error(message);e.status=status;throw e;}
function key(env){
 if(!env.IMAGEKIT_PRIVATE_KEY||!/^[a-f0-9]{64}$/i.test(env.PARTNER_ID_DOCUMENT_KEY||''))
  fail(503,'Private ID proof storage is not configured. Set IMAGEKIT_PRIVATE_KEY and PARTNER_ID_DOCUMENT_KEY on the server.');
 return Buffer.from(env.PARTNER_ID_DOCUMENT_KEY,'hex');
}
const auth=env=>'Basic '+Buffer.from(env.IMAGEKIT_PRIVATE_KEY+':').toString('base64');
async function validate(proof){
 if(!TYPES.includes(proof?.type))fail(422,'Choose an identity document type.');
 const match=/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,([A-Za-z0-9+/]+={0,2})$/.exec(proof.data||'');
 if(!match||match[2].length>MAX_ENCODED)fail(422,'Choose a JPG, PNG, WebP or PDF file up to 5 MB.');
 const [,mime,encoded]=match,bytes=Buffer.from(encoded,'base64');
 if(!bytes.length||bytes.length>MAX_BYTES||bytes.toString('base64')!==encoded)fail(422,'Choose a valid file up to 5 MB.');
 if(mime==='application/pdf'){
  if(!/^%PDF-\d\.\d/.test(bytes.subarray(0,8).toString('ascii'))||!bytes.subarray(Math.max(0,bytes.length-4096)).includes(Buffer.from('%%EOF')))
   fail(422,'This is not a valid PDF document.');
 }else{
  try{
   if(rasterFormat(bytes)!==(mime==='image/jpeg'?'jpeg':EXT[mime]))throw Error();
   const image=sharp(bytes,{limitInputPixels:36_000_000,failOn:'warning'}),meta=await image.metadata();
   if(meta.format!==(mime==='image/jpeg'?'jpeg':EXT[mime])||meta.pages>1||!meta.width||!meta.height)throw Error();
   // Decode as well as checking format; do not compress/alter the original ID proof.
   await image.stats();
  }catch{fail(422,'This identity document image could not be opened. Choose a valid JPG, PNG or WebP.');}
 }
 return {bytes,mime,size:bytes.length,type:proof.type};
}
// The document is tied to its partner and metadata, preventing ciphertext substitution.
const aad=(partnerId,proof)=>Buffer.from(JSON.stringify(['fya-id-proof-v1',partnerId,proof.type,proof.mime,proof.size]));
function encrypt(bytes,partnerId,proof,secret){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',secret,iv);
 cipher.setAAD(aad(partnerId,proof));
 return Buffer.concat([iv,cipher.update(bytes),cipher.final(),cipher.getAuthTag()]).toString('base64');
}
function decrypt(encoded,partnerId,proof,secret){
 const raw=Buffer.from(encoded,'base64');
 if(raw.length!==proof.size+28||raw.toString('base64')!==encoded)fail(502,'The stored ID proof could not be verified.');
 try{
  const decipher=createDecipheriv('aes-256-gcm',secret,raw.subarray(0,12));
  decipher.setAAD(aad(partnerId,proof));decipher.setAuthTag(raw.subarray(-16));
  return Buffer.concat([decipher.update(raw.subarray(12,-16)),decipher.final()]);
 }catch{fail(502,'The stored ID proof could not be verified. Check the server encryption key.');}
}
function trustedUrl(value){
 let u;try{u=new URL(value);}catch{fail(502,'Invalid private document storage response.');}
 const m=/^\/([A-Za-z0-9_-]+)\/(find-your-artist-private-id-proofs\/[a-f0-9-]{36}\.txt)$/.exec(u.pathname);
 if(u.origin!=='https://ik.imagekit.io'||u.username||u.password||u.search||u.hash||!m)fail(502,'Invalid private document storage response.');
 return {url:u,relative:m[2]};
}
async function upload(proof,partnerId,env){
 const secret=key(env),doc=await validate(proof);
 const encrypted=encrypt(doc.bytes,partnerId,doc,secret),name=randomUUID()+'.txt';
 const form=new FormData();
 form.append('file',new Blob([encrypted],{type:'text/plain'}),name);
 form.append('fileName',name);form.append('folder','/'+FOLDER);
 form.append('isPrivateFile','true');form.append('useUniqueFileName','false');
 form.append('overwriteFile','false');form.append('responseFields','isPrivateFile');
 let res;
 try{res=await fetch('https://upload.imagekit.io/api/v1/files/upload',{method:'POST',headers:{Authorization:auth(env)},body:form,redirect:'error',signal:AbortSignal.timeout(30000)});}
 catch{fail(502,'Private ID proof upload failed. Please retry.');}
 const data=await res.json().catch(()=>null);
 if(!res.ok||(typeof data?.fileId!=='string'||!FILE_ID.test(data.fileId))||data.isPrivateFile===false)fail(502,'Private ID proof upload failed. Please retry.');
 const trusted=trustedUrl(data.url);
 if(trusted.relative!==FOLDER+'/'+name)fail(502,'Invalid private document storage response.');
 return {fileId:data.fileId,url:trusted.url.href,type:doc.type,mime:doc.mime,size:doc.size,uploadedAt:new Date()};
}
async function retrieve(proof,partnerId,env){
 const secret=key(env);
 if(!EXT[proof?.mime]||!TYPES.includes(proof.type)||!Number.isSafeInteger(proof.size)||proof.size<1||proof.size>MAX_BYTES)fail(502,'Invalid stored ID proof metadata.');
 const {url,relative}=trustedUrl(proof.url);
 // ImageKit signs the relative path + expiration; no signed URL reaches the browser.
 const expiry=Math.floor(Date.now()/1000)+60;
 url.searchParams.set('ik-t',String(expiry));
 url.searchParams.set('ik-s',createHmac('sha1',env.IMAGEKIT_PRIVATE_KEY).update(relative+expiry).digest('hex'));
 let res;
 try{res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000),headers:{Accept:'text/plain'}});}catch{fail(502,'Private ID proof could not be retrieved. Please retry.');}
 if(!res.ok||!res.body)fail(502,'Private ID proof could not be retrieved. Please retry.');
 // Bound bytes even if the upstream does not include a Content-Length.
 const max=4*Math.ceil((proof.size+28)/3),chunks=[];let count=0;
 const reader=res.body.getReader();
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;count+=value.byteLength;if(count>max){await reader.cancel();fail(502,'Invalid stored ID proof size.');}chunks.push(Buffer.from(value));}
 }catch{fail(502,'Private ID proof could not be retrieved. Please retry.');}
 if(count!==max)fail(502,'Invalid stored ID proof size.');
 return decrypt(Buffer.concat(chunks).toString('ascii'),partnerId,proof,secret);
}
async function remove(fileId,env){
 if(!FILE_ID.test(fileId)||!env.IMAGEKIT_PRIVATE_KEY)return false;
 try{
  const res=await fetch('https://api.imagekit.io/v1/files/'+encodeURIComponent(fileId),{method:'DELETE',headers:{Authorization:auth(env)},redirect:'error',signal:AbortSignal.timeout(10000)});
  return res.ok||res.status===404;
 }catch{return false;}
}
const summary=proof=>proof&&EXT[proof.mime]?{type:proof.type,mime:proof.mime,size:proof.size,uploadedAt:proof.uploadedAt}:null;
module.exports={MAX_BYTES,MAX_ENCODED,TYPES,EXT,validate,upload,retrieve,remove,summary};
