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
const clockValue=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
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
const img=(name,alt='',cls='',eager=false)=>`<img class="${cls}" decoding="async" src="assets/images/${['hero','makeup','mehndi','nails','hair','team'].includes(name)?name:'makeup'}.webp" alt="${esc(alt)}" ${eager?'fetchpriority="high"':'loading="lazy"'}>`;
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
const intro=(title,detail='',kicker='')=>`<div class="intro">${kicker?`<p class="eyebrow">${kicker}</p>`:''}<h1>${title}</h1>${detail?`<p class="muted">${detail}</p>`:''}</div>`;
const table=(heads,rows)=>`<div class="scroll"><table><thead><tr>${heads.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(r=>`<tr>${r.map(c=>`<td>${c??''}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${heads.length}">No records to show.</td></tr>`}</tbody></table></div>`;
const field=(label,name,type='text',v='',attrs='')=>`<label>${label}<input name="${name}" type="${type}" value="${esc(v)}" ${attrs}></label>`;
const select=(label,name,options,v)=>`<label>${label}<select name="${name}">${options.map(o=>Array.isArray(o)?`<option value="${esc(o[0])}" ${o[0]===v?'selected':''}>${esc(o[1])}</option>`:`<option ${o===v?'selected':''}>${esc(o)}</option>`).join('')}</select></label>`;
const artistLink=(a,p='artist')=>p+'.html?id='+encodeURIComponent(a.id);
const sections={admin:[['admin-dashboard','Dashboard'],['admin-partners','Partners'],['admin-categories','Categories'],['admin-orders','Orders'],['admin-users','Customers'],['admin-reviews','Reviews']],partner:[['partner-orders','Orders'],['partner-schedule','Schedule'],['partner-profile','Profile']]};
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
const navLink=([key,lab],withIcon=false)=>`<a href="${key}.html" ${active===key?'aria-current="page"':''}>${withIcon?icon({index:'home',artists:'artists',bookings:'calendar',account:'profile'}[key]):''}<span>${lab}</span></a>`;
const logo=`<a class="brand" href="index.html"><img src="assets/logo.webp" alt="" width="41" height="41"><span class="wordmark">Find Your <i>Artist</i><small>Your artist. Your style. Your choice.</small></span></a>`;
const profileRoute=(account=me)=>({admin:'admin-profile',partner:'partner-profile',customer:'account'})[account?.role]||'account';
const isInternal=role!=='public';
document.body.classList.toggle('internal',isInternal);
function renderShell(){
$('#header').className='top';
$('#header').innerHTML=`<div class="wrap">${logo}${isInternal?`<span class="tag">${role==='admin'?'Admin':'Partner'}</span>`:`<nav class="nav" aria-label="Main">${[['index','Home'],['artists','Artists'],['about','About'],['contact','Contact'],['bookings','Bookings']].map(k=>navLink(k)).join('')}</nav>`}${me?`<div class="header-account">${btn(icon('profile')+' Profile',profileRoute()+'.html','header-profile')}${action('Sign out','logout')}</div>`:btn('Sign in','login.html','header-signin')}</div>`;
if(isInternal&&!$('#layout .side')){$('#layout').className='console';const sidebar=document.createElement('nav');sidebar.className='side';sidebar.setAttribute('aria-label',role+' pages');sidebar.innerHTML=`<div class="eyebrow">${role} workspace</div>${sections[role].map(k=>navLink(k)).join('')}`;$('#layout').prepend(sidebar);main.className='workspace'}else if(!isInternal){
 const narrow=['login','register','booking','account','404'].includes(page);main.className=(narrow?'narrow':'wrap')+' '+(page==='index'?'':'pad');
}
 renderFooter();
 startNotifications();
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
const isOff=(id,day)=>leaveSetFor(id).has(day);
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

function showPhoto(trigger){
 const source=trigger.querySelector('img');
 if(!source||document.querySelector('.photo-preview[open]'))return;
 const dialog=document.createElement('dialog');
 dialog.className='photo-preview';
 dialog.setAttribute('aria-label',source.alt);
 const close=document.createElement('button');
 close.type='button';close.className='photo-close';close.setAttribute('aria-label','Close photo');close.autofocus=true;
 close.innerHTML=icon('close');
 const picture=new Image();
 picture.alt=source.alt;
 const fallback=document.createElement('p');
 fallback.className='photo-unavailable';fallback.hidden=true;fallback.textContent='This photo couldn’t load.';
 picture.addEventListener('error',()=>{picture.hidden=true;fallback.hidden=false;},{once:true});
 if(trigger.classList.contains('portfolio-watermark-fallback')){
  const frame=document.createElement('div');frame.className='portfolio-modal-frame portfolio-watermark-fallback';
  frame.append(picture);dialog.append(close,frame,fallback);
  picture.addEventListener('error',()=>{frame.hidden=true;},{once:true});
 }else dialog.append(close,picture,fallback);
 close.addEventListener('click',()=>dialog.close());
 // Clicking the backdrop or the surrounding empty space closes, not clicking the photo.
 let outside=false;
 dialog.addEventListener('pointerdown',e=>{outside=e.target===dialog;});
 dialog.addEventListener('click',e=>{if(outside&&e.target===dialog)dialog.close();outside=false;});
 dialog.addEventListener('close',()=>{dialog.remove();if(trigger.isConnected)trigger.focus({preventScroll:true});},{once:true});
 document.body.append(dialog);
 dialog.showModal();
 picture.src=source.currentSrc||source.src;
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
