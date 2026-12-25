'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),sharp=require('sharp'),{createHmac}=require('node:crypto');
const proof=require('../lib/partner-id-proof.cjs');
const env={IMAGEKIT_PRIVATE_KEY:'private_test_only',PARTNER_ID_DOCUMENT_KEY:'9a'.repeat(32)};
const doc=(type,mime,bytes)=>({type,data:'data:'+mime+';base64,'+bytes.toString('base64')});
test('private ID documents never leave the server in plaintext and are authenticated on retrieval',async()=>{
 const png=await sharp({create:{width:20,height:10,channels:3,background:'#ffdddd'}}).png().toBuffer();
 const input=doc('Driving licence','image/png',png);
 const realFetch=globalThis.fetch;let stored,broken=false,uploadCount=0;
 globalThis.fetch=async(url,options)=>{
  const u=new URL(url);
  if(u.hostname==='upload.imagekit.io'){
   uploadCount++;
   assert.equal(options.body.get('isPrivateFile'),'true');
   const name=options.body.get('fileName');
   const ciphertext=await options.body.get('file').text();
   assert.notEqual(ciphertext,png.toString('base64'));
   assert.equal(Buffer.from(ciphertext,'base64').length,png.length+28);
   stored={ciphertext,url:'https://ik.imagekit.io/test/find-your-artist-private-id-proofs/'+name};
   return Response.json({fileId:'fixture123',url:stored.url,isPrivateFile:true});
  }
  if(u.hostname==='ik.imagekit.io'){
   const rel=u.pathname.replace('/test/',''),expiry=u.searchParams.get('ik-t');
   assert.equal(u.searchParams.get('ik-s'),createHmac('sha1',env.IMAGEKIT_PRIVATE_KEY).update(rel+expiry).digest('hex'));
   assert.equal(options.redirect,'error');
   const encrypted=Buffer.from(stored.ciphertext,'base64');if(broken)encrypted[15]^=1;
   return new Response(encrypted.toString('base64'));
  }
  if(u.hostname==='api.imagekit.io'){assert.equal(options.method,'DELETE');return new Response(null,{status:204});}
  throw Error('Unexpected outbound request');
 };
 try{
  await assert.rejects(proof.upload(input,'partner-a',{}),e=>e.status===503);
  await assert.rejects(proof.upload(doc('Driving licence','image/png',Buffer.from('foo')),'partner-a',env),e=>e.status===422);
  await assert.rejects(proof.upload(doc('Driving licence','application/pdf',png),'partner-a',env),e=>e.status===422);
  await assert.rejects(proof.upload(doc('Driving licence','image/svg+xml',Buffer.from('<svg/>')),'partner-a',env),e=>e.status===422);
  assert.equal(uploadCount,0);
  const saved=await proof.upload(input,'partner-a',env);
  assert.deepEqual(await proof.retrieve(saved,'partner-a',env),png);
  assert.deepEqual(Object.keys(proof.summary(saved)).sort(),['mime','size','type','uploadedAt']);
  await assert.rejects(proof.retrieve(saved,'partner-b',env),e=>e.status===502);
  await assert.rejects(proof.retrieve(saved,'partner-a',{...env,PARTNER_ID_DOCUMENT_KEY:'e0'.repeat(32)}),e=>e.status===502);
  await assert.rejects(proof.retrieve({...saved,url:'https://evil.example/file'},'partner-a',env),e=>e.status===502);
  broken=true;await assert.rejects(proof.retrieve(saved,'partner-a',env),e=>e.status===502);
  assert.equal(await proof.remove(saved.fileId,env),true);
 }finally{globalThis.fetch=realFetch;}
});
