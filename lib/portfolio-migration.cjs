'use strict';
// The migration only reads app-owned ImageKit portfolio records. It never fetches
// a URL supplied by a browser, follows redirects, or touches identity documents.
const {randomUUID}=require('node:crypto');
const sharp=require('sharp');
const {watermarkPortfolio}=require('./portfolio-watermark.cjs');
const {rasterFormat}=require('./raster-format.cjs');
const MAX_SOURCE_BYTES=12*1024*1024,MAX_METADATA_BYTES=64*1024;
const FILE_ID=/^[A-Za-z0-9_-]{1,100}$/;
const FOLDER='/find-your-artist';
function check(condition,message){if(!condition)throw Error(message);}
const URL_ERRORS={
 invalid:'Unsupported stored portfolio URL: invalid URL.',
 host:'Unsupported stored portfolio URL: expected the secure default ImageKit delivery host.',
 path:'Unsupported stored portfolio URL: photo is not in the Find Your Artist image folder.',
 query:'Unsupported stored portfolio URL: only the ImageKit updatedAt cache timestamp is accepted.'
};
function sourceURL(value){
 let u;try{u=new URL(value);}catch{throw Error(URL_ERRORS.invalid);}
 check(u.origin==='https://ik.imagekit.io'&&!u.username&&!u.password&&!u.hash,URL_ERRORS.host);
 // ImageKit's own asset responses include ?updatedAt=<milliseconds>. It is a
 // cache-busting timestamp, not a different file or a transformation. Accept
 // this parameter only, and use account + path for identity comparisons.
 const params=[...u.searchParams];
 check(params.length===0||(params.length===1&&params[0][0]==='updatedAt'&&/^\d{1,16}$/.test(params[0][1])),URL_ERRORS.query);
 const m=/^\/([A-Za-z0-9_-]+)(\/find-your-artist\/[A-Za-z0-9_-]+\.(?:webp|jpe?g|png))$/.exec(u.pathname);
 check(m,URL_ERRORS.path);
 return {url:u.href,account:m[1],path:m[2]};
}
async function readBounded(response,max){
 check(response.ok&&response.body,'ImageKit returned an unavailable asset.');
 const declared=response.headers.get('content-length');
 if(declared!==null&&Number(declared)>max){await response.body.cancel().catch(()=>{});throw Error('Image exceeds the permitted download size.');}
 const reader=response.body.getReader(),chunks=[];let count=0;
 try{
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   count+=value.byteLength;check(count<=max,'Image exceeds the permitted download size.');
   chunks.push(Buffer.from(value));
  }
 }catch(error){await reader.cancel().catch(()=>{});throw error;}
 check(count>0,'ImageKit returned an empty response.');
 return Buffer.concat(chunks,count);
}
async function readJSON(response){
 try{return JSON.parse((await readBounded(response,MAX_METADATA_BYTES)).toString('utf8'));}
 catch{throw Error('ImageKit metadata request failed. Verify Media Library permissions and retry.');}
}
function imageKit({key,fetchImpl=globalThis.fetch}){
 check(typeof key==='string'&&key.length,'Set IMAGEKIT_PRIVATE_KEY before migrating portfolio photographs.');
 const auth='Basic '+Buffer.from(key+':').toString('base64');
 const request=async(url,options)=>{try{return await fetchImpl(url,{...options,redirect:'error',signal:AbortSignal.timeout(30000)});}catch{throw Error('ImageKit request failed or redirected. Retry after checking connectivity.');}};
 async function details(photo){
  check(FILE_ID.test(photo?.fileId||''),'Missing or invalid ImageKit file ID. Re-upload manually.');
  const source=sourceURL(photo.url);
  const res=await request('https://api.imagekit.io/v1/files/'+encodeURIComponent(photo.fileId)+'/details',{headers:{Authorization:auth,Accept:'application/json'}});
  const data=await readJSON(res);
  check(data.fileId===photo.fileId&&data.fileType==='image'&&data.filePath===source.path&&data.isPrivateFile!==true&&data.isPublished!==false,'ImageKit ownership or portfolio folder could not be verified.');
  const verified=sourceURL(data.url);
  check(verified.account===source.account&&verified.path===source.path,'ImageKit file ID does not match the stored portfolio URL.');
  check(!Number.isFinite(data.size)||data.size<=MAX_SOURCE_BYTES,'Image exceeds the permitted download size.');
  // Fetch ImageKit's authenticated current URL, not a stale cache timestamp
  // from MongoDB. Both locations must name the same account and exact file.
  return verified;
 }
 async function download(source){
  // Fetch the original bytes, not the CDN's default lossy transformation.
  const url=new URL(source.url);url.searchParams.set('tr','orig-true');
  // Do not send the private key to the CDN.
  const res=await request(url.href,{headers:{Accept:'image/webp,image/jpeg,image/png'}});
  return readBounded(res,MAX_SOURCE_BYTES);
 }
 async function upload(bytes,account){
  const name='watermarked-'+randomUUID()+'.webp',form=new FormData();
  form.append('file',new Blob([bytes],{type:'image/webp'}),name);
  form.append('fileName',name);form.append('folder',FOLDER);
  form.append('useUniqueFileName','false');form.append('overwriteFile','false');
  const data=await readJSON(await request('https://upload.imagekit.io/api/v1/files/upload',{method:'POST',headers:{Authorization:auth},body:form}));
  const newId=FILE_ID.test(data?.fileId||'')?data.fileId:null;
  try{
   check(newId,'ImageKit did not return a valid upload ID.');
   const photo={url:data.url,fileId:newId,watermarked:true};
   const verified=await details(photo);
   check(verified.account===account&&verified.path===FOLDER+'/'+name,'Unexpected ImageKit upload destination.');
   // Confirm the remote asset really contains these exact embedded watermark bytes.
   check((await download(verified)).equals(bytes),'ImageKit did not return the uploaded watermarked bytes.');
   return photo;
  }catch(e){if(newId)e.uploadedFileId=newId;throw e;}
 }
 async function removeNewCopy(photo){
  // Only invoked after a known failed CAS, for the random new copy verified by
  // upload(). Never use it on an original; an uncertain failure keeps the copy.
  try{
   await details(photo);
   const res=await request('https://api.imagekit.io/v1/files/'+encodeURIComponent(photo.fileId),{method:'DELETE',headers:{Authorization:auth}});
   return res.ok||res.status===404;
  }catch{return false;}
 }
 return {details,download,upload,removeNewCopy};
}

async function normalizeAndWatermark(bytes){
 // Reject non-raster/container formats before invoking the native image decoder.
 const format=rasterFormat(bytes);
 check(format,'Unsupported portfolio image format. Re-upload a JPG, PNG or WebP.');
 try{
  const input=sharp(bytes,{limitInputPixels:20_000_000,failOn:'warning'});
  const metadata=await input.metadata();
  check(metadata.format===format&&(!metadata.pages||metadata.pages===1)&&metadata.width&&metadata.height,'Invalid raster image.');
  return await watermarkPortfolio(await input.rotate().resize({width:1200,height:1200,fit:'inside',withoutEnlargement:true}).png().toBuffer());
 }catch{throw Error('Portfolio image decoding or watermarking failed. Re-upload manually.');}
}
const originalRefs=photo=>({$or:[
 {'profilePhoto.fileId':photo.fileId},{'profilePhoto.url':photo.url},
 {'portfolioPhotos.fileId':photo.fileId},{'portfolioPhotos.url':photo.url},
 {'identityProof.fileId':photo.fileId},{'identityProof.url':photo.url}
]});

async function migratePortfolios({db,client,key,apply=false,fetchImpl=globalThis.fetch,report=()=>{}}){
 const photos=db.collection('partners'),ledger=db.collection('portfolioWatermarkMigrations');
 const counts={ready:0,migrated:0,alreadyMarked:0,failed:0,orphaned:0};
 const provider=imageKit({key,fetchImpl});
 // Read one partner at a time. Do not scan users, bookings or ID proof contents.
 for await(const partner of photos.find({'portfolioPhotos.0':{$exists:true}},{projection:{_id:1,id:1,portfolioPhotos:1}})){
  let current=partner.portfolioPhotos;
  for(let index=0;index<current.length;index++){
   const old=current[index];
   if(old?.watermarked===true){counts.alreadyMarked++;continue;}
   let replacement;
   try{
    const source=await provider.details(old);
    const marked=await normalizeAndWatermark(await provider.download(source));
    counts.ready++;
    if(!apply){report({status:'ready',partner:String(partner.id),fileId:old.fileId});continue;}
    replacement=await provider.upload(marked,source.account);
    const next=current.slice();next[index]=replacement;
    const session=client.startSession();
    try{
     await session.withTransaction(async()=>{
      const changed=await photos.updateOne({_id:partner._id,portfolioPhotos:current},{$set:{portfolioPhotos:next,updatedAt:new Date()}},{session});
      check(changed.matchedCount===1,'Portfolio changed during migration. Rerun once editing has stopped.');
      // Preserve a private record of old URLs/IDs for explicit review and cleanup.
      await ledger.insertOne({_id:replacement.fileId,partnerId:partner.id,source:{fileId:old.fileId,url:old.url},
       replacement:{fileId:replacement.fileId,url:replacement.url},migratedAt:new Date()},{session});
     },{readConcern:{level:'snapshot'},writeConcern:{w:'majority'},readPreference:'primary'});
    }finally{await session.endSession();}
    current=next;counts.migrated++;
    report({status:'migrated',partner:String(partner.id),oldFileId:old.fileId,newFileId:replacement.fileId});
   }catch(error){
    counts.failed++;
    const uploadedFileId=replacement?.fileId||error.uploadedFileId;
    // If commit/upload outcome is uncertain, retain the new asset instead of
    // risking deletion of a referenced file. Its ID is reported for review.
    let removed=false;
    if(replacement&&error.message==='Portfolio changed during migration. Rerun once editing has stopped.'){
     // No write was committed by this CAS. Re-check reference/ledger state
     // before cleaning up the newly uploaded copy. Leave any uncertainty for review.
     try{
      if(!await ledger.findOne({_id:replacement.fileId})&&!await photos.findOne(originalRefs(replacement),{projection:{_id:1}}))
       removed=await provider.removeNewCopy(replacement);
     }catch{}
    }
    if(uploadedFileId&&!removed){counts.orphaned++;report({status:'review-upload',fileId:uploadedFileId,partner:String(partner.id)});}
    report({status:'failed',partner:String(partner.id),photo:index+1,
     message:error instanceof Error&&[...Object.values(URL_ERRORS),'Missing or invalid ImageKit file ID. Re-upload manually.','ImageKit ownership or portfolio folder could not be verified.','ImageKit file ID does not match the stored portfolio URL.','Image exceeds the permitted download size.','ImageKit metadata request failed. Verify Media Library permissions and retry.','ImageKit returned an unavailable asset.','ImageKit request failed or redirected. Retry after checking connectivity.','Portfolio image decoding or watermarking failed. Re-upload manually.','Unsupported portfolio image format. Re-upload a JPG, PNG or WebP.','Portfolio changed during migration. Rerun once editing has stopped.','ImageKit did not return the uploaded watermarked bytes.','Unexpected ImageKit upload destination.'].includes(error.message)?error.message:'Migration could not finish. Check the local database and ImageKit configuration, then retry.'});
    // Continue independently on the next partner if the CAS lost the race.
    if(replacement)break;
   }
  }
 }
 return counts;
}
async function reviewOriginals({db,report=()=>{}}){
 const partners=db.collection('partners'),ledger=db.collection('portfolioWatermarkMigrations');
 let total=0,stillReferenced=0;
 for await(const entry of ledger.find({},{projection:{_id:0,source:1,replacement:1}})){
  total++;
  const source=entry.source;
  if(!source?.fileId||!source?.url)continue;
  const referenced=!!(await partners.findOne(originalRefs(source),{projection:{_id:1}}));
  if(referenced)stillReferenced++;
  report({status:referenced?'still-referenced-do-not-delete':'not-referenced-by-partner-records-review-manually',
   originalFileId:source.fileId,originalURL:source.url,replacementFileId:entry.replacement.fileId,replacementURL:entry.replacement.url});
 }
 return {total,stillReferenced};
}
module.exports={migratePortfolios,reviewOriginals,normalizeAndWatermark,sourceURL,readBounded};
