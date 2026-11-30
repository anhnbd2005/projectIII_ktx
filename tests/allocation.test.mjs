import test from 'node:test';
import assert from 'node:assert/strict';
import { runAllocation, verifyHardConstraints } from '../server/src/allocation-engine.js';
import { seedAllocationDemoData } from '../server/src/db.js';
import { setup } from './helpers.mjs';

// Các test đánh dấu { todo: ... } cần thuật toán thật mới chạy được.
// Khi triển khai xong allocation-engine.js, hãy bỏ { todo } để chúng trở thành test bắt buộc,
// và bổ sung test cho quy tắc chọn hồ sơ / tiêu chí xếp phòng mới.
const TODO = { todo: 'Cần triển khai thuật toán trong server/src/allocation-engine.js' };

function application(code, gender, roomType, hometown, faculty, cohort, trainingScore, submittedMinute = 0) {
  return {
    code, student_code:`SV-${code}`, round_code:'R', full_name:code, gender,
    room_type_code:roomType, hometown_province:hometown, faculty, cohort, training_score:trainingScore,
    submitted_at:new Date(Date.UTC(2026,10,1,8,submittedMinute)).toISOString()
  };
}
function bed(code, room, gender, roomType, bedNumber) {
  return { code, room_code:room, gender_policy:gender, room_type_code:roomType, bed_number:bedNumber,
    occupied_beds:0, status:'TRONG', floor:1, building_code:room.split('-')[0] };
}

test('verifyHardConstraints reports wrong gender, wrong room type, busy and duplicated beds', () => {
  const a = application('HS01','NAM','P6','Hà Nội','CNTT','K70',80);
  const b = application('HS02','NU','P6','Hà Nội','CNTT','K70',80);
  assert.deepEqual(verifyHardConstraints([{ application:a, bed:bed('A-1','A-101','NAM','P6',1) }]), []);
  const violations = verifyHardConstraints([
    { application:b, bed:bed('A-1','A-101','NAM','P6',1) },                       // sai giới tính
    { application:a, bed:bed('A-2','A-101','NAM','P8',2) },                       // sai loại phòng
    { application:application('HS03','NAM','P6','','','',null), bed:bed('A-2','A-101','NAM','P6',2) }, // trùng giường A-2
    { application:application('HS04','NAM','P6','','','',null), bed:{...bed('A-3','A-101','NAM','P6',3), status:'GIU_CHO'} }
  ]);
  assert.ok(violations.some(v => v.startsWith('Sai giới tính')));
  assert.ok(violations.some(v => v.startsWith('Sai loại phòng')));
  assert.ok(violations.some(v => v.startsWith('Giường trùng')));
  assert.ok(violations.some(v => v.startsWith('Giường không trống')));
});

test('engine respects hard constraints, records shortages and is reproducible with the same seed', TODO, () => {
  const applications = [
    application('HS01','NAM','P6','Hà Nội','CNTT','K70',90,1),
    application('HS02','NAM','P6','Hà Nội','CNTT','K70',86,2),
    application('HS03','NAM','P6','Nghệ An','Cơ khí','K69',75,3),
    application('HS04','NU','P6','Hải Phòng','Điện','K70',88,4)
  ];
  const beds = [bed('A-1','A-101','NAM','P6',1), bed('A-2','A-101','NAM','P6',2), bed('B-1','B-101','NU','P6',1)];
  const first = runAllocation({ applications, beds, seed:'TEST-SEED' });
  const second = runAllocation({ applications, beds, seed:'TEST-SEED' });
  assert.equal(first.assignments.length, 3, 'mỗi giường phù hợp phải được dùng');
  assert.equal(first.unassigned.length, 1);
  assert.deepEqual(verifyHardConstraints(first.assignments), []);
  assert.deepEqual(
    first.assignments.map(item => [item.application.code, item.bed.code]),
    second.assignments.map(item => [item.application.code, item.bed.code]),
    'cùng dữ liệu, cùng seed → cùng kết quả'
  );
  assert.equal(first.trace.verified, true);
});

test('student cannot generate an allocation plan', async t => {
  const env = await setup();
  t.after(env.cleanup);
  seedAllocationDemoData(env.db);
  const student = await env.login('sv01@ktx.local','Sinhvien@123456');
  const r = await env.request('POST','/api/allocation-plans/generate',{ round_code:'DOT-ALGO-DEMO', seed:'X' },student);
  assert.equal(r.status,403);
});

test('manager generates a draft (no bed change) and confirms it atomically', TODO, async t => {
  const env = await setup();
  t.after(env.cleanup);
  seedAllocationDemoData(env.db);
  const manager = await env.login('canbo@ktx.local','Canbo@123456');
  const generated = await env.request('POST','/api/allocation-plans/generate',{ round_code:'DOT-ALGO-DEMO', seed:'API-TEST' },manager);
  assert.equal(generated.status,201,JSON.stringify(generated.data));
  const plan = generated.data.item;
  assert.equal(plan.status,'DU_KIEN');
  assert.ok(plan.assigned_count > 0);
  assert.equal(plan.assigned_count + plan.unassigned_count, plan.eligible_count, 'mọi hồ sơ hợp lệ đều có kết quả');
  assert.equal(env.db.prepare("SELECT COUNT(*) n FROM beds WHERE status='GIU_CHO'").get().n,0,'bản dự kiến chưa giữ giường');

  const confirmed = await env.request('POST',`/api/allocation-plans/${plan.code}/confirm`,{},manager);
  assert.equal(confirmed.status,200,JSON.stringify(confirmed.data));
  assert.equal(env.db.prepare("SELECT COUNT(*) n FROM beds WHERE status='GIU_CHO'").get().n, plan.assigned_count);
  assert.equal(env.db.prepare("SELECT COUNT(*) n FROM dorm_contracts WHERE status='CHO_NHAN_PHONG'").get().n, plan.assigned_count);
  assert.equal((await env.request('POST',`/api/allocation-plans/${plan.code}/confirm`,{},manager)).status,400);
});

test('confirming one draft cancels the other drafts of the round', TODO, async t => {
  const env = await setup();
  t.after(env.cleanup);
  seedAllocationDemoData(env.db);
  const manager = await env.login('canbo@ktx.local','Canbo@123456');
  const gen = seed => env.request('POST','/api/allocation-plans/generate',{ round_code:'DOT-ALGO-DEMO', seed },manager);
  const first = await gen('DRAFT-1');
  const second = await gen('DRAFT-2');
  assert.equal((await env.request('POST',`/api/allocation-plans/${second.data.item.code}/confirm`,{},manager)).status,200);
  assert.equal(env.db.prepare('SELECT status FROM allocation_plans WHERE code=?').get(first.data.item.code).status,'DA_HUY');
  assert.equal((await env.request('POST',`/api/allocation-plans/${first.data.item.code}/confirm`,{},manager)).status,400);
});

test('cancelling a contract that is awaiting check-in frees the bed', async t => {
  const env = await setup();
  t.after(env.cleanup);
  const managerId = env.db.prepare("SELECT id FROM accounts WHERE role='MANAGER'").get().id;
  const bedCode = env.db.prepare("SELECT code FROM beds WHERE status='TRONG' ORDER BY code LIMIT 1").get().code;
  env.db.prepare("UPDATE applications SET status='DAT' WHERE code='HS-DEMO-01'").run();
  env.db.prepare("UPDATE beds SET status='GIU_CHO' WHERE code=?").run(bedCode);
  env.db.prepare(`INSERT INTO dorm_contracts(code,application_code,student_code,bed_code,status,created_by,created_at)
    VALUES('HD-CANCEL','HS-DEMO-01','SV001',?,'CHO_NHAN_PHONG',?,?)`).run(bedCode,managerId,new Date().toISOString());
  const manager = await env.login('canbo@ktx.local','Canbo@123456');
  const student = await env.login('sv01@ktx.local','Sinhvien@123456');
  assert.equal((await env.request('POST','/api/contracts/HD-CANCEL/cancel',{reason:'Không đến nhận phòng'},student)).status,403);
  assert.equal((await env.request('POST','/api/contracts/HD-CANCEL/cancel',{},manager)).status,400,'phải có lý do');
  assert.equal((await env.request('POST','/api/contracts/HD-CANCEL/cancel',{reason:'Không đến nhận phòng'},manager)).status,200);
  assert.equal(env.db.prepare('SELECT status FROM beds WHERE code=?').get(bedCode).status,'TRONG');
  assert.equal(env.db.prepare("SELECT status FROM dorm_contracts WHERE code='HD-CANCEL'").get().status,'DA_HUY');
  assert.equal((await env.request('POST','/api/contracts/HD-CANCEL/cancel',{reason:'lặp'},manager)).status,409);
  // Giường đã trả có thể cấp hợp đồng mới (một hợp đồng đang hiệu lực mỗi giường).
  env.db.prepare(`INSERT INTO applications(code,student_code,round_code,room_type_code,preferred_building,evidence,submitted_at,status)
    VALUES('HS-NEW','SV003','DOT-DEMO','P6',NULL,NULL,?,'DAT')`).run(new Date().toISOString());
  env.db.prepare(`INSERT INTO dorm_contracts(code,application_code,student_code,bed_code,status,created_by,created_at)
    VALUES('HD-NEW','HS-NEW','SV003',?,'CHO_NHAN_PHONG',?,?)`).run(bedCode,managerId,new Date().toISOString());
  assert.equal(env.db.prepare("SELECT COUNT(*) n FROM dorm_contracts WHERE bed_code=?").get(bedCode).n,2);
});
