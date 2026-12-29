'use strict';
// Check the bundled assets, not remote images owned by artists or providers.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const publicDir=path.join(root,'public');
const assets=path.join(publicDir,'assets');
const walk=dir=>fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(dir,e.name)):[path.join(dir,e.name)]);
const source=walk(publicDir).filter(f=>/\.(?:html|js|css)$/.test(f));
const js=source.filter(p=>p.endsWith('.js')).map(p=>fs.readFileSync(p,'utf8')).join('\n');
const index=fs.readFileSync(path.join(publicDir,'index.html'),'utf8');
const artists=fs.readFileSync(path.join(publicDir,'artists.html'),'utf8');
const common=fs.readFileSync(path.join(assets,'shared/common.js'),'utf8');
const categoryArt=common.match(/const categoryArtwork=\{([^}]+)\}/);
assert.ok(categoryArt,'Missing category artwork registry');
const keys=[...categoryArt[1].matchAll(/([a-z]+):\[/g)].map(m=>m[1]);
assert.ok(keys.length,'Category artwork registry is empty');
assert.match(index,/images\/category-\{\{key_3\}\}\.webp/);
assert.match(index,/images\/category-\{\{key_4\}\}-400\.webp/);
assert.match(artists,/images\/category-icon-\{\{key_1\}\}\.webp/);
const active=new Set(keys.flatMap(key=>[
 `assets/images/category-${key}.webp`,
 `assets/images/category-${key}-400.webp`,
 `assets/images/category-icon-${key}.webp`
]));
// Include exact references from pages, JS and relative CSS URLs.
for(const p of source){
 const text=fs.readFileSync(p,'utf8');
 for(const m of text.matchAll(/(?:assets\/|\.\.\/images\/)[a-zA-Z0-9_./-]+\.webp\b/g)){
  const rel=m[0].startsWith('../images/')?'assets/images/'+m[0].slice('../images/'.length):m[0];
  active.add(rel);
 }
}
const server=fs.readFileSync(path.join(root,'server.js'),'utf8');
const watermark=fs.readFileSync(path.join(root,'lib/portfolio-watermark.cjs'),'utf8');
assert.match(server,/assets','brand-art\.webp'/);
assert.match(watermark,/assets\/images\/portfolio-watermark\.webp/);
active.add('assets/brand-art.webp');
active.add('assets/images/portfolio-watermark.webp');
const actual=walk(assets).filter(p=>/\.(?:webp|png|jpe?g|gif|svg|ico|avif)$/i.test(p)).map(p=>path.relative(publicDir,p).split(path.sep).join('/'));
assert.deepEqual(actual.sort(),[...active].sort(),'Bundled image inventory has stale or missing files');
for(const file of active){
 const b=fs.readFileSync(path.join(publicDir,file));
 assert.equal(b.subarray(0,4).toString(),'RIFF',file+' has incorrect WebP file signature');
 assert.equal(b.subarray(8,12).toString(),'WEBP',file+' has incorrect format');
}
// All named page fragments must still have a caller. Booking support is
// deliberately a separate configurable template, used by the shared helper.
for(const p of source.filter(p=>p.endsWith('.html')&&path.basename(p)!=='shell.html')){
 const text=fs.readFileSync(p,'utf8');
 const templates=[...text.matchAll(/<(?:template|script)\b[^>]*\bid="([^"]+)"/g)].map(m=>m[1]);
 assert.equal(new Set(templates).size,templates.length,p+' has duplicate template IDs');
 for(const id of templates){
  assert.ok(js.includes('"'+id+'"')||js.includes("'"+id+"'")||js.includes("'#"+id+"'"),p+' contains unreferenced template '+id);
 }
}
assert.ok(fs.statSync(path.join(assets,'images/hero.webp')).size<=200*1024,'Homepage hero exceeded the 200 KiB loading budget.');
console.log('PASS: '+actual.length+' current bundled images, valid WebP signatures, and no unreferenced named page templates.');
