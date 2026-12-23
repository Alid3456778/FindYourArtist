'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),sharp=require('sharp');
const {watermarkPortfolio}=require('../lib/portfolio-watermark.cjs');
test('supplied artwork is transparent and the portfolio watermark remains inside the photo',async()=>{
 const logo=await sharp(require('node:path').join(__dirname,'../public/assets/images/portfolio-watermark.webp')).metadata();
 assert.equal(logo.hasAlpha,true);
 for(const [width,height] of [[650,500],[500,650],[1000,10],[10,1000],[1,1]]){
  const src=await sharp({create:{width,height,channels:3,background:'#565f58'}}).png().toBuffer();
  const result=await watermarkPortfolio(src);
  const m=await sharp(result).metadata();
  assert.deepEqual([m.width,m.height,m.format],[width,height,'webp']);
  if(width>=500&&height>=500){
   const {data,info}=await sharp(result).raw().toBuffer({resolveWithObject:true});
   const point=(x,y)=>Array.from(data.subarray((y*width+x)*info.channels,(y*width+x)*info.channels+3));
   const background=point(Math.floor(width/2),Math.floor(height/2)),badge=point(Math.floor(width*.15),Math.floor(height*.94));
   assert.ok(background.every((v,i)=>Math.abs(v-[86,95,88][i])<15),'central portrait remains untouched');
   assert.ok(badge.reduce((s,v)=>s+v,0)>background.reduce((s,v)=>s+v,0)+120,'logo badge remains visible in bottom-left corner');
  }
 }
});
