import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { backup, DatabaseSync } from 'node:sqlite';
import {connectDatabase,getMigrationStatus} from '../server/src/db.js';
import { demo } from './helpers.mjs';

function tempDB(){ const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ktx-migration-test-'));return {dir,filename:path.join(dir,'ktx.sqlite')};}
test('migrations run exactly once, remain idempotent, and persist existing user data', ()=>{
  const {dir,filename}=tempDB();
  try {
    let db=connectDatabase(filename,{seedDemo:false});
    assert.deepEqual(getMigrationStatus(db).map(x=>x.version),['001_initial','002_audit_events','003_allocation_plans','004_operations','005_contract_active_bed','006_allocation_reference']);
    db.prepare("INSERT INTO buildings(code,name,gender_policy,floors,status) VALUES('QA','Original','NAM',2,'HOAT_DONG')").run();
    db.close();
    db=connectDatabase(filename,{seedDemo:false});
    assert.equal(db.prepare("SELECT name FROM buildings WHERE code='QA'").get().name,'Original');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM schema_migrations').get().n,6);
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
    db.close();
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('existing v1 SQLite is upgraded non-destructively (no migration ledger)',()=>{
  const {dir,filename}=tempDB();
  try {
    const original=new DatabaseSync(filename);
    original.exec(fs.readFileSync(new URL('../server/db/migrations/001_initial.sql',import.meta.url),'utf8'));
    original.prepare("INSERT INTO buildings(code,name,gender_policy,floors,status) VALUES('Z9','Legacy building','NU',3,'HOAT_DONG')").run();
    original.close();
    const upgraded=connectDatabase(filename,{seedDemo:false});
    assert.equal(upgraded.prepare("SELECT name FROM buildings WHERE code='Z9'").get().name,'Legacy building');
    assert.ok(upgraded.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='audit_events'").get().n);
    assert.equal(upgraded.prepare('SELECT COUNT(*) n FROM schema_migrations').get().n,6);
    assert.ok(upgraded.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='allocation_plans'").get().n);
    upgraded.close();
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('migration checksum tampering is detected rather than silently ignored',()=>{
  const {dir,filename}=tempDB();
  try{
    const db=connectDatabase(filename,{seedDemo:false});
    db.prepare("UPDATE schema_migrations SET checksum='tampered' WHERE version='001_initial'").run();
    db.close();
    assert.throws(()=>connectDatabase(filename,{seedDemo:false}),/Migration .*modified/);
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('SQLite backup is consistent with an active WAL database',async()=>{
  const {dir,filename}=tempDB();
  try{
    const db=connectDatabase(filename,demo);
    db.prepare("INSERT INTO buildings(code,name,gender_policy,floors,status) VALUES('Q5','Backup testing','NAM',3,'HOAT_DONG')").run();
    const destination=path.join(dir,'backup.sqlite');
    await backup(db,destination);
    const copy=new DatabaseSync(destination);
    assert.equal(copy.prepare("SELECT name FROM buildings WHERE code='Q5'").get().name,'Backup testing');
    assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
    copy.close();db.close();
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
