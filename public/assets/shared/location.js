'use strict';
/* Shared location validation and same-tab storage. */
function pointOf(lat,lng){
 if(lat==null||lng==null||String(lat).trim()===''||String(lng).trim()==='')return null;
 lat=Number(lat);lng=Number(lng);
 return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?{lat,lng}:null;
}
// Same-tab service location handoff between Artists and Book.
function readServicePin(){
 try{
  const saved=JSON.parse(sessionStorage.getItem('fya-service-pin')||'null'),pt=pointOf(saved?.lat,saved?.lng);
  return pt?{...pt,pin:/^\d{6}$/.test(saved?.pin)?saved.pin:''}:null;
 }catch{return null;}
}
function saveServicePin(point){
 if(!point)return;
 try{sessionStorage.setItem('fya-service-pin',JSON.stringify(point));}catch{}
}
