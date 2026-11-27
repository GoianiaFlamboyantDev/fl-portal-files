'use strict';
function sendJson(res,status,payload){if(res.headersSent)return;const b=JSON.stringify(payload);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Content-Length':Buffer.byteLength(b),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(b);}
function sendError(res,status,code,message){sendJson(res,status,{error:code,message});}
function headersFromFetchHeaders(h){return {contentType:h.get('content-type'),contentLength:h.get('content-length'),contentRange:h.get('content-range'),acceptRanges:h.get('accept-ranges'),etag:h.get('etag'),lastModified:h.get('last-modified')};}
function responseHeaders(res,status,h,ref){res.statusCode=status;const set=(k,v)=>{if(v!==null&&v!==undefined&&v!=='')res.setHeader(k,v);};set('Content-Type',ref.mime||h.contentType||'application/octet-stream');set('Content-Length',h.contentLength);set('Content-Range',h.contentRange);set('Accept-Ranges',h.acceptRanges||'none');set('ETag',h.etag);set('Last-Modified',h.lastModified);
 const name=String(ref.filename||'arquivo').replace(/[\x00-\x1f\x7f"\\/]/g,'_').slice(0,220);const ascii=name.replace(/[^\x20-\x7e]/g,'_');const encoded=encodeURIComponent(name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
 res.setHeader('Content-Disposition',(ref.disposition==='inline'&&/^(application\/pdf|image\/(jpeg|png|gif|webp|bmp|avif))$/i.test(ref.mime||'')?'inline':'attachment')+'; filename="'+ascii+'"; filename*=UTF-8\'\''+encoded);res.setHeader('Cache-Control','private, no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
}
module.exports={sendJson,sendError,headersFromFetchHeaders,responseHeaders};
