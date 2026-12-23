'use strict';
/* Signed-in order notifications. The server owns both unread and toast claims. */
let notificationAccount='',notificationTimer=null,notificationBusy=false,notificationReadSnapshot=null,notificationCount=0;
const noticeHref=e=>({admin:'admin-orders',partner:'partner-order',customer:'booking'})[me?.role]+'.html?id='+encodeURIComponent(e.bookingId);
function stageNotificationRead(viewed=null){
 // Only the page that fetched and displays these orders can mark them read.
 if(viewed!==null)notificationReadSnapshot=new Set(viewed.map(o=>o.id));
 if(notificationAccount&&notificationAccount===me?.id)setTimeout(pollNotifications,0);
}
function paintNotificationBadges(){
 // Role-specific destinations: customer profile must never carry an order badge.
 const routes=new Set(({
  customer:['bookings'],
  partner:['partner-profile','partner-orders'],
  admin:['admin-profile','admin-dashboard','admin-orders']
 })[me?.role]||[]);
 document.querySelectorAll('a[href]').forEach(a=>{
  const href=a.getAttribute('href')||'',key=href.match(/^([a-z-]+)\.html$/)?.[1];
  let badge=a.querySelector(':scope > .notification-count');
  if(!routes.has(key)||!notificationCount){badge?.remove();return;}
  if(!badge){badge=document.createElement('span');badge.className='notification-count';a.append(badge);}
  badge.textContent=notificationCount>99?'99+':String(notificationCount);
  badge.setAttribute('aria-label',notificationCount+' unread '+(notificationCount===1?'order':'orders'));
 });
}
async function pollNotifications(){
 if(notificationBusy||document.hidden||!me||me.id!==notificationAccount)return;
 notificationBusy=true;const account=notificationAccount,readSnapshot=notificationReadSnapshot;
 try{
  let data=await api('/notifications');
  if(!Array.isArray(data.unread)||!Array.isArray(data.items)||me?.id!==account)return;
  // A successful visit acknowledges that exact order set, never records that
  // arrive later while the user is editing a page.
  if(readSnapshot?.size){
   let rounds=0;
   while(rounds++<10){
    const ids=data.unread.filter(e=>readSnapshot.has(bookingId(e.bookingId))).map(e=>e.id);
    if(!ids.length)break;
    await api('/notifications/read','POST',{ids});
    data=await api('/notifications');
    if(!Array.isArray(data.unread)||!Array.isArray(data.items)||me?.id!==account)return;
   }
   if(notificationReadSnapshot===readSnapshot)notificationReadSnapshot=null;
  }
  notificationCount=Number.isSafeInteger(data.unreadCount)?Math.max(0,data.unreadCount):0;
  paintNotificationBadges();
  if(typeof paintDashboardActivity==='function')paintDashboardActivity(data.items,data.activity);
  // Admin gets dashboard and badges only, not automatic new-order popups.
  const pending=me.role==='admin'?[]:data.unread.filter(e=>!e.shown&&!readSnapshot?.has(bookingId(e.bookingId))).slice(0,4);
  if(pending.length){
   const claims=await api('/notifications/claim','POST',{ids:pending.map(e=>e.id)});
   if(Array.isArray(claims.items)&&me?.id===account)for(const event of claims.items)toast(event.message,{title:event.title,href:noticeHref(event),linkLabel:me.role==='customer'?'View booking':'View order'});
  }
 }catch(error){
  // A notification request must never block the site or repeatedly flash errors.
  if(error.status===401||error.status===403){clearInterval(notificationTimer);notificationTimer=null;}
 }finally{notificationBusy=false;}
}
function startNotifications(){
 if(!me){notificationAccount='';notificationCount=0;clearInterval(notificationTimer);notificationTimer=null;paintNotificationBadges();return;}
 if(notificationAccount!==me.id){notificationAccount=me.id;notificationCount=0;clearInterval(notificationTimer);notificationTimer=null;}
 paintNotificationBadges();
 if(!notificationTimer)notificationTimer=setInterval(pollNotifications,20000);
 setTimeout(pollNotifications,0);
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)pollNotifications();});
window.addEventListener('focus',pollNotifications);
