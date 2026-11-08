'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const http=require('node:http');
const {loadConfig}=require('../src/config/env');
const {fetchUpstream}=require('../src/storage/fetch');
const {createStorageRegistry}=require('../src/storage/registry');
const base={FILES_JWT_SECRET:'d'.repeat(40),FILES_INTERNAL_JWT_SECRET:'i'.repeat(40),FILES_IDEMPOTENCY_HMAC_KEY:'h'.repeat(40),FILES_LOG_BACKEND:'file'};
test('Google: TTLs configuraveis, zero para desabilitar e valores invalidos rejeitados',()=>{
 const c=loadConfig({...base,GOOGLE_PATH_CACHE_TTL_SECONDS:'12',GOOGLE_METADATA_CACHE_TTL_SECONDS:'0',DISABLE_STORAGE_CACHE:'true',FILES_STORAGE_TIMEOUT_SECONDS:'7'});
 assert.deepEqual(c.cache,{disabled:true,googlePathTtlMs:12000,googleMetadataTtlMs:0});assert.equal(c.fetchTimeout,7000);
 for(const bad of ['-1','1.5','invalid'])assert.throws(()=>loadConfig({...base,GOOGLE_PATH_CACHE_TTL_SECONDS:bad}),/GOOGLE_PATH_CACHE_TTL_SECONDS/);
});
test('timeout configurado chega aos conectores WebDAV, S3 e Google Drive',async t=>{
 const previous=global.fetch;let calls=0;
 global.fetch=async(url,init)=>new Promise((resolve,reject)=>{calls++;init.signal.addEventListener('abort',()=>reject(Object.assign(Error('aborted'),{name:'AbortError'})),{once:true});});
 t.after(()=>{global.fetch=previous;});
 const cfg={fetchTimeout:25,cache:{disabled:false,googlePathTtlMs:1000,googleMetadataTtlMs:1000},storages:{
 dav:{type:'webdav',baseUrl:'https://dav.invalid'},
 s3:{type:'s3',bucket:'test',accessKeyId:'test',secretAccessKey:'test'},
 drive:{type:'google_drive',serviceAccountJson:{client_email:'test@example.invalid',private_key:'unused'}}}};
 const registry=createStorageRegistry(cfg);registry.get('drive').accessToken=async()=> 'test-token';
 for(const name of registry.names())await assert.rejects(()=>registry.get(name).getMetadata({path:'test.bin',fileId:'file-id'}),{name:'AbortError'});
 assert.equal(calls,3);
});
test('timeout vale ate headers; corpo do stream continua depois do prazo',async t=>{
 const server=http.createServer((req,res)=>{if(req.url==='/slow-headers'){setTimeout(()=>res.end('late'),100);return;}res.writeHead(200);res.flushHeaders();setTimeout(()=>res.end('complete'),100);});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
 const root='http://127.0.0.1:'+server.address().port;
 await assert.rejects(()=>fetchUpstream(root+'/slow-headers',{},25),{name:'AbortError'});
 const response=await fetchUpstream(root+'/body',{},50);assert.equal(await response.text(),'complete');
});
