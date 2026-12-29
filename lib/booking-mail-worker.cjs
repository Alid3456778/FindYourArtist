'use strict';
// An in-process worker, with a single active drain. MongoDB's outbox lease
// still ensures that another process or a repeated webhook cannot claim it twice.
function createBookingMailWorker(drain,{intervalMs=60000,onError=()=>console.warn('Booking email queue temporarily unavailable.')}={}){
 let timer=null,running=false,scheduled=false,requested=false,stopped=false;
 function kick(){
  if(stopped)return;
  requested=true;
  if(running||scheduled)return;
  scheduled=true;
  setImmediate(async()=>{
   scheduled=false;
   if(stopped)return;
   requested=false;running=true;
   try{await drain();}catch(error){onError(error);}
   finally{running=false;if(requested&&!stopped)kick();}
  });
 }
 function start(){
  if(timer||stopped)return;
  timer=setInterval(kick,intervalMs);timer.unref?.();kick();
 }
 function stop(){stopped=true;requested=false;if(timer)clearInterval(timer);timer=null;}
 return {kick,start,stop};
}
module.exports={createBookingMailWorker};
