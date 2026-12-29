'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),sharp=require('sharp');
const {migratePortfolios,reviewOriginals,sourceURL,readBounded}=require('../lib/portfolio-migration.cjs');
const old={fileId:'old-photo',url:'https://ik.imagekit.io/fixture/find-your-artist/old.webp?updatedAt=1760000000000'};
const baked={fileId:'baked-photo',url:'https://ik.imagekit.io/fixture/find-your-artist/baked.webp',watermarked:true};
const proof={fileId:'private-proof',url:'https://ik.imagekit.io/fixture/find-your-artist-private-id-proofs/secret.txt'};
const snapshot=v=>structuredClone(v);
function fixtureDb({conflict=false}={}){
 const data={_id:'fixture-partner-doc',id:'fixture-partner',portfolioPhotos:[snapshot(old),snapshot(baked)],
  profilePhoto:{fileId:'portrait',url:'https://ik.imagekit.io/fixture/find-your-artist/portrait.webp'},identityProof:proof};
 const rows=[data],ledger=[],session={async withTransaction(fn){return fn();},async endSession(){}};
 const equals=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const partners={
  async *find(){for(const row of rows)yield snapshot(row)},
  async updateOne(query,update,{session:s}){
   assert.equal(s,session);assert.equal(query._id,data._id);
   assert.ok(equals(query.portfolioPhotos,data.portfolioPhotos),'compare entire array');
   if(conflict)return {matchedCount:0};
   data.portfolioPhotos=snapshot(update.$set.portfolioPhotos);return {matchedCount:1};
  },
  async findOne(query){
   return rows.find(row=>query.$or.some(part=>Object.entries(part).every(([field,value])=>{
    const [key,prop]=field.split('.'),items=Array.isArray(row[key])?row[key]:[row[key]];return items.some(item=>item?.[prop]===value);
   })));
  }
 };
 const migrations={
  async insertOne(doc,{session:s}){assert.equal(s,session);ledger.push(snapshot(doc));},
  async findOne(query){return ledger.find(entry=>entry._id===query._id)},
  async *find(){for(const entry of ledger)yield snapshot(entry)}
 };
 return {data,rows,ledger,db:{collection(name){switch(name){case 'partners':return partners;case 'portfolioWatermarkMigrations':return migrations;default:throw Error('unexpected collection')}}},client:{startSession:()=>session}};
}
async function provider({mismatch=false,badReplacement=false}={}){
 const source=await sharp({create:{width:640,height:480,channels:3,background:'#565f58'}}).webp().toBuffer();
 const files=new Map([[old.fileId,{...old,bytes:source,path:'/find-your-artist/old.webp'}]]);
 const log={uploads:0,downloads:0,deleted:[],calls:[]};
 const uWithTimestamp=(url,at)=>{const u=new URL(url);u.searchParams.set('updatedAt',at);return u.href;};
 async function fetchImpl(url,opts){
  const u=new URL(url);log.calls.push(u.origin+u.pathname);assert.equal(opts.redirect,'error');
  if(u.origin==='https://api.imagekit.io'){
   assert.equal(opts.headers.Authorization,'Basic '+Buffer.from('fixture-key:').toString('base64'));
   const id=u.pathname.split('/')[3],file=files.get(id);
   if(opts.method==='DELETE'){
    log.deleted.push(id);assert.notEqual(id,old.fileId,'original must not be automatically deleted');
    files.delete(id);return new Response(null,{status:204});
   }
   assert.equal(u.pathname,'/v1/files/'+id+'/details');
   if(!file)return Response.json({message:'not-found'},{status:404});
   return Response.json({fileId:id,fileType:'image',filePath:file.path,size:file.bytes.length,isPrivateFile:false,isPublished:true,url:mismatch&&id===old.fileId?baked.url:uWithTimestamp(file.url,'1760000123456')});
  }
  if(u.origin==='https://ik.imagekit.io'){
   assert.equal(opts.headers.Authorization,undefined,'no credentials sent to public delivery endpoint');
   assert.equal(u.searchParams.get('tr'),'orig-true');
   assert.equal(u.searchParams.get('updatedAt'),'1760000123456','use current verified metadata timestamp');
   const found=[...files.values()].find(file=>{const original=new URL(file.url);return original.origin===u.origin&&original.pathname===u.pathname;});
   if(!found)return new Response(null,{status:404});log.downloads++;
   return new Response(badReplacement&&found.fileId!==old.fileId?source:found.bytes,{headers:{'content-type':'image/webp'}});
  }
  if(u.href==='https://upload.imagekit.io/api/v1/files/upload'){
   assert.equal(opts.headers.Authorization,'Basic '+Buffer.from('fixture-key:').toString('base64'));
   const name=opts.body.get('fileName');
   assert.equal(opts.body.get('folder'),'/find-your-artist');
   assert.equal(opts.body.get('overwriteFile'),'false');
   assert.equal(opts.body.get('useUniqueFileName'),'false');
   assert.match(name,/^watermarked-[a-f0-9-]+\.webp$/);
   const id='new-'+(++log.uploads),path='/find-your-artist/'+name,url='https://ik.imagekit.io/fixture'+path+'?updatedAt=1760000123000';
   const bytes=Buffer.from(await opts.body.get('file').arrayBuffer());
   files.set(id,{fileId:id,path,url,bytes});return Response.json({fileId:id,url});
  }
  throw Error('untrusted network target '+url);
 }
 return {source,files,log,fetchImpl};
}

test('dry-run makes no writes; apply stores actual embedded bytes, retains originals/portraits/proofs, and reruns skip migrated records',async()=>{
 const f=fixtureDb(),p=await provider(),base={db:f.db,client:f.client,key:'fixture-key',fetchImpl:p.fetchImpl};
 const before=snapshot(f.data);
 const dry=await migratePortfolios(base);
 assert.deepEqual(dry,{ready:1,migrated:0,alreadyMarked:1,failed:0,orphaned:0});assert.deepEqual(f.data,before);
 assert.equal(p.log.uploads,0);assert.equal(f.ledger.length,0);
 const result=await migratePortfolios({...base,apply:true});
 assert.equal(result.migrated,1);assert.equal(result.failed,0);assert.equal(p.log.uploads,1);
 const marked=f.data.portfolioPhotos[0];
 assert.equal(marked.watermarked,true);assert.notEqual(marked.url,old.url);assert.deepEqual(f.data.portfolioPhotos[1],baked);
 assert.deepEqual(f.data.profilePhoto,before.profilePhoto);assert.deepEqual(f.data.identityProof,before.identityProof);
 assert.equal(p.files.has(old.fileId),true);assert.deepEqual(p.log.deleted,[]);
 const {data,info}=await sharp(p.files.get(marked.fileId).bytes).raw().toBuffer({resolveWithObject:true});
 const point=(x,y)=>Array.from(data.subarray((y*info.width+x)*info.channels,(y*info.width+x)*info.channels+3));
 assert.deepEqual([info.width,info.height],[640,480]);
 const center=point(320,240),badge=point(90,450);
 assert.ok(center.every((v,i)=>Math.abs(v-[86,95,88][i])<15),'portrait area unchanged');
 assert.ok(badge.reduce((s,v)=>s+v,0)>center.reduce((s,v)=>s+v,0)+100,'badge embedded in remote original bytes');
 assert.equal(f.ledger.length,1);assert.deepEqual(f.ledger[0].source,old);
 assert.equal((await migratePortfolios({...base,apply:true})).alreadyMarked,2);
 assert.equal(p.log.uploads,1,'idempotent no duplicate upload');
 const report=[];await reviewOriginals({db:f.db,report:r=>report.push(r)});
 assert.equal(report[0].status,'not-referenced-by-partner-records-review-manually');
 // A reused profile photo is still a live reference, and cannot be retired.
 f.rows.push({_id:'another',profilePhoto:old,portfolioPhotos:[]});
 const reused=[];await reviewOriginals({db:f.db,report:r=>reused.push(r)});
 assert.equal(reused[0].status,'still-referenced-do-not-delete');
});

test('accepts ordinary ImageKit cache timestamps but rejects unrelated parameters or destinations',()=>{
 const base='https://ik.imagekit.io/fixture/find-your-artist/old.webp';
 assert.equal(sourceURL(base).path,sourceURL(base+'?updatedAt=1760000000000').path);
 assert.equal(sourceURL(base+'?updatedAt=1760000000000').account,'fixture');
 for(const suffix of ['?updatedAt=bad','?updatedAt=1760000000000&tr=orig-true','?updatedAt=1&updatedAt=2','?redirect=https://example.test','?ik-s=abc','#bad'])assert.throws(()=>sourceURL(base+suffix),/Unsupported/);
});

test('rejects arbitrary URLs, mismatched metadata and oversized responses before any upload',async()=>{
 for(const url of ['http://ik.imagekit.io/fixture/find-your-artist/old.webp','https://127.0.0.1/private.jpg','https://ik.imagekit.io:444/fixture/find-your-artist/old.webp','https://ik.imagekit.io/fixture/find-your-artist-private-id-proofs/secret.txt','https://ik.imagekit.io/fixture/find-your-artist/old.webp?tr=foo']){
  assert.throws(()=>sourceURL(url),/Unsupported/);
 }
 await assert.rejects(readBounded(new Response(Buffer.alloc(33)),32),/size/);
 const f=fixtureDb(),p=await provider({mismatch:true});
 const result=await migratePortfolios({db:f.db,client:f.client,key:'fixture-key',fetchImpl:p.fetchImpl,apply:true});
 assert.equal(result.failed,1);assert.equal(p.log.uploads,0);assert.equal(p.log.downloads,0);assert.deepEqual(f.data.portfolioPhotos[0],old);
});

test('does not repoint old photos when the replacement fails byte verification or CAS loses a concurrent edit',async()=>{
 for(const badReplacement of [true,false]){
  const f=fixtureDb({conflict:!badReplacement}),p=await provider({badReplacement});
  const report=[],result=await migratePortfolios({db:f.db,client:f.client,key:'fixture-key',fetchImpl:p.fetchImpl,apply:true,report:r=>report.push(r)});
  assert.equal(result.failed,1);assert.equal(result.migrated,0);assert.deepEqual(f.data.portfolioPhotos[0],old);
  assert.equal(f.ledger.length,0);assert.equal(p.files.has(old.fileId),true);
  if(badReplacement){assert.equal(result.orphaned,1);assert.equal(report.some(r=>r.status==='review-upload'),true);}
  else assert.deepEqual(p.log.deleted,['new-1'],'known failed CAS removes only the verified, unreferenced new copy');
 }
});
