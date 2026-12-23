'use strict';
/* Reusable map renderer. Page files own selected points, controls and API calls. */
function newPicker(node,point,onPick,notice,centerButton,messages){
 let blocked=false,usable=false,rendered=false,layer=null,disposed=false;
 const off=()=>{
  usable=false;
  notice.textContent=messages.unavailable();
  if(centerButton)centerButton.hidden=true;
 };
 if(!window.L||!node||mapProvider.provider==='off'){if(node)node.hidden=true;off();return null;}
 const center=point?[point.lat,point.lng]:[18.5204,73.8567];
 const map=L.map(node,{scrollWheelZoom:false}).setView(center,13);
 let marker=null;
 const set=p=>{if(marker)marker.setLatLng([p.lat,p.lng]);else marker=L.marker([p.lat,p.lng]).addTo(map);map.setView([p.lat,p.lng],Math.max(map.getZoom(),13));};
 if(point)set(point);
 const osm='© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
 const alt=mapProvider.provider==='maptiler'&&mapProvider.key;
 const attribution=alt?'<a href="https://www.maptiler.com/copyright/">© MapTiler</a> '+osm:osm;
 const tileURL=c=>alt?`https://api.maptiler.com/maps/streets-v4/256/${c.z}/${c.x}/${c.y}.png?key=${encodeURIComponent(mapProvider.key)}`:`https://tile.openstreetmap.org/${c.z}/${c.x}/${c.y}.png`;
 // Fetch only visible tiles, so a provider's 403 image is not rendered or treated as usable map data.
 const Grid=L.GridLayer.extend({
  createTile(c,done){
   const im=document.createElement('img');im.alt='';
   if(blocked){queueMicrotask(()=>done(new Error('Tile access denied'),im));return im;}
   const ctl=new AbortController();im.fyaAbort=ctl;
   const finish=(err)=>{if(im.fyaBlob){URL.revokeObjectURL(im.fyaBlob);im.fyaBlob=null;}if(!ctl.signal.aborted)done(err,im);};
   fetch(tileURL(c),{mode:'cors',credentials:'omit',referrerPolicy:'strict-origin-when-cross-origin',signal:AbortSignal.any([ctl.signal,AbortSignal.timeout(8000)])}).then(async res=>{
    if(res.status===401||res.status===403||res.status===429){
     blocked=true;
     if(!disposed){off();queueMicrotask(()=>{if(!disposed&&layer&&map.hasLayer(layer)){map.removeLayer(layer);node.classList.add('map-offline');}});}
    }
    if(blocked||!res.ok||!/^(image\/)/i.test(res.headers.get('content-type')||''))throw Error('Tile unavailable');
    const blob=await res.blob();if(ctl.signal.aborted||disposed)return;
    im.fyaBlob=URL.createObjectURL(blob);
    im.onload=()=>finish(null);im.onerror=()=>finish(Error('Tile could not be displayed'));im.src=im.fyaBlob;
   }).catch(e=>finish(e));
   return im;
  }
 });
 layer=new Grid({maxZoom:19,attribution})
  .on('loading',()=>{rendered=false;})
  .on('tileload',()=>{if(blocked)return;rendered=true;usable=true;if(centerButton)centerButton.hidden=false;if(notice.textContent.startsWith('Map imagery'))notice.textContent=messages.selected();})
  .on('tileerror',()=>{if(!rendered&&!blocked)off();})
  .on('load',()=>{if(!rendered)off();})
  .on('tileunload',e=>{const t=e.tile;t.fyaAbort?.abort();if(t.fyaBlob)URL.revokeObjectURL(t.fyaBlob);})
  .addTo(map);
 map.on('click',e=>{if(usable)onPick(e.latlng.lat,e.latlng.lng);});
 if(centerButton)centerButton.onclick=()=>{if(usable){const c=map.getCenter();onPick(c.lat,c.lng);}};
 return {set,remove:()=>{disposed=true;map.remove();},isUsable:()=>usable};
}
let vectorScripts=null;
function loadVectorMap(){
 if(window.maplibregl)return Promise.resolve();
 if(!vectorScripts)vectorScripts=new Promise((resolve,reject)=>{
  const css=document.createElement('link');css.rel='stylesheet';css.href='/vendor/maplibre/maplibre-gl.css';document.head.append(css);
  const js=document.createElement('script');js.src='/vendor/maplibre/maplibre-gl-csp.js';
  const fail=()=>{clearTimeout(timer);js.remove();css.remove();vectorScripts=null;reject(Error('Map could not load.'));};
  const timer=setTimeout(fail,10000);
  js.onload=()=>{clearTimeout(timer);if(window.maplibregl)resolve();else fail();};
  js.onerror=fail;document.head.append(js);
 });
 return vectorScripts;
}
function vectorPicker(node,point,onPick,notice,centerButton,messages){
 const maplibre=window.maplibregl;
 maplibre.setWorkerUrl('/vendor/maplibre/maplibre-gl-csp-worker.js');
 let usable=false,disposed=false,marker=null;
 const setOff=()=>{usable=false;notice.textContent=messages.unavailable();if(centerButton)centerButton.hidden=true;};
 const map=new maplibre.Map({
  container:node,style:'https://tiles.openfreemap.org/styles/liberty',center:point?[point.lng,point.lat]:[73.8567,18.5204],zoom:13,maxZoom:19,
  scrollZoom:false,attributionControl:true
 });
 map.addControl(new maplibre.NavigationControl({showCompass:false}),'top-left');
 const set=p=>{
  if(!marker)marker=new maplibre.Marker({color:'#a12d64'}).setLngLat([p.lng,p.lat]).addTo(map);
  else marker.setLngLat([p.lng,p.lat]);
  map.jumpTo({center:[p.lng,p.lat],zoom:Math.max(map.getZoom(),13)});
 };
 if(point)set(point);
 const timer=setTimeout(()=>{if(!disposed&&!usable)setOff();},9000);
 map.on('load',()=>{if(disposed)return;clearTimeout(timer);usable=true;if(centerButton)centerButton.hidden=false;if(notice.textContent.startsWith('Map imagery'))notice.textContent=messages.selected();});
 map.on('error',()=>{if(!disposed&&!usable)setOff();});
 map.on('click',e=>{if(usable)onPick(e.lngLat.lat,e.lngLat.lng);});
 if(centerButton)centerButton.onclick=()=>{if(usable){const c=map.getCenter();onPick(c.lat,c.lng);}};
 return {set,remove:()=>{disposed=true;clearTimeout(timer);map.remove();},isUsable:()=>usable};
}

function createMapBinding(){
 let revision=0,picker=null;
 return {
  set(point){picker?.set(point);},
  bind(node,getPoint,onPick,notice,centerButton,messages){
   const current=++revision;
   picker?.remove();picker=null;
   if(!node)return;
   const bind=make=>{
    if(current!==revision)return;
    picker=make(node,getPoint(),onPick,notice,centerButton,messages);
   };
   if(mapProvider.provider!=='openfreemap'){bind(newPicker);return;}
   loadVectorMap().then(()=>bind((...args)=>{
    try{return vectorPicker(...args);}
    catch{return newPicker(...args);}
   })).catch(()=>bind(newPicker));
  }
 };
}
