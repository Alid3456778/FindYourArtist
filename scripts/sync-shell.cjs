'use strict';
// Build-time only: edit public/assets/shared/shell.html then run this script.
// It copies static navigation, footer and contact channels into the existing pages.
// No additional browser fetch or template-library dependency.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../public');
const check=process.argv.includes('--check');
const source=fs.readFileSync(path.join(root,'assets/shared/shell.html'),'utf8');
function fragment(id){
 const match=source.match(new RegExp('<template id="'+id+'">([\\s\\S]*?)</template>'));
 if(!match)throw Error('Missing shared HTML: '+id);
 return match[1].trim();
}
const start='<!-- shared-shell:',end='<!-- /shared-shell:';
function marked(id,html){return start+id+' -->\n'+html+'\n'+end+id+' -->';}
function replaceBlock(s,id,pattern,html){
 const re=new RegExp(start+id+' -->[\\s\\S]*?'+end+id+' -->');
 if(re.test(s))return s.replace(re,()=>marked(id,html));
 if(!pattern.test(s))throw Error('Cannot find '+id+' insertion point');
 return s.replace(pattern,()=>marked(id,html));
}
for(const file of fs.readdirSync(root).filter(n=>n.endsWith('.html'))){
 const page=file.slice(0,-5),role=page.startsWith('admin-')?'admin':page.startsWith('partner-')?'partner':'public';
 const active=({'admin-partner-form':'admin-partners','admin-slots':'admin-partners','partner-order':'partner-orders',artist:'artists',book:'artists',booking:'bookings'})[page]||page;
 const current=html=>html.replace(new RegExp('href="'+active+'\\.html"'), 'href="'+active+'.html" aria-current="page"');
 const filename=path.join(root,file);const original=fs.readFileSync(filename,'utf8');let html=original;
 html=replaceBlock(html,'header',/<header id="header"><\/header>/,current(fragment('header-'+role)));
 if(role!=='public'){
  html=html.replace(/<div id="layout">/,'<div id="layout" class="console">');
  if(html.includes(start+'sidebar'))html=replaceBlock(html,'sidebar',/never-match/,current(fragment('sidebar-'+role)));
  else html=html.replace(/<div id="layout" class="console">/,'<div id="layout" class="console">\n'+marked('sidebar',current(fragment('sidebar-'+role))));
 }
 const footer='<footer id="footer" class="footer">\n'+fragment('footer-content')+'\n'+current(fragment('mobile-'+role))+'\n</footer>';
 html=replaceBlock(html,'footer',/<footer id="footer"><\/footer>/,footer);
 if(page==='contact')html=replaceBlock(html,'contact',/<div id="contact-channels"><\/div>/,'<div id="contact-channels">\n'+fragment('contact-channels')+'\n</div>');
 if(check){if(html!==original)throw Error(file+' shared HTML is out of sync. Run node scripts/sync-shell.cjs');}
 else if(html!==original)fs.writeFileSync(filename,html);
}
console.log(check?'PASS: all 28 pages match the shared HTML source.':'Shared HTML synced to all 28 pages.');
