'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {readJson}=require('../src/utils/state');
async function cleanup(env=process.env){const root=path.resolve(env.FILES_DATA_ROOT||'/var/lib/portal-files');const work=path.resolve(env.FILES_WORK_DIR||path.join(root,'work'));const state=path.resolve(env.FILES_STATE_DIR||path.join(root,'state'));let deleted=0,active=0;
 let names;try{names=await fs.readdir(work);}catch(e){if(e.code==='ENOENT')return {deleted:0,active:0};throw e;}
 for(const n of names){if(!/^[a-f0-9-]{36}(?:\.cleanup-\d+)?$/.test(n))continue;const p=path.join(work,n);const jobId=n.split('.cleanup-')[0];const j=await readJson(path.join(state,jobId+'.json'));
  if(j&&['queued','acquiring','preparing','awaiting_password'].includes(j.status)){active++;continue;}
  const st=await fs.lstat(p);if(!j&&Date.now()-st.mtimeMs<3600000){active++;continue;}
  // Atomic quarantine only of inactive job directories; no state or copy is removed.
  const q=p+'.cleanup-'+Date.now();try{await fs.rename(p,q);await fs.rm(q,{recursive:true,force:true});deleted++;}catch(e){if(e.code!=='ENOENT')throw e;}
 }
 for(const name of await fs.readdir(state).catch(()=>[])){if(!name.endsWith('.tmp'))continue;const file=path.join(state,name);const stat=await fs.lstat(file);if(Date.now()-stat.mtimeMs>3600000){await fs.rm(file,{force:true});deleted++;}}
 return {deleted,active};
}
if(require.main===module){(async()=>{let e=process.env;try{e={...e,...JSON.parse(await fs.readFile('/run/files-cleanup-env.json','utf8'))};}catch{}console.log(JSON.stringify({event:'daily_temp_cleanup',...await cleanup(e)}));})().catch(()=>{console.error(JSON.stringify({event:'daily_temp_cleanup_failed'}));process.exitCode=1;});}
module.exports={cleanup};
