'use strict';
const {readFileSync,readdirSync,existsSync}=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const publicDir=path.join(__dirname,'../public');
const assets=path.join(publicDir,'assets');
const pages=readdirSync(publicDir).filter(n=>n.endsWith('.html')).map(n=>n.slice(0,-5));
assert.equal(pages.length,28);
for(const name of pages){
 const html=readFileSync(path.join(publicDir,name+'.html'),'utf8');
 const js=readFileSync(path.join(assets,'js',name+'.js'),'utf8');
 assert.ok(existsSync(path.join(assets,'css',name+'.css')),name+' stylesheet missing');
 assert.ok(html.includes('assets/css/'+name+'.css'),name+' stylesheet not loaded');
 assert.deepEqual([...html.matchAll(/src="assets\/js\/([^"]+)"/g)].map(m=>m[1]),[name+'.js']);
 assert.ok(js.includes("page:'"+name+"'"),name+' state scope missing');
 assert.ok(js.includes("applyState(await api('/state?'+params))"),name+' state request missing');
 assert.ok(html.includes('<!-- shared-shell:header -->')&&html.includes('<!-- shared-shell:footer -->'),name+' static navigation/footer missing');
 assert.doesNotMatch(js,/main\.innerHTML\s*=/,name+' must not rebuild the full page');
 assert.match(html,/<main\b[^>]*id="main"[^>]*>/);
 if(!['404','about','policy','index','login','register','contact','become-partner'].includes(name)){
  assert.match(html,/<div id="page-content" class="page-content" hidden>/,name+' editable live layout missing');
  assert.match(js,/bindPage\(/,name+' must populate its own data bindings');
 }
 assert.doesNotMatch(html,/assets\/ui\.(js|css)/);
 assert.ok(html.includes('assets/brand-mark.webp'),name+' favicon is not updated');
}
assert.equal(existsSync(path.join(assets,'logo.webp')),false);
assert.ok(existsSync(path.join(assets,'brand-mark.webp')));
assert.ok(existsSync(path.join(assets,'brand-art.webp')));
assert.equal(existsSync(path.join(assets,'ui.js')),false);
assert.equal(existsSync(path.join(assets,'ui.css')),false);
assert.doesNotMatch(readFileSync(path.join(assets,'shared/common.js'),'utf8'),/api\('\/state/);
assert.doesNotMatch(readFileSync(path.join(assets,'js/login.js'),'utf8'),/api\('\/auth\/register/);
assert.doesNotMatch(readFileSync(path.join(assets,'js/register.js'),'utf8'),/api\('\/auth\/login/);
console.log('PASS: all 28 pages load their own CSS and JS, with their own scoped API state request and no monolithic UI assets.');
