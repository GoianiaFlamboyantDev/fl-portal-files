'use strict';
const crypto=require('node:crypto');
// Never serialize errors, messages, SQL, parameters, URLs, headers or stack traces.
function reportFailure(stage,error){
 const reference=crypto.randomUUID(),codes=[],seen=new Set();let current=error;
 for(let n=0;current&&n<5&&!seen.has(current);n++,current=current.cause){
  seen.add(current);if(typeof current.code==='string'&&/^[A-Za-z0-9_]{1,80}$/.test(current.code)&&!codes.includes(current.code))codes.push(current.code);
 }
 const event={event:'operation_failed',reference,stage:/^[a-z_]{1,64}$/.test(stage)?stage:'unknown',codes};
 for(const key of ['schema','table','column','constraint'])if(typeof error?.[key]==='string'&&/^[A-Za-z0-9_.]{1,128}$/.test(error[key]))event[key]=error[key];
 console.error(JSON.stringify(event));return reference;
}
module.exports={reportFailure};
