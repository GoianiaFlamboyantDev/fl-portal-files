'use strict';
const fs=require('node:fs'),fsp=fs.promises,path=require('node:path');
const {HttpError}=require('../utils/errors');
function parseRange(value,size){
 if(!value)return null;const m=/^bytes=(\d*)-(\d*)$/.exec(value);const err=()=>{const e=new HttpError(416,'invalid_range','Intervalo nao satisfazivel.');e.size=size;return e;};
 if(!m||size===0||(!m[1]&&!m[2]))throw err();let start,end;
 if(!m[1]){const n=Number(m[2]);if(!Number.isSafeInteger(n)||n<=0)throw err();start=Math.max(0,size-n);end=size-1;}
 else{start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),size-1):size-1;}
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start)throw err();return {start,end};
}
function matchesIfRange(v,meta){if(!v)return true;if(v.startsWith('"'))return v===meta.etag&&!v.startsWith('W/');const d=Date.parse(v);return Number.isFinite(d)&&meta.lastModified&&Date.parse(meta.lastModified)<=d;}
class LocalStorage{
 constructor(name,o){this.name=name;this.root=path.resolve(o.root||'.');this.highWaterMark=Number(o.readStreamHighWaterMark||1048576);}
 async openFile(ref){
  const relative=String(ref.path||'').replace(/^\/+/, '');const file=path.resolve(this.root,relative);
  const root=await fsp.realpath(this.root);const real=await fsp.realpath(file).catch(()=>null);
  const rel=real&&path.relative(root,real);if(!real||rel==='..'||(rel&&rel.startsWith('..'+path.sep))||path.isAbsolute(rel||''))throw new HttpError(404,'file_not_found','Arquivo nao encontrado.');
  // Final symlink is rejected; parent containment is verified against real root.
  const h=await fsp.open(real,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);const stat=await h.stat();if(!stat.isFile()){await h.close();throw new HttpError(404,'file_not_found','Arquivo nao encontrado.');}return {h,stat};
 }
 meta(s,ref){return {acceptRanges:'bytes',size:s.size,mime:ref.mime||'application/octet-stream',lastModified:s.mtime.toUTCString(),etag:ref.etag||'"'+s.size+'-'+s.mtimeMs+'"'};}
 async getMetadata(ref){const {h,stat}=await this.openFile(ref);try{return this.meta(stat,ref);}finally{await h.close();}}
 async createReadStream(ref,ctx={}){const {h,stat}=await this.openFile(ref);try{const m=this.meta(stat,ref);const range=matchesIfRange(ctx.ifRange,m)?parseRange(ctx.range,m.size):null;return {statusCode:range?206:200,headers:{contentType:m.mime,contentLength:range?range.end-range.start+1:m.size,contentRange:range?`bytes ${range.start}-${range.end}/${m.size}`:undefined,acceptRanges:'bytes',etag:m.etag,lastModified:m.lastModified},body:h.createReadStream({highWaterMark:this.highWaterMark,...(range||{}),autoClose:true})};}catch(e){await h.close();throw e;}}
}
module.exports={LocalStorage,parseRange,matchesIfRange};
