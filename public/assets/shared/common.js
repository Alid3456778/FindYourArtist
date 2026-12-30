'use strict';
/* Shared request transport (CSRF), state binding, header, UI utilities and photo preview. No page-specific API calls. */
const page=document.body.dataset.page, main=document.querySelector('#main'), q=new URLSearchParams(location.search);
const $=(s,e=document)=>e.querySelector(s), $$=(s,e=document)=>[...e.querySelectorAll(s)];
const esc=(s='')=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const money=n=>'₹'+Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2});
let mapProvider={}, csrf='',me=null,orders=[],artists=[],categories=[],users=[],reviews=[],weeklySlots={},leaveDates={},log=[],profile={};
const bookingId=value=>{const m=/^(?:FMA|FYA)-(\d+)$/i.exec(value||'');return m?'FYA-'+m[1].padStart(8,'0'):value;};
async function api(url,method='GET',body){
 const headers={Accept:'application/json'};
 if(method!=='GET'){headers['Content-Type']='application/json';headers['X-CSRF-Token']=csrf;}
 const res=await fetch('/api'+url,{method,headers,...(method==='GET'?{signal:AbortSignal.timeout(15000)}:{body:JSON.stringify(body||{})})});
 const out=await res.json().catch(()=>({}));
 if(!res.ok)throw Object.assign(Error(out.error||'Request failed. Please try again.'),{status:res.status,code:out.code,reference:out.reference});
 return out;
}
function applyState(data){
 ({mapProvider={},csrf='',me=null,orders=[],artists=[],categories=[],users=[],reviews=[],weeklySlots={},leaveDates={},log=[]}=data);
 profile=me||{}; orders=orders.map(o=>({...o,id:bookingId(o.id)}));
}
const supportBlock=()=>{const t=$('#booking-support');if(!t)return '';const nodes=t.content.cloneNode(true);$$('.support-line',nodes).filter(x=>!x.querySelector('a[href^="tel:"]')).forEach(x=>x.remove());return $('.support-line',nodes)?nodes.firstElementChild.outerHTML:'';};
const bookingStatuses=['Confirmed','Completed','Cancelled'];
const paidStatuses=['Confirmed','Completed'];
const advancePaid=o=>o.advancePaid??0;
const balanceRemaining=o=>o.balanceRemaining??(o.status==='Cancelled'||o.balance?0:Math.max(0,o.total-advancePaid(o)));
const partnerIncome=id=>orders.filter(o=>o.artist===id&&o.status==='Completed').reduce((n,o)=>n+Math.max(0,advancePaid(o)+(o.balance?Math.max(0,o.total-advancePaid(o)):0)-Number(o.refundAmount||0)),0);
const orderMonth=o=>o.dateKey?.slice(0,7)||'';
const personFor=o=>o.customer||{name:o.name};
const dateISO=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const puneDate=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const safeURL=v=>typeof v==='string'&&/^https:\/\/[^\s]+$/i.test(v);
const listedCategories=()=>categories.filter(c=>c.visible).map(c=>c.name);
const DEFAULT_DAYS=['Mon','Tue','Wed','Thu','Fri','Sat'];
const PERIODS=['Morning','Afternoon','Evening'];
const minOf=v=>{const m=/^(\d{2}):(\d{2})$/.exec(v||'');if(!m)return NaN;const h=Number(m[1]),n=Number(m[2]);return h<24&&n<60?h*60+n:NaN};
const displayTime=n=>String(Math.floor(n/60)%12||12).padStart(2,'0')+':'+String(n%60).padStart(2,'0')+(n<720?' AM':' PM');
const workdays=a=>a.days??DEFAULT_DAYS;
const hoursFor=a=>weeklySlots[a.id]||a.slots||[];
const slotTime=w=>displayTime(minOf(w.start))+'–'+displayTime(minOf(w.end));
const slotText=w=>(w.period?esc(w.period)+' · ':'')+slotTime(w);
const availabilityStatus=a=>a.banned?'Banned':!workdays(a).length?'Unavailable':!(a.slotCount||hoursFor(a).length)?'No hours set':'Active';
const canBook=a=>availabilityStatus(a)==='Active';
const artistBy=id=>artists.find(a=>a.id===id)||{id,name:'Artist',services:[],days:[],banned:true};
const currentArtist=()=>artistBy(q.get('id'));
const status=s=>`<span class="tag ${['Confirmed','Completed','Active','Visible','Available','Approved'].includes(s)?'good':['Unavailable','No hours set'].includes(s)?'wait':''}">${esc(s)}</span>`;
const btn=(text,url,kind='primary')=>`<a class="btn ${kind}" href="${esc(url)}">${text}</a>`;
const action=(text,data,kind='')=>`<button type="button" class="btn ${kind}" data-action="${esc(data)}">${text}</button>`;
const localPhoto=(uri,alt,cls='',eager=false)=>`<img class="${cls}" src="${esc(uri)}" alt="${esc(alt)}" decoding="async" ${eager?'fetchpriority="high"':'loading="lazy"'}>`;
const initials=a=>(a.name||'Artist').split(/\s+/).filter(Boolean).slice(0,2).map(x=>x[0]).join('');
const photoButton=(photo,alt,cls='')=>`<button type="button" class="photo-trigger ${cls}" data-preview-photo aria-haspopup="dialog" aria-label="Enlarge ${esc(alt)}">${photo}<span class="photo-zoom">${icon('expand')}</span></button>`;
const artistPortrait=(a,cls,eager=false,zoom=false)=>{
 const alt=a.name+' — artist photo';
 const photo=profileImage(a,alt,'',eager);
 const content=zoom&&safeURL(a.profilePhoto)?photoButton(photo,alt):photo;
 return `<div class="artist-portrait ${cls}" data-portrait-initials="${esc(initials(a))}">${content}</div>`;
};
const profileImage=(a,alt,cls='',eager=false)=>safeURL(a.profilePhoto)?localPhoto(a.profilePhoto,alt,cls,eager):`<div class="artist-placeholder ${esc(cls)}" aria-label="${esc(alt)} not provided"><span aria-hidden="true">${esc((a.name||'Artist').split(/\s+/).slice(0,2).map(x=>x[0]).join(''))}</span></div>`;
const portfolioPhotoClass=(a,url)=>Array.isArray(a.portfolioWatermarked)&&a.portfolioWatermarked.includes(url)?'portfolio-watermarked':'portfolio-watermark-fallback';
const portfolioImages=a=>{
 const photos=(a.portfolioPhotos||[]).filter(safeURL);
 return photos.length?photos.map((uri,i)=>`<div class="portfolio-photo-frame ${portfolioPhotoClass(a,uri)}">${localPhoto(uri,'Portfolio photo '+(i+1),'profile-art')}</div>`).join(''):'<p class="muted">No portfolio photos yet.</p>';
};
const table=(heads,rows)=>`<div class="scroll"><table><thead><tr>${heads.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(r=>`<tr>${r.map(c=>`<td>${c??''}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${heads.length}">No records to show.</td></tr>`}</tbody></table></div>`;
const field=(label,name,type='text',v='',attrs='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(v)}" ${attrs}></label>`;
const select=(label,name,options,v)=>`<label>${label}<select name="${name}">${options.map(o=>Array.isArray(o)?`<option value="${esc(o[0])}" ${o[0]===v?'selected':''}>${esc(o[1])}</option>`:`<option ${o===v?'selected':''}>${esc(o)}</option>`).join('')}</select></label>`;
// Catalog price is a label, never used to calculate a quote or booking.
const artistPriceRange=a=>{
 const p=a.displayPrice;
 if(p?.mode==='starting'&&Number.isFinite(p.min)&&p.min>0)return p;
 if(p?.mode==='range'&&Number.isFinite(p.min)&&p.min>0&&Number.isFinite(p.max)&&p.max>=p.min)return p;
 const prices=(a.services||[]).map(s=>Number(s[1])).filter(v=>Number.isFinite(v)&&v>0);
 if(!prices.length)return null;
 const min=Math.min(...prices),max=Math.max(...prices);
 return min===max?{mode:'starting',min}:{mode:'range',min,max};
};
const artistPriceLabel=a=>{
 const p=artistPriceRange(a);
 return !p?'Price on request':p.mode==='range'?money(p.min)+' – '+money(p.max):'From '+money(p.min);
};
const artistPriceDisplay=a=>{
 const p=artistPriceRange(a);
 return !p?{caption:'Price',amount:'Price on request'}:p.mode==='range'?{caption:'Price Range',amount:money(p.min)+' – '+money(p.max)}:{caption:'Starting',amount:money(p.min)};
};
const artistCategoryLabel=category=>{
 const name=String(category||'Artist').trim();
 return /^(makeup|make up)$/i.test(name)?'Makeup Artist':/^(mehndi|mehendi|mehandi|henna)$/i.test(name)?'Mehndi Artist':/^(nail|nails)$/i.test(name)?'Nail Artist':/^hair$/i.test(name)?'Hair Designer':/(artist|designer)$/i.test(name)?name:name+' Artist';
};
const artistExperience=a=>Number.isFinite(Number(a.years))?Number(a.years)+' '+(Number(a.years)===1?'year':'years')+' of experience':'Experience not specified';
const artistLink=(a,p='artist')=>p+'.html?id='+encodeURIComponent(a.id);
const role=page.startsWith('admin-')?'admin':page.startsWith('partner-')?'partner':'public';
const active={'admin-partner-form':'admin-partners','admin-slots':'admin-partners','partner-order':'partner-orders',artist:'artists',book:'artists',booking:'bookings'}[page]||page;
const symbols={
 instagram:'<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".7" fill="currentColor"/>',
 email:'<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
 phone:'<path d="M8 3H4a1 1 0 0 0-1 1c0 9 8 17 17 17a1 1 0 0 0 1-1v-4l-5-2-2 2a12 12 0 0 1-6-6l2-2Z"/>',
 expand:'<path d="M9 3H3v6m12-6h6v6m0 6v6h-6m-6 0H3v-6"/>',
 close:'<path d="m6 6 12 12M18 6 6 18"/>',
 home:'<path d="m3 10 9-7 9 7v10H3zM9 20v-6h6v6"/>',
 artists:'<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2m1-15a3 3 0 0 1 0 6m1 2a5 5 0 0 1 4 5v2"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5"/>',
 profile:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2"/>',
 pin:'<path d="M20 10c0 5-8 11-8 11s-8-6-8-11a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
 shield:'<path d="m12 22-4-2c-3-2-5-5-5-10V5l9-3 9 3v5c0 5-2 8-5 10zm-4-11 3 3 5-5"/>',
 sparkle:'<path d="M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/>',
 heart:'<path d="M20.8 8.6c0 4-8.8 10.5-8.8 10.5S3.2 12.6 3.2 8.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.8 1.9z"/>',
 wallet:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M21 10h-6a2 2 0 0 0 0 4h6m-6-2h.01"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'
};
const icon=name=>`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${symbols[name]||symbols.sparkle}</svg>`;
const profileRoute=(account=me)=>({admin:'admin-profile',partner:'partner-profile',customer:'account'})[account?.role]||'account';
const isInternal=role!=='public';
document.body.classList.toggle('internal',isInternal);
function renderShell(){
 // All fixed navigation lives in the common HTML, copied into each page.
 // Only account-specific visibility, route and notifications need JavaScript.
 for(const el of $$('[data-auth-guest]'))el.hidden=!!me;
 for(const el of $$('[data-auth-member]'))el.hidden=!me;
 for(const link of $$('[data-profile-link]')){
  const route=me?profileRoute():'account';
  link.href=route+'.html';
  if(link.closest('.mobile')){if(active===route)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
 }
 renderFooter();
 startNotifications();
 document.body.dataset.sessionReady="true";
}
const adminStatuses=bookingStatuses;
const adminOrderStatus=s=>s;
const chevron='<svg class="ico disclosure-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const categoryArtwork={makeup:[784,449],mehndi:[786,420],nails:[784,420],hair:[786,449]};
const categoryKey=name=>({makeup:'makeup',mehndi:'mehndi',nail:'nails',nails:'nails',hair:'hair'})[String(name).trim().toLowerCase()];
const loginNext=()=>{const v=q.get('next')||'';return /^(?:book|booking|bookings|account)\.html(?:\?[^#]*)?$/.test(v)?v:'account.html';};
const authLink=pageName=>pageName+'.html'+(q.has('next')?'?next='+encodeURIComponent(loginNext()):'');
const postAuthRoute=()=>me?.role==='customer'?loginNext():profileRoute()+'.html';
const missingPageView=()=>`<div class="card center"><p class="eyebrow">404</p><h1>That page moved</h1><p>Let’s get you back to the artists.</p>${btn('Back to home','index.html')}</div>`;
const currentOrder=()=>q.has('id')?orders.find(o=>o.id===bookingId(q.get('id'))):orders[0];
const orderHeads=['Booking','Customer','Service','When','Total','Status'];
const adminOrderHeads=['Booking','Customer','Service','When','Total','Advance paid','Balance remaining','Status','Action'];
const leaveSetFor=id=>new Set(leaveDates[id]||[]);
function toast(msg,options={}){
 const root=$('#toast');if(!root)return;
 root.hidden=false;root.setAttribute('aria-live','polite');root.setAttribute('aria-atomic','false');
 const card=document.createElement('div');card.className='toast-item'+(options.title?' toast-booking':'');
 const dot=document.createElement('span');dot.className='toast-glyph';dot.setAttribute('aria-hidden','true');dot.innerHTML=icon(options.title?'calendar':'sparkle');
 const copy=document.createElement('div');copy.className='toast-copy';
 if(options.title){const title=document.createElement('strong');title.textContent=options.title;copy.append(title);}
 const text=document.createElement('p');text.textContent=String(msg);copy.append(text);
 if(options.href){const link=document.createElement('a');link.href=options.href;link.textContent=options.linkLabel||'View details';copy.append(link);}
 const close=document.createElement('button');close.type='button';close.className='toast-dismiss';close.setAttribute('aria-label','Dismiss notification');close.innerHTML=icon('close');
 let timer;
 const remove=()=>{clearTimeout(timer);card.remove();if(!root.children.length)root.hidden=true;};
 const startTimer=()=>{clearTimeout(timer);timer=setTimeout(remove,options.title?8500:5000);};
 close.addEventListener('click',remove);card.addEventListener('pointerenter',()=>clearTimeout(timer));card.addEventListener('pointerleave',startTimer);card.addEventListener('focusin',()=>clearTimeout(timer));card.addEventListener('focusout',e=>{if(!card.contains(e.relatedTarget))startTimer();});
 card.append(dot,copy,close);
 while(root.children.length>=4){const oldest=root.firstElementChild;oldest.querySelector('.toast-dismiss')?.click();if(oldest.isConnected)oldest.remove();}
 root.append(card);root.hidden=false;startTimer();
}

// All password fields use explicit HTML controls, including dynamically opened forms.
function setPasswordVisibility(button, visible){
 const input=document.getElementById(button.getAttribute('aria-controls'));
 if(!input||input.name!=='password'||!button.closest('.password-input')?.contains(input))return;
 input.type=visible?'text':'password';
 const label=visible?'Hide password':'Show password';
 button.setAttribute('aria-label',label);button.title=label;
 button.querySelector('[data-eye-open]').toggleAttribute('hidden',visible);
 button.querySelector('[data-eye-closed]').toggleAttribute('hidden',!visible);
}
document.addEventListener('click',e=>{
 const button=e.target.closest('[data-password-toggle]');
 if(button){
  const input=document.getElementById(button.getAttribute('aria-controls'));
  if(input)setPasswordVisibility(button,input.type==='password');
 }
});
// Mask before form submission (including when the form stays open after an error).
document.addEventListener('submit',e=>{
 for(const button of $$('[data-password-toggle]',e.target))setPasswordVisibility(button,false);
},true);
window.addEventListener('pagehide',()=>{
 for(const button of $$('[data-password-toggle]'))setPasswordVisibility(button,false);
});

function showPhoto(trigger, gallery=[trigger], returnFocus=trigger){
 const photos=gallery.filter(button=>button.querySelector('img'));
 let index=photos.indexOf(trigger);
 if(index<0||document.querySelector('.photo-preview[open]'))return;
 const controlsTemplate=$('#artist-photo-controls');
 const navigation=photos.length>1&&controlsTemplate;
 const dialog=document.createElement('dialog');
 dialog.className='photo-preview'+(navigation?' photo-gallery':'');
 const close=document.createElement('button');
 close.type='button';close.className='photo-close';close.setAttribute('aria-label','Close photo');close.autofocus=true;
 close.innerHTML=icon('close');
 const stage=document.createElement('div');stage.className='photo-gallery-stage';
 const frame=document.createElement('div');frame.className='portfolio-modal-frame';
 const fallback=document.createElement('p');
 fallback.className='photo-unavailable';fallback.hidden=true;fallback.textContent='This photo couldn’t load.';
 dialog.append(close);
 if(navigation){stage.append(frame,fallback);dialog.append(stage,controlsTemplate.content.cloneNode(true));}
 else dialog.append(frame,fallback);
 const count=dialog.querySelector('.photo-gallery-count');
 function display(){
  const button=photos[index],source=button.querySelector('img'),picture=new Image();
  picture.alt=source.alt;
  dialog.setAttribute('aria-label',navigation?'Portfolio photo viewer':source.alt);
  frame.classList.toggle('portfolio-watermark-fallback',button.classList.contains('portfolio-watermark-fallback'));
  frame.hidden=false;fallback.hidden=true;
  frame.replaceChildren(picture);
  picture.addEventListener('error',()=>{
   if(!frame.contains(picture))return;
   frame.hidden=true;fallback.hidden=false;
  },{once:true});
  if(count)count.textContent=(index+1)+' / '+photos.length;
  picture.src=source.currentSrc||source.src;
 }
 function move(step){
  index=(index+step+photos.length)%photos.length;display();
 }
 if(navigation){
  dialog.querySelector('.photo-gallery-prev').addEventListener('click',()=>move(-1));
  dialog.querySelector('.photo-gallery-next').addEventListener('click',()=>move(1));
  dialog.addEventListener('keydown',e=>{
   if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();move(e.key==='ArrowLeft'?-1:1);}
  });
 }
 close.addEventListener('click',()=>dialog.close());
 // Backdrop or empty viewing space closes, not photos or the navigation buttons.
 let outside=false;
 const empty=target=>target===dialog||target===stage;
 dialog.addEventListener('pointerdown',e=>{outside=empty(e.target);});
 dialog.addEventListener('click',e=>{if(outside&&empty(e.target))dialog.close();outside=false;});
 dialog.addEventListener('close',()=>{dialog.remove();if(returnFocus.isConnected)returnFocus.focus({preventScroll:true});},{once:true});
 document.body.append(dialog);dialog.showModal();display();
}
main.addEventListener('error',e=>{
 const frame=e.target.closest?.('[data-portrait-initials]');
 if(!frame||e.target.tagName!=='IMG')return;
 const fallback=document.createElement('div');
 fallback.className='artist-placeholder';
 fallback.setAttribute('role','img');
 fallback.setAttribute('aria-label',e.target.alt+' unavailable');
 fallback.textContent=frame.dataset.portraitInitials;
 frame.replaceChildren(fallback);
},true);
const brushLoader=label=>`<div class="brush-loader" role="status"><span class="brush-motion" aria-hidden="true"><svg viewBox="0 0 48 32" focusable="false"><path class="brush-powder" d="M4 26c6-3 12-3 21-1M8 21h4"/><g class="brush-stick"><path d="m19 20 16-16c3-2 6 1 4 4L23 24Z" fill="#ad285b"/><path d="m23 24-5 4c-5 3-8-2-5-6l5-4Z" fill="#dc956f"/><path d="m17 20 5 5 4-4-5-5Z" fill="#edbb79"/></g></svg></span><span>${esc(label)}</span></div>`;
const skeletonCards=(n=4)=>Array.from({length:n},()=>'<div class="card loading-card" aria-hidden="true"><span class="skeleton skeleton-pic"></span><div><span class="skeleton skeleton-line"></span><span class="skeleton skeleton-line short"></span><span class="skeleton skeleton-line"></span></div></div>').join('');
// A page's HTML owns its fragments. Bind values once; never evaluate arbitrary markup or JS.
const pageTemplates=new Map([...document.querySelectorAll('main template[id],main script[type="text/html"][id]')].map(node=>[node.id,node]));
function renderTemplate(id, values={}) {
 const node=pageTemplates.get(id)||document.getElementById(id);
 if(!node)throw new Error('Missing HTML template: '+id);
 const source=node.tagName==='TEMPLATE'?node.innerHTML:node.textContent;
 return source.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (match,key)=>{
  if(!Object.hasOwn(values,key))throw new Error('Missing template value: '+id+' '+key);
  return String(values[key]);
 });
}


// Order snapshots carry quantities and unit prices. Old bookings use quantity one.
function serviceBreakdown(o, templateId){
 const items=Array.isArray(o.items)?o.items:[];
 return items.map(i=>renderTemplate(templateId,{
  service_name:esc(i.name),quantity:i.quantity??1,
  unit_price:money(i.unitPrice??i.price),line_total:money(i.lineTotal??Number(i.price)*(i.quantity??1))
 })).join('');
}

// Page HTML contains the fixed layout. These small bindings update only the
// marked data locations. No page is rebuilt, and no extra network request is made.
// HTML supplied here must come from renderTemplate(), esc(), or trusted UI helpers.
const pageContent=document.getElementById('page-content');
const pageMessage=document.getElementById('page-message');
const pageSlots=new Map();
const pageAttributes=[];
if(pageContent){
 const comments=document.createTreeWalker(pageContent,NodeFilter.SHOW_COMMENT);
 for(let marker=comments.nextNode();marker;marker=comments.nextNode()){
  const key=/^\s*bind:([\w-]+)\s*$/.exec(marker.data)?.[1];
  if(key){if(pageSlots.has(key))throw Error('Duplicate page binding: '+key);pageSlots.set(key,{marker,nodes:[]});}
 }
 for(const el of pageContent.querySelectorAll('*')){
  for(const {name,value} of el.attributes){
   if(name.startsWith('data-bind-'))pageAttributes.push({el,attribute:name.slice(10),key:value});
  }
 }
}
const attributeDecoder=document.createElement('textarea');
const decodeAttribute=value=>{attributeDecoder.innerHTML=String(value??'');return attributeDecoder.value;};
function bindPage(values={}){
 if(!pageContent||!pageMessage)throw Error('Missing editable page layout.');
 const get=key=>{if(!Object.hasOwn(values,key))throw Error('Missing page data: '+key);return String(values[key]??'');};
 for(const [key,slot] of pageSlots){
  const value=get(key);
  for(const node of slot.nodes)node.remove();
  const fragment=document.createElement('template');fragment.innerHTML=value;
  slot.nodes=[...fragment.content.childNodes];
  slot.marker.before(fragment.content);
 }
 for(const {el,attribute,key} of pageAttributes){
  if(attribute==='html'){el.innerHTML=get(key);continue;}
  const value=decodeAttribute(get(key));
  if(attribute==='value'){
   el.defaultValue=value;
   el.value=value;
  }else el.setAttribute(attribute,value);
 }
 pageMessage.replaceChildren();pageMessage.hidden=true;pageContent.hidden=false;
 return true;
}
function showPageMessage(html){
 if(pageContent)pageContent.hidden=true;
 if(!pageMessage)throw Error('Missing page message container.');
 pageMessage.innerHTML=html;pageMessage.hidden=false;
 return false;
}
