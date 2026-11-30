import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.mjs';

test('portal selection is verified against the account role',async t=>{
  const x=await setup();t.after(x.cleanup);
  let r=await x.request('POST','/api/auth/login',{email:'sv01@ktx.local',password:'Sinhvien@123456',portal:'MANAGEMENT'});
  assert.equal(r.status,403);
  r=await x.request('POST','/api/auth/login',{email:'canbo@ktx.local',password:'Canbo@123456',portal:'MANAGEMENT'});
  assert.equal(r.status,200);
  r=await x.request('POST','/api/auth/login',{email:'vanhanh@ktx.local',password:'Vanhanh@123456',portal:'OPERATIONS'});
  assert.equal(r.status,200);
});

test('operations can record utilities, create invoices and reconcile payment',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=x.db.prepare("SELECT id FROM accounts WHERE role='MANAGER'").get();
  x.db.prepare("UPDATE applications SET status='DAT' WHERE code='HS-DEMO-01'").run();
  x.db.prepare("UPDATE beds SET status='DANG_O' WHERE code='B10-101-1'").run();
  x.db.prepare(`INSERT INTO dorm_contracts(code,application_code,student_code,bed_code,status,created_by,created_at)
    VALUES('HD-TEST','HS-DEMO-01','SV001','B10-101-1','CON_HIEU_LUC',?,?)`).run(manager.id,new Date().toISOString());
  const operations=await x.login('vanhanh@ktx.local','Vanhanh@123456');
  let r=await x.request('POST','/api/meter-readings',{
    room_code:'B10-101',period:'2026-11',electricity_start:100,electricity_end:130,
    water_start:20,water_end:26,electricity_rate:3000,water_rate:10000
  },operations);
  assert.equal(r.status,201,JSON.stringify(r.data));
  r=await x.request('GET','/api/invoices',undefined,operations);
  assert.equal(r.status,200);
  assert.equal(r.data.items.length,1);
  assert.equal(r.data.items[0].student_code,'SV001');
  assert.ok(r.data.items[0].total_amount>=600000);
  const code=r.data.items[0].code;
  r=await x.request('PATCH',`/api/invoices/${code}/payment`,{status:'DA_THANH_TOAN'},operations);
  assert.equal(r.status,200);
  assert.equal(x.db.prepare('SELECT payment_status FROM invoices WHERE code=?').get(code).payment_status,'DA_THANH_TOAN');
  const student=await x.login('sv01@ktx.local','Sinhvien@123456');
  r=await x.request('GET','/api/invoices',undefined,student);
  assert.equal(r.data.items.length,1);
  assert.equal(r.data.items[0].student_code,'SV001');
});

test('student submits maintenance request; operations handles it; manager cannot use operations API',async t=>{
  const x=await setup();t.after(x.cleanup);
  const student=await x.login('sv01@ktx.local','Sinhvien@123456');
  let r=await x.request('POST','/api/maintenance-requests',{room_code:'B10-101',description:'Đèn trong phòng không hoạt động'},student);
  assert.equal(r.status,201);
  const code=r.data.code;
  const operations=await x.login('vanhanh@ktx.local','Vanhanh@123456');
  for(const endpoint of ['/api/students','/api/applications','/api/rounds','/api/beds','/api/audit']) {
    const denied=await x.request('GET',endpoint,undefined,operations);
    assert.equal(denied.status,403,endpoint);
  }
  r=await x.request('PATCH',`/api/maintenance-requests/${code}`,{status:'DA_HOAN_THANH',result:'Đã thay bóng đèn'},operations);
  assert.equal(r.status,200);
  r=await x.request('GET','/api/maintenance-requests',undefined,student);
  assert.equal(r.data.items[0].status,'DA_HOAN_THANH');
  const manager=await x.login('canbo@ktx.local','Canbo@123456');
  r=await x.request('GET','/api/operations/overview',undefined,manager);
  assert.equal(r.status,403);
});
