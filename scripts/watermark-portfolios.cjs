'use strict';
const mongoose=require('mongoose');
const {migratePortfolios,reviewOriginals}=require('../lib/portfolio-migration.cjs');

async function main(){
 const argv=process.argv.slice(2),mode=argv[0]||'--dry-run';
 if(argv.length>1||!['--dry-run','--apply','--review-originals'].includes(mode))throw Error('Expected --dry-run, --apply or --review-originals.');
 if(!process.env.MONGODB_URI)throw Error('Set MONGODB_URI first.');
 if(mode!=='--review-originals'&&!process.env.IMAGEKIT_PRIVATE_KEY)throw Error('Set IMAGEKIT_PRIVATE_KEY first.');
 await mongoose.connect(process.env.MONGODB_URI,{dbName:process.env.MONGODB_DB||'find_your_artist',serverSelectionTimeoutMS:6500,maxPoolSize:4,autoIndex:false});
 const db=mongoose.connection.db,client=mongoose.connection.getClient(),report=result=>console.log(JSON.stringify(result));
 console.log('Portfolio watermark '+mode+'; database '+db.databaseName+'. No original ImageKit files will be deleted.');
 const result=mode==='--review-originals'?await reviewOriginals({db,report}):await migratePortfolios({db,client,key:process.env.IMAGEKIT_PRIVATE_KEY,apply:mode==='--apply',report});
 console.log('Summary:',JSON.stringify(result));
 if(result.failed)process.exitCode=2;
}
main().catch(()=>{console.error('Portfolio migration could not start. Check .env, database permissions and the command arguments.');process.exitCode=1;}).finally(()=>mongoose.disconnect().catch(()=>{}));
