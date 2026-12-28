'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const sharp=require('sharp');
const {rasterFormat}=require('../lib/raster-format.cjs');
test('only actual JPEG, PNG and WebP signatures pass native decoder preflight',async()=>{
 assert.equal(sharp.versions.sharp,'0.35.6');
 for(const format of ['jpeg','png','webp','gif','tiff']){
  const bytes=await sharp({create:{width:16,height:16,channels:3,background:'#edc1d2'}}).toFormat(format).toBuffer();
  assert.equal(rasterFormat(bytes),['jpeg','png','webp'].includes(format)?format:null);
 }
 assert.equal(rasterFormat(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')),null);
 assert.equal(rasterFormat(Buffer.from('%PDF-1.7')),null);
});
