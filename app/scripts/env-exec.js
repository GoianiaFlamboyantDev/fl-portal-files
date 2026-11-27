'use strict';
const {spawnSync}=require('node:child_process');const {dotenv}=require('../src/config/env');
const [script,...args]=process.argv.slice(2);const r=spawnSync('/bin/bash',[script,...args],{stdio:'inherit',env:{...dotenv({...process.env}),FILES_ENV_LOADED:'1'}});if(r.error){console.error('Falha ao iniciar comando.');process.exit(1);}process.exit(r.status??1);
