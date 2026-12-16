import test from 'node:test';
import assert from 'node:assert/strict';
import { balancedGreedy, checkFeasibility, planRooms, runAllocation, similarity, verifyHardConstraints } from '../server/src/allocation-engine.js';
import { loadAllocationInput } from '../server/src/allocation-data.js';
import { seedAllocationDemoData } from '../server/src/db.js';
import { setup } from './helpers.mjs';

function application(code, gender, roomType, hometown, faculty, cohort, trainingScore, submittedMinute = 0) {
  return {
    code, student_code:`SV-${code}`, round_code:'R', full_name:code, gender,
    room_type_code:roomType, province_code:hometown, hometown_province:hometown, school_code:faculty, cohort, training_score:trainingScore,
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

test('engine respects hard constraints and is reproducible with the same seed', () => {
  const applications = [
    application('HS01','NAM','P6','Hà Nội','CNTT','K70',90,1),
    application('HS02','NAM','P6','Hà Nội','CNTT','K70',86,2),
    application('HS04','NU','P6','Hải Phòng','Điện','K70',88,4)
  ];
  const beds = [bed('A-1','A-101','NAM','P6',1), bed('A-2','A-101','NAM','P6',2), bed('B-1','B-101','NU','P6',1)];
  const first = runAllocation({ applications, beds, seed:'TEST-SEED' });
  const second = runAllocation({ applications, beds, seed:'TEST-SEED' });
  assert.equal(first.assignments.length, 3, 'mỗi giường phù hợp phải được dùng');
  assert.deepEqual(verifyHardConstraints(first.assignments), []);
  assert.deepEqual(
    first.assignments.map(item => [item.application.code, item.bed.code]),
    second.assignments.map(item => [item.application.code, item.bed.code]),
    'cùng dữ liệu, cùng seed → cùng kết quả'
  );
  assert.equal(first.trace.verified, true);
});

const roomOf = (code, gender, free, { type = 'P6', occupied = 0, lend = 1 } = {}) => Array.from({length:free}, (_, i) =>
  ({ ...bed(`${code}-${occupied+i+1}`,code,gender,type,occupied+i+1), occupied_beds:occupied, capacity:occupied+free, can_lend:occupied ? 0 : lend }));
const many = (gender, count, type = 'P6') => Array.from({length:count}, (_, i) => application(`${gender}${type}${i}`,gender,type,'','','K70',null,i));

test('everyone gets a bed: an empty room is borrowed from the other gender only when needed', () => {
  const beds = [...roomOf('N-101','NAM',6), ...roomOf('N-102','NAM',6), ...roomOf('N-201','NAM',6), ...roomOf('F-101','NU',6)];
  const applications = [...many('NAM',11), ...many('NU',7)];
  const { assignments, trace } = runAllocation({ applications, beds, seed:'S' });
  assert.equal(assignments.length, 18);
  assert.deepEqual(trace.borrowed, [{ room_code:'N-201', room_type_code:'P6', from:'NAM', to:'NU' }]);
  for (const gender of ['NAM','NU']) {
    const rooms = new Set(assignments.filter(a => a.application.gender === gender).map(a => a.bed.room_code));
    const others = assignments.filter(a => a.application.gender !== gender).map(a => a.bed.room_code);
    assert.ok(others.every(code => !rooms.has(code)), 'không phòng nào lẫn nam nữ');
  }
  assert.deepEqual(trace.rooms.map(r => r.assigned_students).sort(), [3,4,5,6], 'chia đều, phòng không cần đầy');
  assert.deepEqual(runAllocation({ applications:[...many('NAM',11), ...many('NU',6)], beds, seed:'S' }).trace.borrowed, []);
});

test('rooms are swapped in both directions when maintenance beds make one-way lending insufficient', () => {
  // Nam có 6+5+5 (trống) + 2 = 18 chỗ cho 19 người; nữ có 6+6 + 1 cho 10. Phải đổi một phòng 6 lấy một phòng 5.
  const beds = [...roomOf('N-1','NAM',6), ...roomOf('N-2','NAM',5), ...roomOf('N-3','NAM',5), ...roomOf('N-4','NAM',2,{occupied:4}),
    ...roomOf('F-1','NU',6), ...roomOf('F-2','NU',6), ...roomOf('F-3','NU',1,{occupied:5})];
  const { assignments, trace } = runAllocation({ applications:[...many('NAM',19), ...many('NU',10)], beds, seed:'S' });
  assert.equal(assignments.length, 29);
  assert.deepEqual(trace.borrowed.map(x => x.to).sort(), ['NAM','NU']);
});

test('infeasible input is rejected with an explanation instead of creating a waiting list', () => {
  const beds = [...roomOf('N-101','NAM',6), ...roomOf('N-102','NAM',6,{lend:0}), ...roomOf('F-101','NU',6)];
  const check = (nam, nu, rooms = beds, quota = 100) => checkFeasibility([...many('NAM',nam), ...many('NU',nu)], rooms, quota);
  assert.deepEqual(check(6,12), []);
  assert.match(check(12,7)[0], /P6: 19 sinh viên \(12 nam, 7 nữ\), 18 giường trống; cần thêm ít nhất 1 phòng/);
  assert.match(check(6,7,[...roomOf('N-101','NAM',6), ...roomOf('N-102','NAM',6,{lend:0}), ...roomOf('F-101','NU',6)].map(b => ({...b,can_lend:0})))[0], /dùng chung/);
  assert.match(checkFeasibility(many('NU',3,'P8'), beds, 100)[0], /chưa có phòng nào/);
  assert.match(check(6,6,beds,10)[0], /chỉ tiêu còn 10/);
  assert.throws(() => runAllocation({ applications:[...many('NAM',12), ...many('NU',7)], beds }), /Không đủ chỗ/);
  // Phòng đã có người ở không bao giờ được mượn.
  assert.equal(check(0,7,[...roomOf('N-101','NAM',4,{occupied:2}), ...roomOf('F-101','NU',6)]).length, 1);
});

test('submission time and input order do not change the result', () => {
  const beds = [...roomOf('N-101','NAM',6), ...roomOf('N-102','NAM',6)];
  const people = Array.from({length:11}, (_, i) => application(`HS${i}`,'NAM','P6',`T${i%3}`,`F${i%4}`,'K70',null,i));
  const run = list => runAllocation({ applications:list, beds, seed:'S' }).assignments.map(a => `${a.application.code}:${a.bed.code}`).sort();
  assert.deepEqual(run(people), run([...people].reverse().map((a, i) => ({ ...a, submitted_at:`2026-01-${10+i}` }))));
});

test('similarity follows the proposal weights and drops criteria with missing data', () => {
  const a = { province_code:'40', commune_code:'X1', region_code:'BTB', school_code:'ORG07', program_code:'IT1', cohort:'K70' };
  const near = (x, y) => assert.ok(Math.abs(x - y) < 1e-9, `${x} ≠ ${y}`);
  near(similarity(a, a), 1);
  near(similarity(a, { ...a, province_code:'42', commune_code:'X2' }), 0.64); // khác tỉnh, khác xã, cùng vùng
  near(similarity(a, { ...a, program_code:'IT2', cohort:'K69' }), 0.64);
  near(similarity(a, { ...a, program_code:'IT-E10' }), 0.76);              // chương trình tiên tiến là ngành khác
  near(similarity(a, { ...a, program_code:null, cohort:'K69' }), 0.64 / 0.76); // bỏ ngành khỏi tử và mẫu
  near(similarity(a, {}), 0);
});

test('room sizes match the worked examples of the proposal (34 students, rooms of 6)', () => {
  const room = (code, free, occupied) => Array.from({length:free}, (_, i) =>
    ({ ...bed(`${code}-${i}`,code,'NAM','P6',occupied+i+1), occupied_beds:occupied, capacity:6 }));
  const sizes = rooms => rooms.map(r => r.size);
  const empty = Array.from({length:8}, (_, i) => room(`A-10${i}`,6,0)).flat();
  assert.deepEqual(sizes(planRooms(empty,34)), [6,6,6,6,5,5]);
  assert.deepEqual(sizes(planRooms([...empty, ...room('A-201',2,4), ...room('A-202',2,4)],34)), [2,2,6,6,6,6,6]);
  assert.deepEqual(planRooms([...room('A-201',4,2), ...room('A-202',1,5)],2).map(r => [r.code,r.size]),
    [['A-202',1],['A-201',1]], 'phòng ít giường trống nhất được lấp trước');
});

test('balanced greedy reproduces the hand-worked example of the proposal', () => {
  const matrix = [
    [0,.70,.65,0,.15,.35],[.70,0,.35,0,.15,.35],[.65,.35,0,.35,.50,0],
    [0,0,.35,0,.85,.65],[.15,.15,.50,.85,0,.50],[.35,.35,0,.65,.50,0]
  ];
  assert.deepEqual(balancedGreedy(matrix,['S1','S2','S3','S4','S5','S6'],[2,2,2]), [[4,3],[0,1],[2,5]]);
});

test('current residents attract similar newcomers and are never moved', () => {
  const person = (code, program) => ({ ...application(code,'NAM','P6','X','CNTT','K70',null), program_code:program });
  const bedsOf = (code, occupied, free) => Array.from({length:free}, (_, i) =>
    ({ ...bed(`${code}-${i}`,code,'NAM','P6',occupied+i+1), occupied_beds:occupied, capacity:6 }));
  const residents = [
    { room_code:'A-101', student_code:'R1', program_code:'KHMT' }, { room_code:'A-102', student_code:'R2', program_code:'Cơ điện tử' }
  ];
  const { assignments, trace } = runAllocation({
    applications:[person('1','Cơ điện tử'),person('2','KHMT'),person('3','Cơ điện tử'),person('4','KHMT')],
    beds:[...bedsOf('A-101',1,2), ...bedsOf('A-102',1,2)], residents, seed:'S' });
  for (const item of assignments) {
    assert.equal(item.bed.room_code, item.application.program_code === 'KHMT' ? 'A-101' : 'A-102');
  }
  assert.equal(trace.rooms[0].occupied_before, 1);
});

test('annealing never falls below greedy and reaches the exhaustive optimum on the demo round', async t => {
  const env = await setup();
  t.after(env.cleanup);
  seedAllocationDemoData(env.db);
  const round = env.db.prepare("SELECT * FROM registration_rounds WHERE code='DOT-ALGO-DEMO'").get();
  const input = loadAllocationInput(env.db, round);
  assert.deepEqual(Object.values(input.unmatched).flat(), []);
  assert.ok(input.eligible.every(a => a.program_code && a.school_code && a.region_code));
  assert.deepEqual(checkFeasibility(input.eligible, input.beds, input.remainingQuota), []);
  const students = input.eligible.filter(a => a.gender === 'NU' && a.room_type_code === 'P6');
  const score = list => {
    let sum = 0;
    for (let i = 0; i < 6; i += 1) for (let j = i + 1; j < 6; j += 1) sum += similarity(list[i],list[j]);
    return sum / 15;
  };
  let optimum = 0;
  for (let mask = 0; mask < 2 ** 11; mask += 1) { // người thứ 12 luôn ở phòng 2 → không đếm trùng
    const first = students.filter((_,i) => mask >> i & 1);
    if (first.length === 6) optimum = Math.max(optimum, (score(first) + score(students.filter((_,i) => !(mask >> i & 1)))) / 2);
  }
  for (const seed of ['A','B','C']) {
    const { segments } = runAllocation({ ...input, applications:input.eligible, seed }).trace;
    assert.ok(segments.every(s => s.best_score >= s.greedy_score - 1e-9));
    assert.ok(Math.abs(segments.find(s => s.key === 'NU::P6').best_score - optimum) < 1e-9, `seed ${seed}`);
  }
});

test('annealing still improves on greedy when a group has many rooms', () => {
  const applications = Array.from({length:80}, (_, i) => ({
    ...application(`HS${i}`,'NAM','P8',`T${(i*37)%34}`,`F${(i*17)%12}`,`K${68+(i*7)%4}`,null,i), program_code:`P${(i*29)%48}` }));
  const beds = Array.from({length:80}, (_, i) =>
    ({ ...bed(`A-${i}`,`A-1${String(Math.floor(i/8)).padStart(2,'0')}`,'NAM','P8',i%8+1), capacity:8 }));
  const [segment] = runAllocation({ applications, beds, seed:'S' }).trace.segments;
  assert.ok(segment.best_score > segment.greedy_score + 0.005, `${segment.greedy_score} → ${segment.best_score}`);
});

test('early stopping does not cut annealing off while it is still hot', () => {
  // Nhóm đông, Greedy đã khá tốt: nếu đếm K ngay từ đầu, nhiều lần chạy dừng trước khi vượt được Greedy.
  let state = 7;
  const pick = n => Math.floor((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648 * n);
  const applications = Array.from({length:220}, (_, i) => {
    const faculty = pick(6);
    return { ...application(`HS${String(i).padStart(3,'0')}`,'NAM','P10',`T${pick(12)}`,`F${faculty}`,`K${68+pick(4)}`,null,0), program_code:`P${faculty}${pick(3)}` };
  });
  const beds = Array.from({length:22}, (_, r) => roomOf(`N-${100+r}`,'NAM',10,{type:'P10'})).flat();
  const [segment] = runAllocation({ applications, beds, seed:'S' }).trace.segments;
  const wasted = segment.starts.filter(run => run.score <= run.initial_score + 1e-9).length;
  assert.equal(wasted, 0, `${wasted}/${segment.starts.length} lần chạy không hơn Greedy`);
});

test('loader resolves old text values to codes and skips students already living in under another round', async t => {
  const env = await setup();
  t.after(env.cleanup);
  seedAllocationDemoData(env.db);
  const { db } = env;
  const manager = db.prepare("SELECT id FROM accounts WHERE role='MANAGER'").get().id;
  db.prepare("UPDATE students SET province_code=NULL, hometown_province='tỉnh Hà Nam', school_code=NULL, faculty='Cơ khí', program_code=NULL, program=NULL WHERE code='ALG002'").run();
  db.prepare("UPDATE students SET province_code=NULL, hometown_province='Không rõ', school_code=NULL, program_code=NULL, program='khoa học MÁY tính' WHERE code='ALG003'").run();
  db.exec(`INSERT INTO registration_rounds(code,title,semester,academic_year,opens_at,closes_at,quota,allowed_group,status)
      VALUES('R-OLD','Đợt cũ',1,'2025-2026','2025-01-01','2025-01-02',5,'TAT_CA','DA_DONG');
    INSERT INTO applications(code,student_code,round_code,room_type_code,submitted_at,status)
      VALUES('HS-OLD','ALG001','R-OLD','P8','2025-01-01','DAT')`);
  db.prepare(`INSERT INTO dorm_contracts(code,application_code,student_code,bed_code,status,created_by,created_at)
    VALUES('HD-OLD','HS-OLD','ALG001','B9-102-1','CON_HIEU_LUC',?,'2025-01-01')`).run(manager);
  db.exec("UPDATE beds SET status='DANG_O' WHERE code='B9-102-1'");
  const input = loadAllocationInput(db, db.prepare("SELECT * FROM registration_rounds WHERE code='DOT-ALGO-DEMO'").get());
  const find = code => input.eligible.find(a => a.student_code === code);
  assert.equal(find('ALG001'), undefined);
  assert.deepEqual([find('ALG002').province_code, find('ALG002').region_code, find('ALG002').school_code], ['37','DBSH','ORG06']);
  assert.equal(find('ALG003').province_code, null);
  assert.deepEqual([find('ALG003').program_code, find('ALG003').school_code], ['IT1','ORG07'], 'trường suy ra từ ngành');
  assert.deepEqual(input.unmatched['tỉnh'], ['Không rõ']);
  assert.deepEqual(input.residents.map(r => [r.room_code, r.student_code]), [['B9-102','ALG001']]);
  const session = await env.login('canbo@ktx.local','Canbo@123456');
  const plan = await env.request('POST','/api/allocation-plans/generate',{ round_code:'DOT-ALGO-DEMO', seed:'X' },session);
  assert.equal((await env.request('POST',`/api/allocation-plans/${plan.data.item.code}/confirm`,{},session)).status, 200);
});

test('student cannot generate an allocation plan', async t => {
  const env = await setup();
  t.after(env.cleanup);
  seedAllocationDemoData(env.db);
  const student = await env.login('sv01@ktx.local','Sinhvien@123456');
  const r = await env.request('POST','/api/allocation-plans/generate',{ round_code:'DOT-ALGO-DEMO', seed:'X' },student);
  assert.equal(r.status,403);
});

test('manager generates a draft (no bed change) and confirms it atomically', async t => {
  const env = await setup();
  t.after(env.cleanup);
  seedAllocationDemoData(env.db);
  const manager = await env.login('canbo@ktx.local','Canbo@123456');
  const generated = await env.request('POST','/api/allocation-plans/generate',{ round_code:'DOT-ALGO-DEMO', seed:'API-TEST' },manager);
  assert.equal(generated.status,201,JSON.stringify(generated.data));
  const plan = generated.data.item;
  assert.equal(plan.status,'DU_KIEN');
  assert.ok(plan.assigned_count > 0);
  assert.equal(plan.assigned_count, 98, 'mọi hồ sơ Đạt đều có giường');
  assert.equal(plan.unassigned_count, 0);
  assert.equal(env.db.prepare("SELECT COUNT(*) n FROM beds WHERE status='GIU_CHO'").get().n,0,'bản dự kiến chưa giữ giường');

  const confirmed = await env.request('POST',`/api/allocation-plans/${plan.code}/confirm`,{},manager);
  assert.equal(confirmed.status,200,JSON.stringify(confirmed.data));
  assert.equal(env.db.prepare("SELECT COUNT(*) n FROM beds WHERE status='GIU_CHO'").get().n, plan.assigned_count);
  assert.equal(env.db.prepare("SELECT COUNT(*) n FROM dorm_contracts WHERE status='CHO_NHAN_PHONG'").get().n, plan.assigned_count);
  assert.equal((await env.request('POST',`/api/allocation-plans/${plan.code}/confirm`,{},manager)).status,400);
});

test('confirming one draft cancels the other drafts of the round', async t => {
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

test('API borrows an empty room, confirms it, then treats it as a room of the new gender', async t => {
  const env = await setup();
  t.after(env.cleanup);
  seedAllocationDemoData(env.db);
  const manager = await env.login('canbo@ktx.local','Canbo@123456');
  // Đóng một phòng P6 nữ: 12 nữ còn 6 giường, phải mượn một phòng P6 trống bên nam (14 nam cần 3 phòng).
  env.db.exec("UPDATE rooms SET status='BAO_TRI' WHERE code='B9-101'");
  const generate = () => env.request('POST','/api/allocation-plans/generate',{ round_code:'DOT-ALGO-DEMO', seed:'M' },manager);
  let r = await generate();
  assert.equal(r.status, 409);
  assert.match(r.data.error, /P6: 26 sinh viên \(14 nam, 12 nữ\), 24 giường trống; cần thêm ít nhất 1 phòng/);
  assert.equal(env.db.prepare('SELECT COUNT(*) n FROM allocation_plans').get().n, 0, 'không lưu phương án dở dang');
  assert.equal((await env.request('GET','/api/fifo/DOT-ALGO-DEMO',undefined,manager)).data.ready_to_run, false);

  assert.equal((await env.request('POST','/api/rooms',{code:'B5-103',building_code:'B5',room_type_code:'P6',floor:1},manager)).status, 201);
  for (let n = 1; n <= 6; n += 1) await env.request('POST','/api/beds',{code:`B5-103-${n}`,room_code:'B5-103',bed_number:n},manager);
  r = await generate();
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const [borrowed] = r.data.item.trace.borrowed;
  assert.equal(borrowed.to, 'NU');
  assert.equal((await env.request('POST',`/api/allocation-plans/${r.data.item.code}/confirm`,{},manager)).status, 200);
  const room = (await env.request('GET','/api/rooms',undefined,manager)).data.items.find(x => x.code === borrowed.room_code);
  assert.deepEqual([room.gender_policy, room.current_gender], ['NAM','NU']);
  assert.equal((await env.request('PUT',`/api/rooms/${room.code}`,{is_shared:0},manager)).status, 400);
  assert.equal(env.db.prepare(`SELECT COUNT(*) n FROM (SELECT be.room_code FROM dorm_contracts c JOIN beds be ON be.code=c.bed_code
    JOIN students s ON s.code=c.student_code GROUP BY be.room_code HAVING COUNT(DISTINCT s.gender)>1)`).get().n, 0);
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
