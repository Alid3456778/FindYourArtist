'use strict';
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {MongoMemoryReplSet}=require('mongodb-memory-server');
const mongoose=require('mongoose');
const {formatPartnerCode,legacyPartnerCode,nextPartnerNumber,initializePartnerCodes}=require('../lib/partner-code.cjs');

(async()=>{
 let replica,connection;
 try{
  const uri=process.env.TEST_MONGODB_URI||(replica=await MongoMemoryReplSet.create({replSet:{count:1,args:['--nounixsocket','--setParameter','diagnosticDataCollectionEnabled=false']}})).getUri();
  connection=await mongoose.createConnection(uri,{dbName:'fya_code_'+randomUUID().replace(/-/g,'')}).asPromise();
  const db=connection.db,partners=db.collection('partners');
  await db.createCollection('partners');await db.createCollection('sequences');
  const tx=async fn=>{const session=connection.getClient().startSession();try{return await session.withTransaction(()=>fn(session));}finally{await session.endSession();}};
  const first={id:'old-1'},second={id:'old-2'},already={id:'already',partnerNumber:42};
  await partners.insertMany([first,second,already]);
  // Deliberately stale counter; ensure existing code raises its floor.
  await db.collection('sequences').insertOne({_id:'partners',value:2});
  await Promise.all([initializePartnerCodes(db,tx),initializePartnerCodes(db,tx)]);
  const rows=await partners.find({}).sort({partnerNumber:1}).toArray();
  assert.deepEqual(rows.map(x=>x.partnerNumber),[42,43,44]);
  assert.equal(rows[0].id,'already');
  assert.equal(formatPartnerCode(rows[1]),'FYAP-0043');
  assert.match(legacyPartnerCode(rows[1]),/^FYA-P-[0-9A-F]{24}$/);
  assert.equal(formatPartnerCode({partnerNumber:10000}),'FYAP-10000');
  const newPartner=id=>tx(async session=>{const partnerNumber=await nextPartnerNumber(db,session);await partners.insertOne({id,partnerNumber},{session});return partnerNumber;});
  const created=await Promise.all(Array.from({length:8},(_,i)=>newPartner('new-'+i)));
  assert.deepEqual([...created].sort((a,b)=>a-b),[45,46,47,48,49,50,51,52]);
  await assert.rejects(tx(async session=>{await nextPartnerNumber(db,session);throw Error('fixture rollback');}),/fixture rollback/);
  assert.equal(await newPartner('after-rollback'),53);
  const snapshot=await partners.find({}).sort({id:1}).toArray();
  await initializePartnerCodes(db,tx);
  assert.deepEqual(await partners.find({}).sort({id:1}).toArray(),snapshot,'restart does not change any existing identifier');
  await assert.rejects(partners.insertOne({id:'duplicate',partnerNumber:42}),e=>e.code===11000);
  console.log('PASS: short partner IDs: legacy backfill, concurrent initialization and creation, rollback, restart and unique index.');
 }finally{if(connection){await connection.dropDatabase();await connection.close();}if(replica)await replica.stop();}
})().catch(error=>{console.error(error);process.exitCode=1;});
