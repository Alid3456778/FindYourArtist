'use strict';
const path=require('node:path');
const sharp=require('sharp');
const markPath=path.join(__dirname,'../public/assets/images/portfolio-watermark.webp');

/* Apply the supplied logo to a normalized, already rotated portfolio photo only. */
async function watermarkPortfolio(input){
 const {width,height}=await sharp(input).metadata();
 // Leave clear space at the bottom-left, and bound it by both photo dimensions.
 const badgeWidth=Math.max(1,Math.floor(Math.min(width*.36,height*1.05)));
 const badgeHeight=Math.max(1,Math.floor(badgeWidth*.40));
 const minSide=Math.min(width,height);
 const padding=Math.min(Math.max(0,Math.floor(badgeWidth*.045)),Math.floor((badgeHeight-1)/2));
 const margin=Math.max(0,Math.floor(minSide*.035));
 const plate=Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${badgeWidth}" height="${badgeHeight}"><rect width="100%" height="100%" rx="${Math.floor(badgeHeight*.14)}" fill="#fff8fb" fill-opacity=".86"/></svg>`);
 const logo=await sharp(markPath).resize({width:Math.max(1,badgeWidth-padding*2),height:Math.max(1,badgeHeight-padding*2),fit:'contain',background:{r:0,g:0,b:0,alpha:0}}).png().toBuffer({resolveWithObject:true});
 const badge=await sharp(plate).composite([{input:logo.data,left:padding,top:padding}]).png().toBuffer();
 return sharp(input).composite([{input:badge,left:margin,top:height-margin-badgeHeight}]).webp({quality:82}).toBuffer();
}
module.exports={watermarkPortfolio};
