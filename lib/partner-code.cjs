'use strict';

// A separate monotonic counter; this number is display-only, not a routing ID.
function formatPartnerCode(a){
 return Number.isSafeInteger(a.partnerNumber)&&a.partnerNumber>0?'FYAP-'+String(a.partnerNumber).padStart(4,'0'):undefined;
}
const legacyPartnerCode=a=>a._id?'FYA-P-'+String(a._id).toUpperCase():undefined;
async function nextPartnerNumber(db,session){
 const row=await db.collection('sequences').findOneAndUpdate({_id:'partners'},{$inc:{value:1}},{session,returnDocument:'after'});
 if(!row||!Number.isSafeInteger(row.value)||row.value<=0)throw Error('Partner number sequence unavailable.');
 return row.value;
}

async function initializePartnerCodes(db,tx){
 const partners=db.collection('partners'), sequences=db.collection('sequences');
 // Keep the invariant even if two server processes start at the same time.
 await partners.createIndex({partnerNumber:1},{unique:true,sparse:true});
 const highest=await partners.find({partnerNumber:{$exists:true}},{projection:{partnerNumber:1}}).sort({partnerNumber:-1}).limit(1).next();
 const floor=highest?.partnerNumber??0;
 if(!Number.isSafeInteger(floor)||floor<0)throw Error('Partner number sequence invalid.');
 try{await sequences.updateOne({_id:'partners'},{$max:{value:floor}},{upsert:true});}
 catch(error){if(error.code!==11000)throw error;await sequences.updateOne({_id:'partners'},{$max:{value:floor}});}
 // Every allocation and assignment share a transaction. Concurrent starts or
 // a retry may already have assigned this row; never replace an existing ID.
 for await(const {_id} of partners.find({partnerNumber:{$exists:false}},{projection:{_id:1}}).sort({_id:1})){
  await tx(async session=>{
   if(!await partners.findOne({_id,partnerNumber:{$exists:false}},{session,projection:{_id:1}}))return;
   const partnerNumber=await nextPartnerNumber(db,session);
   await partners.updateOne({_id,partnerNumber:{$exists:false}},{$set:{partnerNumber}},{session});
  });
 }
}

module.exports={formatPartnerCode,legacyPartnerCode,nextPartnerNumber,initializePartnerCodes};
