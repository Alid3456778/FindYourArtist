'use strict';
/* become-partner.html: guest application; no account or automatic contact is created. */
async function refresh(){
 const params=new URLSearchParams({page:'become-partner'});
 applyState(await api('/state?'+params));
 stageNotificationRead();
}
const interestForm=$('[data-form="partner-interest"]');
const interestSubmit=interestForm.querySelector('button[type=submit]');
const interestResult=$('.interest-result',interestForm);
function showInterestResult(message,error=false){
 interestResult.textContent=message;
 interestResult.classList.toggle('is-error',error);
 interestResult.hidden=false;interestResult.focus({preventScroll:true});
}
interestForm.addEventListener('submit',async e=>{
 e.preventDefault();
 if(interestSubmit.disabled)return;
 interestSubmit.disabled=true;interestResult.hidden=true;
 const d=new FormData(interestForm),v=k=>String(d.get(k)||'').trim();
 try{
  await api('/partner-interests','POST',{name:v('name'),phone:v('phone'),email:v('email'),address:v('address'),website:v('website')});
  interestForm.reset();
  showInterestResult('Thank you! Your interest has been received for the team to review.');
 }catch(err){
  showInterestResult(err.status===403?'Your session expired. Please reload the page and try again.':err.message,true);
 }finally{interestSubmit.disabled=false;}
});
$('#header').addEventListener('click',async e=>{
 if(!e.target.closest('[data-action=logout]'))return;
 try{await api('/auth/logout','POST');location.href='index.html';}catch(err){toast(err.message);}
});
async function boot(){
 try{await refresh();}
 catch{renderShell();showInterestResult('This form is temporarily unavailable. Please reload the page.',true);return;}
 renderShell();interestSubmit.disabled=false;
}
boot();
