'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
function walk(dir){for(const n of fs.readdirSync(dir)){if(n.startsWith('._')||n==='.DS_Store')continue;const p=path.join(dir,n);if(fs.statSync(p).isDirectory())walk(p);else if(p.endsWith('.js'))cp.execFileSync(process.execPath,['--check',p],{stdio:'inherit'});}}
walk('src');walk('scripts');walk('test');
