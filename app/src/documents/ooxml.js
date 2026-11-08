'use strict';
const AdmZip=require('adm-zip');
const {DOMParser,XMLSerializer}=require('@xmldom/xmldom');
const {hash}=require('../utils/state');
const NS={custom:'http://schemas.openxmlformats.org/officeDocument/2006/custom-properties',vt:'http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes',rel:'http://schemas.openxmlformats.org/package/2006/relationships',ct:'http://schemas.openxmlformats.org/package/2006/content-types'};
const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties';
const CT='application/vnd.openxmlformats-officedocument.custom-properties+xml';
function fail(){const e=Error('Pacote documental invalido ou nao preservavel.');e.code='invalid_document';throw e;}
function parse(b){const s=b.toString('utf8');if(/<!DOCTYPE|<!ENTITY/i.test(s))fail();let errors=false;const doc=new DOMParser({onError:()=>{errors=true;}}).parseFromString(s,'application/xml');if(errors||!doc.documentElement)fail();return doc;}
function canonical(n){if(n.nodeType===9)return canonical(n.documentElement);if(n.nodeType===1){const attrs=Array.from(n.attributes).map(a=>[a.namespaceURI||'',a.localName||a.name,a.value]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));return [n.namespaceURI||'',n.localName,attrs,Array.from(n.childNodes).map(canonical)];}return [n.nodeType,n.nodeValue];}
function entries(buffer,cfg){const z=new AdmZip(buffer);const es=z.getEntries();if(es.length>cfg.maxEntries)fail();const m=new Map();let total=0;for(const e of es){const n=e.entryName;if(m.has(n)||n.includes('\\')||n.startsWith('/')||n.split('/').includes('..')||/\x00/.test(n))fail();total+=e.header.size;if(total>cfg.maxExpanded||e.header.size>cfg.maxExpanded)fail();if(e.header.flags&1)fail();m.set(n,e);}if(es.some(e=>/^_xmlsignatures\//i.test(e.entryName)||/vbaProject\.bin$/i.test(e.entryName)))fail();return {z,m};}
function identify(input,copyId,ext,cfg){
 const {z,m}=entries(input,cfg);const main={docx:'word/document.xml',pptx:'ppt/presentation.xml',xlsx:'xl/workbook.xml'}[ext];if(!main||!m.has(main)||!m.has('[Content_Types].xml')||!m.has('_rels/.rels'))fail();
 const allowed=new Set(['docProps/custom.xml','_rels/.rels','[Content_Types].xml']);const before=new Map([...m].filter(([n])=>!allowed.has(n)).map(([n,e])=>[n,hash(e.getData())]));
 const relDoc=parse(m.get('_rels/.rels').getData()),ctDoc=parse(m.get('[Content_Types].xml').getData());
 if(relDoc.documentElement.namespaceURI!==NS.rel||ctDoc.documentElement.namespaceURI!==NS.ct)fail();
 const rels=Array.from(relDoc.getElementsByTagNameNS(NS.rel,'Relationship'));const customs=rels.filter(e=>e.getAttribute('Type')===REL);
 if(customs.length>1||customs.some(e=>!['docProps/custom.xml','/docProps/custom.xml'].includes(e.getAttribute('Target'))||e.hasAttribute('TargetMode')))fail();
 const overrides=Array.from(ctDoc.getElementsByTagNameNS(NS.ct,'Override')).filter(e=>e.getAttribute('PartName')==='/docProps/custom.xml');if(overrides.length>1||overrides.some(e=>e.getAttribute('ContentType')!==CT))fail();
 const relBefore=JSON.stringify(canonical(relDoc)),ctBefore=JSON.stringify(canonical(ctDoc));
 let custom=m.has('docProps/custom.xml')?parse(m.get('docProps/custom.xml').getData()):parse(Buffer.from(`<Properties xmlns="${NS.custom}" xmlns:vt="${NS.vt}"/>`));
 if(custom.documentElement.namespaceURI!==NS.custom)fail();const props=Array.from(custom.getElementsByTagNameNS(NS.custom,'property'));const existing=props.filter(e=>e.getAttribute('name')==='PortalFilesCopyId');if(existing.length>1)fail();
 // A copy prepared by this service is not accepted as an original, preserving provenance.
 if(existing.length)fail();
 const customBefore=JSON.stringify(canonical(custom));let pid=Math.max(1,...props.map(p=>Number(p.getAttribute('pid'))||1))+1;
 const p=custom.createElementNS(NS.custom,'property');p.setAttribute('fmtid','{D5CDD505-2E9C-101B-9397-08002B2CF9AE}');p.setAttribute('pid',String(pid));p.setAttribute('name','PortalFilesCopyId');const v=custom.createElementNS(NS.vt,'vt:lpwstr');v.appendChild(custom.createTextNode(copyId));p.appendChild(v);custom.documentElement.appendChild(p);
 let addedRel=null,addedCt=null;
 if(!customs.length){addedRel=relDoc.createElementNS(NS.rel,'Relationship');const ids=new Set(rels.map(r=>r.getAttribute('Id')));let i=1;while(ids.has('rId'+i))i++;addedRel.setAttribute('Id','rId'+i);addedRel.setAttribute('Type',REL);addedRel.setAttribute('Target','docProps/custom.xml');relDoc.documentElement.appendChild(addedRel);}
 if(!overrides.length){addedCt=ctDoc.createElementNS(NS.ct,'Override');addedCt.setAttribute('PartName','/docProps/custom.xml');addedCt.setAttribute('ContentType',CT);ctDoc.documentElement.appendChild(addedCt);}
 const ser=new XMLSerializer();z.updateFile('docProps/custom.xml',Buffer.from(ser.serializeToString(custom)));if(!m.has('docProps/custom.xml'))z.addFile('docProps/custom.xml',Buffer.from(ser.serializeToString(custom)));
 if(addedRel)z.updateFile('_rels/.rels',Buffer.from(ser.serializeToString(relDoc)));if(addedCt)z.updateFile('[Content_Types].xml',Buffer.from(ser.serializeToString(ctDoc)));
 const output=z.toBuffer();const after=entries(output,cfg).m;
 if(after.size!==m.size+(m.has('docProps/custom.xml')?0:1))fail();for(const [n,h]of before)if(!after.has(n)||hash(after.get(n).getData())!==h)fail();
 const c2=parse(after.get('docProps/custom.xml').getData());const ps=Array.from(c2.getElementsByTagNameNS(NS.custom,'property')).filter(e=>e.getAttribute('name')==='PortalFilesCopyId');if(ps.length!==1||ps[0].textContent!==copyId)fail();ps[0].parentNode.removeChild(ps[0]);if(JSON.stringify(canonical(c2))!==customBefore)fail();
 for(const [name,b,kind] of [['_rels/.rels',relBefore,'rel'],['[Content_Types].xml',ctBefore,'ct']]){const d=parse(after.get(name).getData());if((kind==='rel'&&addedRel)||(kind==='ct'&&addedCt)){const candidates=Array.from(d.documentElement.childNodes).filter(e=>e.nodeType===1&&(kind==='rel'?e.getAttribute('Type')===REL:e.getAttribute('PartName')==='/docProps/custom.xml'));if(candidates.length!==1)fail();candidates[0].parentNode.removeChild(candidates[0]);}if(JSON.stringify(canonical(d))!==b)fail();}
 return output;
}
module.exports={identify,entries,parse};
