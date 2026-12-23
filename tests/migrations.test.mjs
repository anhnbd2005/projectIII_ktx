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
    assert.deepEqual(getMigrationStatus(db).map(x=>x.version),['001_initial','002_audit_events','003_allocation_plans','004_operations','005_contract_active_bed','006_allocation_reference','007_catalog','008_shared_rooms','009_contract_lifecycle','010_contract_term']);
    db.prepare("INSERT INTO buildings(code,name,gender_policy,floors,status) VALUES('QA','Original','NAM',2,'HOAT_DONG')").run();
    db.close();
    db=connectDatabase(filename,{seedDemo:false});
    assert.equal(db.prepare("SELECT name FROM buildings WHERE code='QA'").get().name,'Original');
    assert.equal(db.prepare('SELECT COUNT(*) n FROM schema_migrations').get().n,10);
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
    assert.equal(upgraded.prepare('SELECT COUNT(*) n FROM schema_migrations').get().n,10);
    assert.ok(upgraded.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='allocation_plans'").get().n);
    upgraded.close();
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('007 loads the whole catalog cleanly and links existing students by province name',()=>{
  const {dir,filename}=tempDB();
  try {
    const old=new DatabaseSync(filename);
    old.exec(fs.readFileSync(new URL('../server/db/migrations/001_initial.sql',import.meta.url),'utf8'));
    const add=old.prepare("INSERT INTO students(code,full_name,email,gender,faculty,cohort,hometown_province) VALUES(?,?,?,'NAM','CNTT','K70',?)");
    add.run('A','A','a@x','Nam Định');add.run('B','B','b@x','Huế');add.run('C','C','c@x','Không rõ');
    old.close();
    const db=connectDatabase(filename,{seedDemo:false});
    const count=table=>db.prepare(`SELECT COUNT(*) n FROM ${table}`).get().n;
    assert.deepEqual(['regions','provinces','communes','schools','programs'].map(count),[6,34,3321,12,68]);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM communes WHERE name<>TRIM(name) OR name LIKE '%  %' OR name LIKE '%'||char(160)||'%' OR name LIKE 'xã %' AND substr(name,1,1)='x'").get().n,0);
    assert.deepEqual(db.prepare('SELECT province_code p, hometown_province h FROM students ORDER BY code').all().map(x=>[x.p,x.h]),
      [['37','Nam Định'],['46','Huế'],[null,'Không rõ']]);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(),[]);
    db.close();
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
