'use strict';
// Screen untrusted bytes before invoking native image decoders. Accept only
// the three raster formats offered by the application's upload forms.
function rasterFormat(bytes){
 if(!Buffer.isBuffer(bytes))return null;
 if(bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'png';
 if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'jpeg';
 if(bytes.length>=12&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')return 'webp';
 return null;
}
module.exports={rasterFormat};
