import test from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.mjs';

const dates=()=>({opens_at:new Date(Date.now()-3600_000).toISOString(),closes_at:new Date(Date.now()+7*86400_000).toISOString()});
test('invalid building floor, bed overcapacity, type shrinking and manual occupancy are blocked',async t=>{
  const x=await setup();t.after(x.cleanup);
  const manager=await x.login('canbo@ktx.local','Canbo@123456');
  let r=await x.request('POST','/api/rooms',{code:'QA-999',building_code:'B5',room_type_code:'P6',floor:999},manager);
  assert.equal(r.status,400);
  r=await x.request('POST','/api/rooms',{code:'QA-101',building_code:'B5',room_type_code:'P6',floor:1},manager);
  assert.equal(r.status,201);
  for(let i=1;i<=6;i++)assert.equal((await x.request('POST','/api/beds',{code:`QA-101-${i}`,room_code:'QA-101',bed_number:i},manager)).status,201);
  assert.equal((await x.request('POST','/api/beds',{code:'QA-101-7',room_code:'QA-101',bed_number:7},manager)).status,400);
  r=await x.request('POST','/api/beds',{code:'QA-101-8',room_code:'QA-101',bed_number:2},manager);
  assert.equal(r.status,400);
  r=await x.request('PUT','/api/room-types/P6',{capacity:5},manager);
  assert.equal(r.status,400);
  x.db.prepare("UPDATE beds SET status='GIU_CHO' WHERE code='QA-101-1'").run();
  r=await x.request('PATCH','/api/beds/QA-101-1',{status:'TRONG'},manager);
  assert.equal(r.status,400,'reserved bed cannot be freed by the basic admin endpoint');
  r=await x.request('PUT','/api/rooms/QA-101',{building_code:'B9'},manager);
  assert.equal(r.status,400,'cannot move occupied room to another building');
});

test('group membership, one submission per round, review, supplement, audit and FIFO are enforced',async t=>{
  const x=await setup();t.after(x.cleanup);
  const mgr=await x.login('canbo@ktx.local','Canbo@123456');
  const student=await x.login('sv01@ktx.local','Sinhvien@123456');
  const ut2=await x.login('sv03@ktx.local','Sinhvien@123456');
  let r=await x.request('POST','/api/rounds',{code:'R-UT2',title:'Đợt ưu tiên thử nghiệm',semester:1,academic_year:'2026-2027',quota:1,allowed_group:'UT2',status:'DANG_MO',...dates()},mgr);
  assert.equal(r.status,201);
  r=await x.request('POST','/api/applications',{round_code:'R-UT2',room_type_code:'P6'},student);
  assert.equal(r.status,403);
  r=await x.request('POST','/api/applications',{round_code:'R-UT2',room_type_code:'P6'},ut2);
  assert.equal(r.status,201);
  const id=r.data.item.code;
  const submitted=r.data.item.submitted_at;
  const pair=await Promise.all([
    x.request('POST','/api/applications',{round_code:'R-UT2',room_type_code:'P6'},ut2),
    x.request('POST','/api/applications',{round_code:'R-UT2',room_type_code:'P6'},ut2)
  ]);
  assert.deepEqual(pair.map(x=>x.status),[409,409]);
  r=await x.request('PATCH',`/api/applications/${id}/review`,{status:'CHO_BO_SUNG',reason:'Cần bổ sung minh chứng'},mgr);
  assert.equal(r.status,200);
  r=await x.request('PATCH',`/api/applications/${id}/review`,{status:'DAT'},mgr);
  assert.equal(r.status,400,'must resubmit before next review');
  r=await x.request('PATCH',`/api/applications/${id}/supplement`,{evidence:'Thông tin bổ sung'},ut2);
  assert.equal(r.status,200);
  r=await x.request('PATCH',`/api/applications/${id}/review`,{status:'DAT'},mgr);
  assert.equal(r.status,200);
  r=await x.request('GET','/api/fifo/R-UT2',undefined,mgr);
  assert.deepEqual([...r.data.selected,...r.data.waiting].map(a=>a.code),[id]);
  assert.equal(r.data.ready_to_run,false);
  r=await x.request('PUT','/api/rounds/R-UT2',{quota:2},mgr);
  assert.equal(r.status,400,'Cannot change quota after submissions');
  r=await x.request('PUT','/api/rounds/R-UT2',{status:'DA_DONG'},mgr);
  assert.equal(r.status,200);
  r=await x.request('GET','/api/fifo/R-UT2',undefined,mgr);
  assert.equal(r.data.pending_reviews,0);
  r=await x.request('PUT','/api/rounds/R-UT2',{status:'DANG_MO'},mgr);
  assert.equal(r.status,400,'cannot reopen closed rounds');
  assert.equal(x.db.prepare('SELECT submitted_at FROM applications WHERE code=?').get(id).submitted_at,submitted,'FIFO time immutable during supplement');
  assert.equal(x.db.prepare("SELECT COUNT(*) n FROM audit_events WHERE entity_type='applications' AND entity_code=?").get(id).n,4);
  assert.equal(x.db.prepare("SELECT COUNT(*) n FROM beds WHERE status='GIU_CHO'").get().n,0,'approval must not assign beds');
});

test('applications with identical submitted_at are both listed; approval does not assign beds',async t=>{
  const x=await setup();t.after(x.cleanup);
  const mgr=await x.login('canbo@ktx.local','Canbo@123456');
  const sv1=await x.login('sv01@ktx.local','Sinhvien@123456');
  const sv2=await x.login('sv02@ktx.local','Sinhvien@123456');
  const round={code:'R-FIFO',title:'FIFO same millisecond',semester:1,academic_year:'2026-2027',quota:3,allowed_group:'TAT_CA',status:'DANG_MO',...dates()};
  assert.equal((await x.request('POST','/api/rounds',round,mgr)).status,201);
  const a=await x.request('POST','/api/applications',{round_code:'R-FIFO',room_type_code:'P6'},sv1);
  const b=await x.request('POST','/api/applications',{round_code:'R-FIFO',room_type_code:'P6'},sv2);
  assert.equal(a.status,201);assert.equal(b.status,201);
  const time='2026-11-01T09:00:00.000Z';
  x.db.prepare('UPDATE applications SET submitted_at=? WHERE code IN (?,?)').run(time,a.data.item.code,b.data.item.code);
  for(const id of [a.data.item.code,b.data.item.code])assert.equal((await x.request('PATCH',`/api/applications/${id}/review`,{status:'DAT'},mgr)).status,200);
  let r=await x.request('GET','/api/fifo/R-FIFO',undefined,mgr);
  assert.deepEqual([...r.data.selected,...r.data.waiting].map(x=>x.code).sort(),[a.data.item.code,b.data.item.code].sort());
  assert.equal((await x.request('PUT','/api/rounds/R-FIFO',{status:'DA_DONG'},mgr)).status,200);
  r=await x.request('GET','/api/fifo/R-FIFO',undefined,mgr);
  assert.equal(r.data.pending_reviews,0);
  assert.equal(x.db.prepare('SELECT COUNT(*) n FROM beds WHERE status<>\'TRONG\'').get().n,0);
});

test('closed + full quota still not ready if any application awaits review',async t=>{
  const x=await setup();t.after(x.cleanup);
  const mgr=await x.login('canbo@ktx.local','Canbo@123456');
  const sv1=await x.login('sv01@ktx.local','Sinhvien@123456');
  const sv2=await x.login('sv02@ktx.local','Sinhvien@123456');
  assert.equal((await x.request('POST','/api/rounds',{code:'R-PENDING',title:'Pending reviews',quota:1,
    semester:1,academic_year:'2026-2027',allowed_group:'TAT_CA',status:'DANG_MO',...dates()},mgr)).status,201);
  const one=await x.request('POST','/api/applications',{round_code:'R-PENDING',room_type_code:'P6'},sv1);
  const two=await x.request('POST','/api/applications',{round_code:'R-PENDING',room_type_code:'P6'},sv2);
  assert.equal(one.status,201);assert.equal(two.status,201);
  assert.equal((await x.request('PATCH',`/api/applications/${one.data.item.code}/review`,{status:'DAT'},mgr)).status,200);
  assert.equal((await x.request('PUT','/api/rounds/R-PENDING',{status:'DA_DONG'},mgr)).status,200);
  let r=await x.request('GET','/api/fifo/R-PENDING',undefined,mgr);
  assert.equal(r.data.approved_total,1);
  assert.equal(r.data.pending_reviews,1);
  assert.equal(r.data.ready_to_run,false);
  assert.equal((await x.request('PATCH',`/api/applications/${two.data.item.code}/review`,{status:'KHONG_DAT',reason:'Không đạt điều kiện'},mgr)).status,200);
  r=await x.request('GET','/api/fifo/R-PENDING',undefined,mgr);
  assert.equal(r.data.pending_reviews,0);
  assert.equal(r.data.ready_to_run,true);
});

test('two nearly-simultaneous submissions for same student can create only one row',async t=>{
  const x=await setup();t.after(x.cleanup);
  const mgr=await x.login('canbo@ktx.local','Canbo@123456');
  const sv1=await x.login('sv01@ktx.local','Sinhvien@123456');
  assert.equal((await x.request('POST','/api/rounds',{code:'R-RACE',title:'Concurrent submit',quota:1,
    semester:1,academic_year:'2026-2027',allowed_group:'TAT_CA',status:'DANG_MO',...dates()},mgr)).status,201);
  const action=()=>x.request('POST','/api/applications',{round_code:'R-RACE',room_type_code:'P6'},sv1);
  const both=await Promise.all([action(),action()]);
  assert.deepEqual(both.map(r=>r.status).sort((a,b)=>a-b),[201,409]);
  assert.equal(x.db.prepare("SELECT COUNT(*) n FROM applications WHERE round_code='R-RACE' AND student_code='SV001'").get().n,1);
});
