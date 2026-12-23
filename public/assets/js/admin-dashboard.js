'use strict';
/* admin-dashboard.html: page-specific rendering, actions and state. */
// Load only this page's data; the shared api() helper handles HTTP and CSRF.
async function refresh(){
 const params=new URLSearchParams({page:'admin-dashboard',...(q.has('id')?{id:q.get('id')}:{})});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}

function paintDashboardActivity(items,activity){
 if(me?.role!=='admin')return;
 const box=$('#dashboard-order-activity');if(box){
  const summary=box.querySelector('[data-order-notice-summary]'),list=box.querySelector('[data-order-notice-list]');
  summary.textContent=notificationCount?notificationCount+' order'+(notificationCount===1?' has':'s have')+' unread updates.':'You’re up to date.';
  list.replaceChildren();
  for(const e of items){
   const row=document.createElement('li');row.className='order-notice'+(!e.read?' unread':'');
   const link=document.createElement('a');link.href=noticeHref(e);link.textContent=e.title+' · '+e.bookingId;
   const description=document.createElement('small');description.textContent=e.message;
   const time=document.createElement('time');time.dateTime=e.at;const d=new Date(e.at);time.textContent=Number.isNaN(+d)?'':d.toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
   row.append(link,description,time);list.append(row);
  }
  if(!items.length){const none=document.createElement('li');none.className='muted';none.textContent='No new order activity yet.';list.append(none);}
 }
 const adminLog=$('#dashboard-admin-activity');
 if(adminLog&&Array.isArray(activity)){
  adminLog.replaceChildren();
  for(const event of activity){const row=document.createElement('p');row.textContent=new Date(event.createdAt).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'})+' · '+event.action+' · '+event.target;adminLog.append(row);}
  if(!activity.length){const none=document.createElement('p');none.className='muted';none.textContent='No recent changes.';adminLog.append(none);}
 }
}

const bookingRows=(items=orders,context='admin')=>items.map(o=>[context==='partner'?renderTemplate("admin-dashboard-bookingrows", {
  encodeURIComponent_o_id_1: encodeURIComponent(o.id),
  o_id_2: esc(o.id)
 }):esc(o.id),context==='partner'?(o.customer?.name?renderTemplate("admin-dashboard-bookingrows-2", {
  o_customer_name_1: esc(o.customer.name),
  content_2: o.customer.address?renderTemplate("admin-dashboard-bookingrows-item", {
  o_customer_address_1: esc(o.customer.address)
 }):''
 }):'Hidden until confirmed'):esc(o.name),esc(o.service),esc(o.date+' · '+o.time),money(o.total),...(context==='admin'?[money(advancePaid(o)),money(balanceRemaining(o))]:[]),status(context==='admin'?adminOrderStatus(o.status):o.status),...(context==='admin'?[renderTemplate("admin-dashboard-bookingrows-3", {
  content_1: action('Details','order:'+o.id),
  content_2: o.status==='Completed'&&!o.balance?action('Record balance','balance:'+o.id):''
 })]:[])]);
const metrics={advance:{scope:'total',month:dateISO(new Date()).slice(0,7)},completed:{scope:'total',month:dateISO(new Date()).slice(0,7)}};
function metricValue(key,m){
 const subset=orders.filter(o=>(m.scope==='total'||orderMonth(o)===m.month)&&(key==='advance'?paidStatuses.includes(o.status):o.status==='Completed'));
 return subset.reduce((sum,o)=>sum+(key==='advance'?advancePaid(o):o.total),0);
}
const periodLabel=m=>m.scope==='total'?'All appointments':m.month?new Date(m.month+'-01T00:00:00Z').toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'}):'No month selected';
const metricCard=(key,label)=>{
 const m=metrics[key];
 return renderTemplate("admin-dashboard-metriccard", {
  key_1: key,
  content_2: icon(key==='advance'?'wallet':'calendar'),
  key_3: key,
  label_4: label,
  key_5: key,
  metricValue_key_m_6: money(metricValue(key,m)),
  key_7: key,
  periodLabel_m_8: periodLabel(m),
  label_9: label,
  content_10: [['total','Total'],['monthly','Monthly']].map(([v,copy])=>renderTemplate("admin-dashboard-metriccard-item", {
  key_1: key,
  v_2: v,
  m_scope_v_checked_3: m.scope===v?'checked':'',
  copy_4: copy
 })).join(''),
  key_11: key,
  m_scope_total_hidden_12: m.scope==='total'?'hidden':'',
  content_13: field('Appointment month','month-'+key,'month',m.month)
 });
};
const pageView=()=>renderTemplate("admin-dashboard-pageview-intro")+
renderTemplate("admin-dashboard-pageview", {
  content_1: orders.filter(o=>o.dateKey===puneDate()&&paidStatuses.includes(o.status)).length,
  artists_filter_canBook_length_2: artists.filter(canBook).length,
  metricCard_advance_Confirmed_advance_3: metricCard('advance','Confirmed advance'),
  metricCard_completed_Completed_value_4: metricCard('completed','Completed value'),
  content_5: table(adminOrderHeads,bookingRows(orders.slice(0,5))),
  content_6: artists.filter(a=>Number(a.reviews)>0).sort((a,b)=>Number(b.rating)-Number(a.rating)||Number(b.reviews)-Number(a.reviews)).slice(0,3).map(a=>renderTemplate("admin-dashboard-pageview-item", {
  a_name_1: esc(a.name),
  a_rating_New_2: esc(a.rating??"New")
 })).join(''),
  content_7: log.slice(0,5).map(e=>renderTemplate("admin-dashboard-pageview-item-2", {
  content_1: esc(typeof e==='string'?e:e.action||'Updated')
 })).join('')||renderTemplate("admin-dashboard-pageview-item-3")
 });
async function perform(e){
 const b=e.target.closest('[data-action]');
 if(!b)return;
 const [act,val='']=b.dataset.action.split(':'), n=Number(val),o=orders.find(x=>x.id===val);
 if(act==='logout'){await api('/auth/logout','POST');location.href='index.html';return;}
 if(act==='order'){if(o)location.href='admin-orders.html?id='+encodeURIComponent(val);return;}
 if(act==='balance'&&o&&confirm('Record that the remaining balance was paid directly to the partner?')){await api('/bookings/'+encodeURIComponent(val)+'/balance','POST');await reloadState('Balance payment recorded.');return;}
}
main.addEventListener('change',e=>{
const name=e.target.name;
if(/^(scope|month)-(advance|completed)$/.test(name)){
  const [kind,key]=name.split('-');metrics[key][kind==='scope'?'scope':'month']=e.target.value;
  $('#metric-month-'+key).hidden=metrics[key].scope!=='monthly';
  $('#metric-'+key).textContent=metrics[key].scope==='monthly'&&!metrics[key].month?'–':money(metricValue(key,metrics[key]));
  $('#metric-period-'+key).textContent=periodLabel(metrics[key]);
 }
});

function render(){
 main.innerHTML=pageView();
}
async function reloadState(msg){
 await refresh();render();if(msg)toast(msg);
}

main.addEventListener('click',e=>{
 const preview=e.target.closest('[data-preview-photo]');
 if(preview){showPhoto(preview);return;}
 perform(e).catch(err=>toast(err.message));
});
$('#header').addEventListener('click',e=>perform(e).catch(err=>toast(err.message)));

async function boot(){
 try{
  await refresh();
  main.removeAttribute('aria-busy');
  if(!me){location.replace('login.html?next='+encodeURIComponent(location.pathname.split('/').at(-1)+location.search));return;}
  if(me?.role!=='admin'){renderShell();main.innerHTML=renderTemplate("admin-dashboard-boot-intro");return;}
  renderShell();render();

 }catch(error){main.removeAttribute('aria-busy');renderShell();main.innerHTML=renderTemplate("admin-dashboard-boot-intro-3")+btn('Reload page',location.pathname+location.search);}
}
boot();
