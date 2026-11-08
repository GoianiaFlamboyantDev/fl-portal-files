'use strict';
// A header timeout ends after response headers. The body may stream for hours;
// cancellation of the caller still aborts the upstream connection.
async function fetchUpstream(url,init={},timeoutMs=60000){
 const ctl=new AbortController();const abort=()=>ctl.abort();const parent=init.signal;
 if(parent?.aborted)ctl.abort();else parent?.addEventListener('abort',abort,{once:true});
 const timer=setTimeout(abort,timeoutMs);try{return await fetch(url,{...init,signal:ctl.signal,redirect:'error'});}finally{clearTimeout(timer);}
}
module.exports={fetchUpstream};
