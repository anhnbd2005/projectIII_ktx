import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';

test('login, CSRF Origin check, session expiration and password change',async t=>{
  const x=await setup();t.after(x.cleanup);
  const cookie=await x.login('admin@ktx.local','Admin@123456');
  let r=await x.request('POST','/api/auth/change-password',{old_password:'Admin@123456',new_password:'NewPassword@987'},cookie,{'Origin':'https://malicious.example'});
  assert.equal(r.status,403);
  r=await x.request('POST','/api/auth/change-password',{old_password:'wrong-password',new_password:'NewPassword@987'},cookie);
  assert.equal(r.status,403);
  r=await x.request('POST','/api/auth/change-password',{old_password:'Admin@123456',new_password:'short'},cookie);
  assert.equal(r.status,400);
  r=await x.request('POST','/api/auth/change-password',{old_password:'Admin@123456',new_password:'NewPassword@987'},cookie,{'Origin':'http://localhost:5173'});
  assert.equal(r.status,200,JSON.stringify(r.data));
  r=await x.request('GET','/api/auth/me',undefined,cookie);
  assert.equal(r.status,401,'Old session must be invalidated');
  r=await x.request('POST','/api/auth/login',{email:'admin@ktx.local',password:'Admin@123456'});
  assert.equal(r.status,401,'Old password must be invalid');
  const next=await x.login('admin@ktx.local','NewPassword@987');
  r=await x.request('GET','/api/auth/me',undefined,next);
  assert.equal(r.status,200);
  assert.equal(x.db.prepare("SELECT COUNT(*) n FROM audit_events WHERE action='CHANGE_PASSWORD'").get().n,1);
});

test('student cannot read private students, applications of others or audit',async t=>{
  const x=await setup();t.after(x.cleanup);
  const student=await x.login('sv01@ktx.local','Sinhvien@123456');
  for(const endpoint of ['/api/students','/api/fifo/DOT-DEMO','/api/audit']) {
    const r=await x.request('GET',endpoint,undefined,student);
    assert.equal(r.status,403,endpoint);
  }
  let r=await x.request('GET','/api/applications',undefined,student);
  assert.equal(r.status,200);
  assert.ok(r.data.items.every(x=>x.student_code==='SV001'));
  r=await x.request('GET','/api/students/me',undefined,student);
  assert.equal(r.data.item.code,'SV001');
  r=await x.request('PATCH','/api/applications/HS-NOT-MINE/supplement',{evidence:'bogus'},student);
  assert.equal(r.status,404);
});

test('deactivated staff lose access immediately even with a valid cookie',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login('canbo@ktx.local','Canbo@123456');
  assert.equal((await x.request('GET','/api/students',undefined,manager)).status,200);
  x.db.prepare("UPDATE employees SET is_active=0 WHERE code='NV001'").run();
  assert.equal((await x.request('GET','/api/students',undefined,manager)).status,401);
});

test('JSON content-type and size, invalid email and SQL injection are rejected',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login('canbo@ktx.local','Canbo@123456');
  let r=await x.request('POST','/api/buildings','{"bad_json":',manager);
  assert.equal(r.status,400);
  r=await x.request('POST','/api/buildings',{code:'T9'},manager,{'Content-Type':'text/plain'});
  assert.equal(r.status,400);
  r=await x.request('POST','/api/buildings',{code:'T9',name:'A'.repeat(70_000)},manager);
  assert.equal(r.status,413);
  r=await x.request('POST','/api/auth/login',{email:"' OR 1=1 --@test.com",password:'x'});
  assert.equal(r.status,400,'Malformed email should fail validation before SQL');
});
