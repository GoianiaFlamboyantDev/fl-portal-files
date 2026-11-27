'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
async function privateDir(p){await fs.mkdir(p,{recursive:true,mode:0o700});const s=await fs.lstat(p);if(!s.isDirectory()||s.isSymbolicLink())throw Error('Diretorio privado invalido');}
async function atomicJson(p,v){await privateDir(path.dirname(p));const t=p+'.'+crypto.randomUUID()+'.tmp';let h;try{h=await fs.open(t,'wx',0o600);await h.writeFile(JSON.stringify(v));await h.sync();await h.close();h=null;await fs.rename(t,p);const d=await fs.open(path.dirname(p),'r');try{await d.sync();}finally{await d.close();}}finally{if(h)await h.close();await fs.rm(t,{force:true});}}
async function readJson(p){try{return JSON.parse(await fs.readFile(p,'utf8'));}catch(e){if(e.code==='ENOENT')return null;throw e;}}
class Mutex {constructor(){this.tail=Promise.resolve();} run(fn){const p=this.tail.then(fn);this.tail=p.catch(()=>{});return p;}}
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function stable(v){if(v===null||typeof v!=='object')return JSON.stringify(v);if(Array.isArray(v))return '['+v.map(stable).join(',')+']';return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';}
module.exports={privateDir,atomicJson,readJson,Mutex,hash,stable};
