/**
 * Kịch bản kiểm thử thuật toán phân phòng.
 * Mỗi kịch bản: id, nhóm, tên, dữ liệu vào, kết quả mong đợi (viết trước) và run() trả về kết quả thực tế.
 * run() dùng assert: sai mong đợi thì ném lỗi và kịch bản KHÔNG ĐẠT.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_WEIGHTS, balancedGreedy, checkFeasibility, evaluatePlan, runAllocation, similarity } from '../../server/src/allocation-engine.js';
import { loadAllocationInput } from '../../server/src/allocation-data.js';
import { seedAllocationDemoData } from '../../server/src/db.js';
import { ROUND, auditPlan, buildDatabase, readDataset } from '../../experiments/lib.mjs';
import { setup } from '../helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-6, `${message ?? ''} thực tế ${actual}, mong đợi ${expected}`);
const so = (value, digits = 4) => value.toFixed(digits).replace('.', ',');

// ---------------------------------------------------------------- Dữ liệu nhỏ
const PROFILE = { province_code: '40', commune_code: 'X1', region_code: 'BTB', school_code: 'ORG07', program_code: 'IT1', cohort: 'K70' };
/** count sinh viên có cùng hồ sơ, mã tăng dần theo prefix. */
const people = (prefix, gender, count, profile = {}, type = 'P6') => Array.from({ length: count }, (_, i) => {
  const code = `${prefix}${String(i + 1).padStart(2, '0')}`;
  return { ...PROFILE, ...profile, code: `HS-${code}`, student_code: code, gender, room_type_code: type };
});
/** Một phòng: capacity giường, occupied người đang ở, broken giường bảo trì. */
const room = (code, gender, { type = 'P6', capacity = Number(type.slice(1)), occupied = 0, broken = 0, shared = true } = {}) =>
  Array.from({ length: capacity - occupied - broken }, (_, i) => ({
    code: `${code}-${occupied + i + 1}`, room_code: code, bed_number: occupied + i + 1, status: 'TRONG', room_type_code: type,
    gender_policy: gender, can_lend: shared && !occupied ? 1 : 0, occupied_beds: occupied, capacity, floor: 1, building_code: code.split('-')[0]
  }));

/** Kiểm tra độc lập: ai cũng có đúng một giường có thật, đúng loại, không phòng nào lẫn giới tính. */
function checkPlan(result, applications, beds) {
  const real = new Map(beds.map(b => [b.code, b]));
  assert.equal(new Set(result.assignments.map(a => a.application.student_code)).size, applications.length, 'có sinh viên chưa được xếp');
  assert.equal(result.assignments.length, applications.length, 'có sinh viên được xếp hai lần');
  assert.equal(new Set(result.assignments.map(a => a.bed.code)).size, applications.length, 'có giường dùng hai lần');
  const genders = new Map(beds.filter(b => b.occupied_beds).map(b => [b.room_code, b.gender_policy]));
  for (const { application, bed } of result.assignments) {
    const original = real.get(bed.code);
    assert.ok(original, `giường ${bed.code} không có trong dữ liệu`);
    assert.equal(original.room_type_code, application.room_type_code, 'sai loại phòng');
    const gender = genders.get(original.room_code) ?? application.gender;
    assert.equal(application.gender, gender, `phòng ${original.room_code} lẫn nam nữ`);
    genders.set(original.room_code, gender);
  }
}
function solve(applications, beds, options = {}) {
  const result = runAllocation({ applications, beds, seed: 'KICH-BAN', ...options });
  checkPlan(result, applications, beds);
  return result;
}
const sizes = result => result.trace.rooms.map(r => r.assigned_students).sort((a, b) => b - a);
const roomOf = (result, studentCode) => result.assignments.find(a => a.application.student_code === studentCode).bed.room_code;
const layout = result => result.assignments.map(a => `${a.application.student_code}:${a.bed.code}`).sort().join();

/** Số ngẫu nhiên tất định để kịch bản nào cũng chạy lại được. */
function dice(seed) {
  let state = seed;
  return n => { state = (state * 1103515245 + 12345) % 2147483648; return Math.floor(state / 2147483648 * n); };
}

// ---------------------------------------------------------------- CSDL và API
const DEMO = 'DOT-ALGO-DEMO';
async function withSystem(action) {
  const env = await setup();
  try {
    seedAllocationDemoData(env.db);
    const manager = await env.login('canbo@ktx.local', 'Canbo@123456');
    const api = (method, route, body, session = manager) => env.request(method, route, body, session);
    return await action({ db: env.db, api, login: env.login, request: env.request,
      generate: (seed = 'KB', round_code = DEMO) => api('POST', '/api/allocation-plans/generate', { round_code, seed }),
      confirm: code => api('POST', `/api/allocation-plans/${code}/confirm`, {}),
      count: (sql, ...args) => env.db.prepare(`SELECT COUNT(*) n FROM ${sql}`).get(...args).n });
  } finally { await env.cleanup(); }
}
const created = response => { assert.equal(response.status, 201, JSON.stringify(response.data)); return response.data.item; };

async function largeScale(name, total) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ktx-kb-'));
  const db = buildDatabase(path.join(directory, 'x.sqlite'), readDataset(path.join(ROOT, 'experiments/data', name)));
  try {
    const input = loadAllocationInput(db, db.prepare('SELECT * FROM registration_rounds WHERE code=?').get(ROUND));
    const started = performance.now();
    const result = runAllocation({ ...input, applications: input.eligible, seed: 'KTX-2026' });
    const seconds = (performance.now() - started) / 1000;
    checkPlan(result, input.eligible, input.beds);
    assert.equal(result.assignments.length, total);
    assert.ok(seconds < 5, `mất ${seconds} giây`);
    return `${result.assignments.length}/${total} người, 0 vi phạm, F = ${so(result.score.planScore)}, ${so(seconds, 2)} giây`;
  } finally { db.close(); fs.rmSync(directory, { recursive: true, force: true }); }
}

/** Cho ALG001 (nữ) đang ở giường B9-102-1 theo một đợt cũ. */
const occupyOldRoom = db => db.exec(`INSERT INTO registration_rounds(code,title,semester,academic_year,opens_at,closes_at,quota,allowed_group,status)
    VALUES('R-CU','Đợt cũ',1,'2025-2026','2025-01-01','2025-01-02',5,'TAT_CA','DA_DONG');
  INSERT INTO applications(code,student_code,round_code,room_type_code,submitted_at,status) VALUES('HS-CU','ALG001','R-CU','P8','2025-01-01','DAT');
  INSERT INTO dorm_contracts(code,application_code,student_code,bed_code,status,created_by,created_at)
    SELECT 'HD-CU','HS-CU','ALG001','B9-102-1','CON_HIEU_LUC',id,'2025-01-01' FROM accounts WHERE role='MANAGER';
  UPDATE beds SET status='DANG_O' WHERE code='B9-102-1'`);
/** Tạo sẵn một phương án dự kiến của đợt demo để thử chuyển phòng. */
const withBoard = (action, prepare = () => {}) => withSystem(async system => {
  prepare(system.db);
  const { db, api, generate } = system;
  const { code } = created(await generate());
  const plan = () => ({ code, details: db.prepare(`SELECT d.*, a.student_code, a.room_type_code, s.gender FROM allocation_details d JOIN applications a ON a.code=d.application_code
    JOIN students s ON s.code=a.student_code WHERE d.plan_code=? ORDER BY a.code`).all(code), ...db.prepare('SELECT * FROM allocation_plans WHERE code=?').get(code) });
  const move = body => api('POST', `/api/allocation-plans/${code}/move`, body);
  return action({ ...system, plan, move,
    pick: (p, test) => p.details.find(test),
    freeRoom: (p, gender, type) => db.prepare(`SELECT r.code, t.capacity c FROM rooms r JOIN room_types t ON t.code=r.room_type_code WHERE t.code=?`).all(type)
      .find(r => { const list = p.details.filter(x => x.room_code === r.code); return list.length && list.length < r.c && list[0].gender === gender; }).code,
    /** Phải bị từ chối với lý do khớp pattern và không thay đổi gì. */
    refused: async (body, pattern) => {
      const before = JSON.stringify(plan()), r = await move(body);
      assert.equal(r.status, 409, `đáng lẽ bị từ chối: ${JSON.stringify(r.data).slice(0, 200)}`);
      assert.match(r.data.error, pattern);
      assert.equal(JSON.stringify(plan()), before, 'phương án bị thay đổi');
      return r.data.error;
    } });
});
/** Điểm đã lưu phải khớp với khi chấm lại toàn bộ từ đầu. */
function checkScores(db, plan) {
  const input = loadAllocationInput(db, db.prepare('SELECT * FROM registration_rounds WHERE code=?').get(DEMO));
  const assignments = plan.details.map(x => ({ application: input.eligible.find(a => a.code === x.application_code), bed: input.beds.find(b => b.code === x.bed_code) }));
  const again = evaluatePlan({ assignments, beds: input.beds, residents: input.residents, weights: JSON.parse(plan.config_json).weights });
  near(plan.plan_score, again.score.planScore, 'điểm phương án');
  again.assignments.forEach((x, i) => assert.ok(Math.abs((x.compatibilityScore ?? -1) - (plan.details[i].compatibility_score ?? -1)) < 1e-6, 'điểm cá nhân'));
}

// ================================================================ KỊCH BẢN
export const GROUPS = {
  A: 'Xếp đủ chỗ và chia đều',
  B: 'Giới tính và phòng trống dùng chung',
  C: 'Không đủ chỗ',
  D: 'Phòng đã có người ở',
  E: 'Độ tương đồng và tối ưu',
  F: 'Tính ổn định',
  G: 'Chạy trên CSDL và API thật',
  H: 'Quy mô lớn và ngẫu nhiên',
  I: 'Chuyển phòng thủ công (kéo thả)',
  J: 'Trọng số tùy chỉnh trước khi tạo phương án'
};

export const SCENARIOS = [
  // ---------------------------------------------------------------- A
  { id: 'A1', title: 'Vừa khít số giường',
    input: '12 nam đăng ký P6; 2 phòng P6 nam trống (12 giường)',
    expected: 'Xếp đủ 12 người, mỗi phòng 6',
    run() {
      const r = solve(people('SV', 'NAM', 12), [...room('M-101', 'NAM'), ...room('M-102', 'NAM')]);
      assert.deepEqual(sizes(r), [6, 6]);
      return `12/12 người, các phòng: ${sizes(r).join(', ')}`;
    } },
  { id: 'A2', title: 'Phòng không cần đầy, chỉ thiếu 1 chỗ',
    input: '11 nam đăng ký P6; 2 phòng P6 nam trống (12 giường)',
    expected: 'Xếp đủ 11 người: một phòng 6, một phòng 5',
    run() {
      const r = solve(people('SV', 'NAM', 11), [...room('M-101', 'NAM'), ...room('M-102', 'NAM')]);
      assert.deepEqual(sizes(r), [6, 5]);
      return `11/11 người, các phòng: ${sizes(r).join(', ')}`;
    } },
  { id: 'A3', title: 'Ví dụ trong proposal: 34 sinh viên, phòng 6 người',
    input: '34 nam đăng ký P6; 8 phòng P6 nam trống',
    expected: 'Mở đúng 6 phòng (ít nhất có thể), chia 6, 6, 6, 6, 5, 5; còn 2 phòng không mở',
    run() {
      const r = solve(people('SV', 'NAM', 34), Array.from({ length: 8 }, (_, i) => room(`M-10${i + 1}`, 'NAM')).flat());
      assert.deepEqual(sizes(r), [6, 6, 6, 6, 5, 5]);
      assert.equal(r.trace.summary.empty_rooms, 2);
      return `34/34 người, các phòng: ${sizes(r).join(', ')}; ${r.trace.summary.empty_rooms} phòng không mở`;
    } },
  { id: 'A4', title: 'Không để ai ở một mình khi có thể chia lại',
    input: '7 nam đăng ký P6; 3 phòng P6 nam trống',
    expected: 'Chia 4 và 3, không phải 6 và 1',
    run() {
      const r = solve(people('SV', 'NAM', 7), [...room('M-101', 'NAM'), ...room('M-102', 'NAM'), ...room('M-103', 'NAM')]);
      assert.deepEqual(sizes(r), [4, 3]);
      return `7/7 người, các phòng: ${sizes(r).join(', ')}`;
    } },
  { id: 'A5', title: 'Chỉ có một sinh viên',
    input: '1 nữ đăng ký P8; 1 phòng P8 nữ trống',
    expected: 'Vẫn được xếp, thuật toán không lỗi khi phòng không có cặp nào để chấm điểm',
    run() {
      const r = solve(people('SV', 'NU', 1, {}, 'P8'), room('F-101', 'NU', { type: 'P8' }));
      assert.equal(r.assignments[0].compatibilityScore, null);
      assert.ok(Number.isFinite(r.score.planScore));
      return `1/1 người, giường ${r.assignments[0].bed.code}, điểm cá nhân để trống`;
    } },
  { id: 'A6', title: 'Đủ cả ba loại phòng, cả nam và nữ',
    input: 'Mỗi giới 5 người P6, 7 người P8, 9 người P10; mỗi nhóm có 1 phòng',
    expected: 'Xếp đủ 42 người, ai cũng đúng loại phòng đã đăng ký',
    run() {
      const applications = [], beds = [];
      for (const g of ['NAM', 'NU']) for (const [type, n] of [['P6', 5], ['P8', 7], ['P10', 9]]) {
        applications.push(...people(`${g}${type}-`, g, n, {}, type));
        beds.push(...room(`${g}-${type}`, g, { type }));
      }
      const r = solve(applications, beds);
      assert.equal(r.trace.segments.length, 6);
      return `${r.assignments.length}/42 người, 6 nhóm, đúng loại phòng 100%`;
    } },

  // ---------------------------------------------------------------- B
  { id: 'B1', title: 'Đủ phòng thì nam ở tòa nam, nữ ở tòa nữ',
    input: '6 nam, 6 nữ đăng ký P6; 2 phòng ở tòa nam, 2 phòng ở tòa nữ, đều dùng chung',
    expected: 'Không phòng nào đổi giới',
    run() {
      const r = solve([...people('NAM', 'NAM', 6), ...people('NU', 'NU', 6)],
        [...room('M-101', 'NAM'), ...room('M-102', 'NAM'), ...room('F-101', 'NU'), ...room('F-102', 'NU')]);
      assert.deepEqual(r.trace.borrowed, []);
      return `12/12 người, ${r.trace.borrowed.length} phòng đổi giới`;
    } },
  { id: 'B2', title: 'Nữ thiếu phòng, mượn phòng trống ở tòa nam',
    input: '6 nam, 8 nữ đăng ký P6; 3 phòng ở tòa nam, 1 phòng ở tòa nữ',
    expected: 'Mượn đúng 1 phòng nam cho nữ; xếp đủ 14 người; không phòng nào lẫn nam nữ',
    run() {
      const r = solve([...people('NAM', 'NAM', 6), ...people('NU', 'NU', 8)],
        [...room('M-101', 'NAM'), ...room('M-102', 'NAM'), ...room('M-103', 'NAM'), ...room('F-101', 'NU')]);
      assert.deepEqual(r.trace.borrowed.map(b => b.to), ['NU']);
      return `14/14 người, mượn ${r.trace.borrowed[0].room_code} cho nữ`;
    } },
  { id: 'B3', title: 'Phải đổi chéo phòng vì có giường bảo trì',
    input: '12 nam, 5 nữ đăng ký P6; tòa nam có phòng 6 và phòng 5 giường dùng được; tòa nữ có một phòng 6 giường',
    expected: 'Nam nhận phòng 6 giường của tòa nữ, nữ nhận phòng 5 giường của tòa nam; xếp đủ 17 người',
    run() {
      const r = solve([...people('NAM', 'NAM', 12), ...people('NU', 'NU', 5)],
        [...room('M-101', 'NAM'), ...room('M-102', 'NAM', { broken: 1 }), ...room('F-101', 'NU')]);
      assert.deepEqual(r.trace.borrowed.map(b => `${b.room_code}→${b.to}`).sort(), ['F-101→NAM', 'M-102→NU']);
      return `17/17 người, đổi ${r.trace.borrowed.map(b => `${b.room_code} sang ${b.to === 'NU' ? 'nữ' : 'nam'}`).sort().join(', ')}`;
    } },
  { id: 'B4', title: 'Không mượn phòng đã có người ở',
    input: '7 nữ đăng ký P6; tòa nữ 1 phòng trống; tòa nam 1 phòng đang có 2 nam (còn 4 giường)',
    expected: 'Từ chối, vì phòng còn giường nhưng đã có nam ở',
    run() {
      const problems = checkFeasibility(people('NU', 'NU', 7), [...room('F-101', 'NU'), ...room('M-101', 'NAM', { occupied: 2 })], 100);
      assert.equal(problems.length, 1);
      return problems[0];
    } },
  { id: 'B5', title: 'Không mượn phòng bị khóa theo giới tính của tòa',
    input: '7 nữ đăng ký P6; tòa nữ 1 phòng trống; tòa nam 1 phòng trống đặt "Chỉ theo giới tính của tòa"',
    expected: 'Từ chối và gợi ý bật "dùng chung"',
    run() {
      const problems = checkFeasibility(people('NU', 'NU', 7), [...room('F-101', 'NU'), ...room('M-101', 'NAM', { shared: false })], 100);
      assert.match(problems[0], /dùng chung/);
      return problems[0];
    } },

  // ---------------------------------------------------------------- C
  { id: 'C1', title: 'Tổng số giường ít hơn số sinh viên',
    input: '13 nam đăng ký P6; 2 phòng P6 (12 giường)',
    expected: 'Từ chối toàn bộ, báo cần thêm ít nhất 1 phòng; không xếp dở dang',
    run() {
      const applications = people('SV', 'NAM', 13), beds = [...room('M-101', 'NAM'), ...room('M-102', 'NAM')];
      const problems = checkFeasibility(applications, beds, 100);
      assert.match(problems[0], /cần thêm ít nhất 1 phòng/);
      assert.throws(() => runAllocation({ applications, beds }), /Không đủ chỗ/);
      return problems[0];
    } },
  { id: 'C2', title: 'Đủ tổng giường nhưng không chia được phòng riêng cho nam và nữ',
    input: '7 nam, 5 nữ đăng ký P6; 2 phòng trống (12 giường)',
    expected: 'Từ chối: nam cần 2 phòng, nữ cần 1 phòng, tổng 3 phòng',
    run() {
      const problems = checkFeasibility([...people('NAM', 'NAM', 7), ...people('NU', 'NU', 5)], [...room('M-101', 'NAM'), ...room('F-101', 'NU')], 100);
      assert.match(problems[0], /cần thêm ít nhất 1 phòng/);
      return problems[0];
    } },
  { id: 'C3', title: 'Không tự đổi loại phòng của sinh viên',
    input: '7 nam đăng ký P6; 1 phòng P6 và 3 phòng P8 trống',
    expected: 'Từ chối vì thiếu P6, dù P8 còn thừa',
    run() {
      const beds = [...room('M-101', 'NAM'), ...['201', '202', '203'].flatMap(n => room(`M-${n}`, 'NAM', { type: 'P8' }))];
      const problems = checkFeasibility(people('SV', 'NAM', 7), beds, 100);
      assert.match(problems[0], /Phòng P6/);
      return problems[0];
    } },
  { id: 'C4', title: 'Hồ sơ Đạt vượt chỉ tiêu của đợt',
    input: '10 nam đăng ký P6, đủ giường; chỉ tiêu còn 8',
    expected: 'Từ chối, yêu cầu lọc lại hồ sơ; không tự loại ai',
    run() {
      const problems = checkFeasibility(people('SV', 'NAM', 10), [...room('M-101', 'NAM'), ...room('M-102', 'NAM')], 8);
      assert.match(problems[0], /chỉ tiêu còn 8/);
      return problems[0];
    } },

  // ---------------------------------------------------------------- D
  { id: 'D1', title: 'Lấp phòng dở dang trước khi mở phòng mới',
    input: '4 nam đăng ký P6; phòng M-101 có 4 người, M-102 có 4 người (còn 2 + 2 giường); 2 phòng trống',
    expected: 'Dùng hết 4 giường ở hai phòng dở dang, không mở phòng mới',
    run() {
      const r = solve(people('SV', 'NAM', 4), [...room('M-101', 'NAM', { occupied: 4 }), ...room('M-102', 'NAM', { occupied: 4 }), ...room('M-201', 'NAM'), ...room('M-202', 'NAM')]);
      assert.deepEqual(r.trace.rooms.map(x => x.room_code).sort(), ['M-101', 'M-102']);
      return `4/4 người vào ${r.trace.rooms.map(x => x.room_code).sort().join(', ')}; mở 0 phòng mới`;
    } },
  { id: 'D2', title: 'Phòng còn ít giường nhất được lấp trước',
    input: '2 nam đăng ký P6; M-101 còn 4 giường, M-102 còn 1 giường',
    expected: 'M-102 nhận 1 người (đầy), M-101 nhận 1 người',
    run() {
      const r = solve(people('SV', 'NAM', 2), [...room('M-101', 'NAM', { occupied: 2 }), ...room('M-102', 'NAM', { occupied: 5 })]);
      const got = Object.fromEntries(r.trace.rooms.map(x => [x.room_code, x.assigned_students]));
      assert.deepEqual(got, { 'M-101': 1, 'M-102': 1 });
      return `M-102: ${got['M-102']} người, M-101: ${got['M-101']} người`;
    } },
  { id: 'D3', title: 'Người mới được ghép với người đang ở giống mình',
    input: 'M-101 có 1 sinh viên Cơ khí, M-102 có 1 sinh viên CNTT, mỗi phòng còn 2 giường; người mới: 2 CNTT, 2 Cơ khí',
    expected: '2 người CNTT vào M-102, 2 người Cơ khí vào M-101; người đang ở không bị chuyển',
    run() {
      const mech = { school_code: 'ORG06', program_code: 'ME1' };
      const beds = ['M-101', 'M-102'].flatMap(code => room(code, 'NAM', { capacity: 3, occupied: 1 }));
      const r = solve([...people('IT', 'NAM', 2), ...people('ME', 'NAM', 2, mech)], beds,
        { residents: [{ ...PROFILE, ...mech, student_code: 'CU1', room_code: 'M-101' }, { ...PROFILE, student_code: 'CU2', room_code: 'M-102' }] });
      assert.deepEqual(['IT01', 'IT02', 'ME01', 'ME02'].map(c => roomOf(r, c)), ['M-102', 'M-102', 'M-101', 'M-101']);
      assert.ok(r.assignments.every(a => !a.application.student_code.startsWith('CU')));
      return 'IT01, IT02 → M-102; ME01, ME02 → M-101';
    } },

  // ---------------------------------------------------------------- E
  { id: 'E1', title: 'Tính tay độ tương đồng của một cặp',
    input: 'Cùng tỉnh, cùng xã, cùng vùng, cùng trường, cùng khóa; khác ngành',
    expected: 'Sim = 0,28 + 0,08 + 0,12 + 0,16 + 0,12 = 0,76',
    run() {
      const value = similarity(PROFILE, { ...PROFILE, program_code: 'IT2' });
      near(value, 0.76);
      return `Sim = ${so(value, 2)}`;
    } },
  { id: 'E2', title: 'Thiếu dữ liệu thì bỏ tiêu chí đó, không trừ điểm',
    input: 'Giống E1 nhưng một người chưa có ngành, và hai người khác khóa',
    expected: 'Sim = (0,28 + 0,08 + 0,12 + 0,16) / 0,76 = 0,8421',
    run() {
      const value = similarity(PROFILE, { ...PROFILE, program_code: null, cohort: 'K69' });
      near(value, 0.64 / 0.76);
      return `Sim = ${so(value)}`;
    } },
  { id: 'E3', title: 'Chương trình chuẩn và tiên tiến là hai ngành khác nhau',
    input: 'Hai sinh viên giống hệt nhau, một người ME1, một người ME-E1',
    expected: 'Mất điểm ngành: Sim = 0,76',
    run() {
      const a = { ...PROFILE, school_code: 'ORG06', program_code: 'ME1' }, value = similarity(a, { ...a, program_code: 'ME-E1' });
      near(value, 0.76);
      return `Sim = ${so(value, 2)}`;
    } },
  { id: 'E4', title: 'Tách đúng hai nhóm khác hẳn nhau',
    input: '4 sinh viên Nghệ An – IT1 – K70 và 4 sinh viên Cà Mau – ME1 – K68, xen kẽ mã; 2 phòng P6',
    expected: 'Mỗi nhóm một phòng, SimScore = 1, F = 1',
    run() {
      const other = { province_code: '96', commune_code: 'X2', region_code: 'DBSCL', school_code: 'ORG06', program_code: 'ME1', cohort: 'K68' };
      const applications = people('SV', 'NAM', 8).map((a, i) => (i % 2 ? { ...a, ...other } : a));
      const r = solve(applications, [...room('M-101', 'NAM'), ...room('M-102', 'NAM')]);
      near(r.score.planScore, 1);
      for (const x of r.trace.rooms) near(x.room_similarity_score, 1);
      return `2 phòng thuần nhất, SimScore = ${so(r.score.compatScore, 2)}, F = ${so(r.score.planScore, 2)}`;
    } },
  { id: 'E5', title: 'Tính tay hàm F khi hai phòng không đều',
    input: '11 sinh viên giống hệt nhau; 2 phòng P6 → 6 và 5 người',
    expected: 'Var(1; 5/6) = 1/144; F = 1 − 0,5 × 1/144 = 0,9965',
    run() {
      const r = solve(people('SV', 'NAM', 11), [...room('M-101', 'NAM'), ...room('M-102', 'NAM')]);
      near(r.score.planScore, 1 - 0.5 / 144);
      return `SimScore = ${so(r.score.compatScore, 2)}, F = ${so(r.score.planScore)}`;
    } },
  { id: 'E6', title: 'Ví dụ Balanced Greedy 6 sinh viên trong proposal',
    input: 'Ma trận tương đồng S1–S6 của proposal, 3 phòng 2 người',
    expected: 'Greedy cho (S5, S4), (S1, S2), (S3, S6), đúng như tính tay',
    run() {
      const matrix = [[0, .70, .65, 0, .15, .35], [.70, 0, .35, 0, .15, .35], [.65, .35, 0, .35, .50, 0], [0, 0, .35, 0, .85, .65], [.15, .15, .50, .85, 0, .50], [.35, .35, 0, .65, .50, 0]];
      const got = balancedGreedy(matrix, ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'], [2, 2, 2]);
      assert.deepEqual(got, [[4, 3], [0, 1], [2, 5]]);
      return got.map(g => `(${g.map(i => `S${i + 1}`).join(', ')})`).join(', ');
    } },
  { id: 'E7', title: 'SA so với vét cạn trên 100 bài toán nhỏ',
    input: '100 bộ ngẫu nhiên, mỗi bộ 10 sinh viên, 2 phòng 5 giường (126 cách chia)',
    expected: 'Không lần nào kém Greedy; ít nhất 95/100 lần đạt đúng tối ưu',
    run() {
      const roll = dice(2026);
      let optimal = 0, improved = 0;
      for (let round = 0; round < 100; round += 1) {
        const applications = people('SV', 'NAM', 10).map(a => {
          const province = roll(5), school = roll(3);
          return { ...a, province_code: `T${province}`, region_code: `V${province % 2}`, school_code: `K${school}`, program_code: `N${school}${roll(2)}`, cohort: `K${68 + roll(3)}` };
        });
        const beds = ['M-101', 'M-102'].flatMap(code => room(code, 'NAM', { capacity: 5 }));
        const [segment] = solve(applications, beds, { seed: `KB-${round}` }).trace.segments;
        const score = list => {
          let sum = 0;
          for (let i = 0; i < 5; i += 1) for (let j = i + 1; j < 5; j += 1) sum += similarity(list[i], list[j]);
          return sum / 10;
        };
        let best = 0;
        for (let mask = 0; mask < 512; mask += 1) {
          const first = applications.filter((_, i) => mask >> i & 1);
          if (first.length === 5) best = Math.max(best, (score(first) + score(applications.filter((_, i) => !(mask >> i & 1)))) / 2);
        }
        assert.ok(segment.best_score >= segment.greedy_score - 1e-9, `bộ ${round} kém Greedy`);
        assert.ok(segment.best_score <= best + 1e-9, 'điểm vượt tối ưu: hàm điểm sai');
        if (segment.best_score > best - 1e-9) optimal += 1;
        if (segment.best_score > segment.greedy_score + 1e-9) improved += 1;
      }
      assert.ok(optimal >= 95, `chỉ ${optimal}/100`);
      return `${optimal}/100 lần đạt tối ưu; ${improved} lần tốt hơn Greedy, 0 lần kém`;
    } },
  { id: 'E8', title: 'Ghép người cùng xã khi mọi tiêu chí khác như nhau',
    input: '8 nam cùng tỉnh, trường, ngành, khóa; 4 người xã X1 và 4 người xã X2, xen kẽ mã; 2 phòng P6',
    expected: 'Mỗi xã một phòng, F = 1',
    run() {
      const applications = people('SV', 'NAM', 8).map((a, i) => ({ ...a, commune_code: i % 2 ? 'X1' : 'X2' }));
      const r = solve(applications, [...room('M-101', 'NAM'), ...room('M-102', 'NAM')]);
      near(r.score.planScore, 1);
      for (const x of r.trace.rooms) near(x.commune_similarity, 1);
      return `2 phòng, mỗi phòng một xã, F = ${so(r.score.planScore, 2)}`;
    } },
  { id: 'E9', title: 'Cùng tỉnh nhưng khác xã vẫn được tính điểm tỉnh',
    input: 'Hai sinh viên giống hệt nhau, chỉ khác xã; và cặp đó khi một người chưa khai xã',
    expected: 'Khác xã: Sim = 0,92. Chưa khai xã: bỏ tiêu chí xã, Sim = 1,00',
    run() {
      const different = similarity(PROFILE, { ...PROFILE, commune_code: 'X2' }), missing = similarity(PROFILE, { ...PROFILE, commune_code: null });
      near(different, 0.92); near(missing, 1);
      return `Khác xã: ${so(different, 2)}; chưa khai xã: ${so(missing, 2)}`;
    } },

  // ---------------------------------------------------------------- F
  ...(() => {
    const roll = dice(7);
    const applications = people('SV', 'NAM', 34).map(a => ({ ...a, province_code: `T${roll(6)}`, school_code: `K${roll(4)}`, cohort: `K${68 + roll(4)}` }));
    const beds = Array.from({ length: 6 }, (_, i) => room(`M-10${i + 1}`, 'NAM')).flat();
    return [
      { id: 'F1', title: 'Cùng dữ liệu, cùng seed thì cùng kết quả',
        input: '34 sinh viên, 6 phòng P6; chạy 5 lần với một seed', expected: '5 lần giống hệt nhau đến từng giường',
        run() {
          const all = new Set(Array.from({ length: 5 }, () => layout(solve(applications, beds))));
          assert.equal(all.size, 1);
          return '5 lần chạy, 1 kết quả duy nhất';
        } },
      { id: 'F2', title: 'Thời gian nộp và thứ tự hồ sơ không ảnh hưởng',
        input: 'Dữ liệu F1, đảo ngược thứ tự và đổi toàn bộ thời gian nộp', expected: 'Kết quả không đổi',
        run() {
          const changed = [...applications].reverse().map((a, i) => ({ ...a, submitted_at: new Date(i * 60000).toISOString() }));
          assert.equal(layout(solve(changed, beds)), layout(solve(applications, beds)));
          return 'Kết quả giống hệt nhau';
        } },
      { id: 'F3', title: 'Đổi seed vẫn xếp đủ và hợp lệ',
        input: 'Dữ liệu F1 với 20 seed khác nhau', expected: 'Cả 20 lần đủ 34 người, hợp lệ, điểm chênh không quá 5%',
        run() {
          const F = Array.from({ length: 20 }, (_, i) => solve(applications, beds, { seed: `S${i}` }).score.planScore);
          const low = Math.min(...F), high = Math.max(...F);
          assert.ok((high - low) / high <= 0.05, `F từ ${low} đến ${high}`);
          return `20/20 lần đủ người; F từ ${so(low)} đến ${so(high)}`;
        } }
    ];
  })(),

  // ---------------------------------------------------------------- G
  { id: 'G1', title: 'Chỉ lấy hồ sơ và giường hợp lệ từ CSDL',
    input: 'Đợt demo 98 hồ sơ, 102 giường. Đổi 1 hồ sơ thành Không đạt, 1 giường bảo trì, 1 phòng P10 bảo trì, tòa B13 sửa chữa',
    expected: 'Còn 97 hồ sơ; 102 − 1 − 10 − 24 = 67 giường',
    run: () => withSystem(({ db }) => {
      const load = () => loadAllocationInput(db, db.prepare('SELECT * FROM registration_rounds WHERE code=?').get(DEMO));
      const before = load();
      assert.deepEqual([before.eligible.length, before.beds.length], [98, 102]);
      db.prepare("UPDATE applications SET status='KHONG_DAT' WHERE code=?").run(before.eligible[0].code);
      db.exec(`UPDATE beds SET status='BAO_TRI' WHERE code='B5-101-1'; UPDATE rooms SET status='BAO_TRI' WHERE code='B6-201';
        UPDATE buildings SET status='SUA_CHUA' WHERE code='B13'`);
      const after = load();
      assert.deepEqual([after.eligible.length, after.beds.length], [97, 67]);
      return `${after.eligible.length} hồ sơ, ${after.beds.length} giường`;
    }) },
  { id: 'G2', title: 'Luồng chính: tạo phương án rồi xác nhận',
    input: 'Đợt demo 98 sinh viên, qua API với tài khoản cán bộ',
    expected: 'Tạo: 98 người, chưa giữ giường. Xác nhận: 98 giường Giữ chỗ, 98 hợp đồng, 0 vi phạm',
    run: () => withSystem(async ({ db, generate, confirm, count }) => {
      const beds = db.prepare('SELECT code,room_code,status FROM beds').all();
      const plan = created(await generate());
      assert.equal(plan.assigned_count, 98);
      assert.equal(count("beds WHERE status<>'TRONG'"), 0, 'phương án dự kiến không được giữ giường');
      assert.equal((await confirm(plan.code)).status, 200);
      assert.deepEqual([count("beds WHERE status='GIU_CHO'"), count("dorm_contracts WHERE status='CHO_NHAN_PHONG'")], [98, 98]);
      const audit = auditPlan(db, plan.code, beds, DEMO);
      assert.ok(Object.values(audit).every(n => n === 0), JSON.stringify(audit));
      return '98 giường Giữ chỗ, 98 hợp đồng Chờ nhận phòng, 0 vi phạm';
    }) },
  { id: 'G3', title: 'Chưa đóng đợt hoặc còn hồ sơ chờ duyệt thì không được chạy',
    input: 'Đợt demo: lần lượt mở lại đợt, rồi đóng đợt nhưng để 1 hồ sơ Chờ duyệt',
    expected: 'Cả hai lần bị từ chối, không lưu phương án',
    run: () => withSystem(async ({ db, generate, count }) => {
      db.prepare("UPDATE registration_rounds SET status='DANG_MO' WHERE code=?").run(DEMO);
      const open = await generate();
      db.prepare("UPDATE registration_rounds SET status='DA_DONG' WHERE code=?").run(DEMO);
      db.prepare("UPDATE applications SET status='CHO_DUYET' WHERE code=(SELECT MIN(code) FROM applications WHERE round_code=?)").run(DEMO);
      const pending = await generate();
      assert.deepEqual([open.status, pending.status, count('allocation_plans')], [400, 400, 0]);
      return `"${open.data.error}"; "${pending.data.error}"`;
    }) },
  { id: 'G4', title: 'Chỉ cán bộ quản lý được phân phòng',
    input: 'Gọi API tạo phương án khi chưa đăng nhập, và bằng tài khoản sinh viên',
    expected: 'Lần lượt 401 và 403',
    run: () => withSystem(async ({ login, request, count }) => {
      const body = { round_code: DEMO, seed: 'X' };
      const guest = await request('POST', '/api/allocation-plans/generate', body);
      const student = await request('POST', '/api/allocation-plans/generate', body, await login('sv01@ktx.local', 'Sinhvien@123456'));
      assert.deepEqual([guest.status, student.status, count('allocation_plans')], [401, 403, 0]);
      return `Chưa đăng nhập: ${guest.status}; sinh viên: ${student.status}`;
    }) },
  { id: 'G5', title: 'Thiếu phòng thì API báo lỗi, không lưu gì',
    input: 'Đợt demo, đóng 1 phòng P6 nữ: 26 người P6 còn 24 giường',
    expected: 'Lỗi 409 ghi rõ cần thêm ít nhất 1 phòng P6; 0 phương án được lưu',
    run: () => withSystem(async ({ db, generate, count }) => {
      db.exec("UPDATE rooms SET status='BAO_TRI' WHERE code='B9-101'");
      const r = await generate();
      assert.equal(r.status, 409);
      assert.match(r.data.error, /P6.*cần thêm ít nhất 1 phòng/);
      assert.equal(count('allocation_plans'), 0);
      return `409: "${r.data.error}"`;
    }) },
  { id: 'G6', title: 'Một giường bị dùng mất trước khi xác nhận',
    input: 'Tạo phương án, đổi 1 giường trong phương án sang Bảo trì, rồi xác nhận',
    expected: 'Từ chối toàn bộ; không hợp đồng nào được tạo, không giường nào bị giữ',
    run: () => withSystem(async ({ db, generate, confirm, count }) => {
      const plan = created(await generate());
      db.prepare("UPDATE beds SET status='BAO_TRI' WHERE code=?").run(plan.details.at(-1).bed_code);
      const r = await confirm(plan.code);
      assert.deepEqual([r.status, count('dorm_contracts'), count("beds WHERE status='GIU_CHO'")], [409, 0, 0]);
      return `409: "${r.data.error}"; 0 hợp đồng, 0 giường bị giữ`;
    }) },
  { id: 'G7', title: 'Phòng chuyển sang bảo trì trước khi xác nhận',
    input: 'Tạo phương án, đổi phòng B5-101 sang Bảo trì, rồi xác nhận',
    expected: 'Từ chối toàn bộ, vì không được giao phòng đang bảo trì',
    run: () => withSystem(async ({ api, generate, confirm, count }) => {
      const plan = created(await generate());
      const change = await api('PUT', '/api/rooms/B5-101', { status: 'BAO_TRI' });
      if (change.status !== 200) return `Không cho chuyển phòng sang bảo trì (${change.status}: "${change.data.error}")`;
      const r = await confirm(plan.code);
      assert.equal(r.status, 409, `API vẫn xác nhận (mã ${r.status}) và tạo ${count("dorm_contracts WHERE bed_code LIKE 'B5-101-%'")} hợp đồng trong phòng B5-101 đang bảo trì.`);
      return `409: "${r.data.error}"`;
    }) },
  { id: 'G8', title: 'Xác nhận hai lần và phương án cũ',
    input: 'Tạo 2 phương án, xác nhận phương án 1 hai lần, rồi xác nhận phương án 2',
    expected: 'Chỉ lần đầu thành công; phương án 2 tự hủy; vẫn đúng 98 hợp đồng',
    run: () => withSystem(async ({ generate, confirm, count }) => {
      const first = created(await generate('A')), second = created(await generate('B'));
      const codes = [(await confirm(first.code)).status, (await confirm(first.code)).status, (await confirm(second.code)).status];
      assert.deepEqual(codes, [200, 400, 400]);
      assert.equal(count('dorm_contracts'), 98);
      assert.equal(count("allocation_plans WHERE code=? AND status='DA_HUY'", second.code), 1);
      return `Mã trả về: ${codes.join(', ')}; 98 hợp đồng`;
    }) },
  { id: 'G9', title: 'Đợt thứ hai lấp tiếp phòng của đợt trước',
    input: 'Xác nhận đợt demo (P6 nam còn 4 giường lẻ), rồi mở đợt mới có 3 nam đăng ký P6',
    expected: '3 người vào các phòng đang có nam ở, không mở phòng mới, người cũ giữ nguyên chỗ',
    run: () => withSystem(async ({ db, generate, confirm, count }) => {
      assert.equal((await confirm(created(await generate()).code)).status, 200);
      db.exec(`INSERT INTO registration_rounds(code,title,semester,academic_year,opens_at,closes_at,quota,allowed_group,status)
        VALUES('DOT-2','Đợt bổ sung',2,'2026-2027','2026-12-01','2026-12-10',10,'TAT_CA','DA_DONG')`);
      for (let i = 1; i <= 3; i += 1) {
        db.prepare(`INSERT INTO students(code,full_name,email,gender,faculty,cohort,hometown_province,school_code,program_code,province_code)
          VALUES(?,?,?,'NAM','Trường Cơ khí','K70','Nghệ An','ORG06','ME1','40')`).run(`MOI${i}`, `Sinh viên mới ${i}`, `moi${i}@ktx.local`);
        db.prepare("INSERT INTO applications(code,student_code,round_code,room_type_code,submitted_at,status) VALUES(?,?,'DOT-2','P6','2026-12-02','DAT')").run(`HS-MOI${i}`, `MOI${i}`);
      }
      const contracts = () => JSON.stringify(db.prepare("SELECT student_code,bed_code FROM dorm_contracts WHERE application_code NOT LIKE 'HS-MOI%' ORDER BY student_code").all());
      const old = contracts(), plan = created(await generate('KB', 'DOT-2'));
      assert.equal(plan.assigned_count, 3);
      assert.ok(plan.trace.rooms.every(r => r.occupied_before > 0));
      assert.equal((await confirm(plan.code)).status, 200);
      assert.equal(contracts(), old);
      assert.equal(count('dorm_contracts'), 101);
      return `3/3 người vào ${plan.trace.rooms.map(r => r.room_code).join(', ')}; 98 người cũ giữ nguyên`;
    }) },

  { id: 'G10', title: 'Tòa chuyển sang sửa chữa trước khi xác nhận',
    input: 'Tạo phương án, đổi tòa B13 sang Sửa chữa, rồi xác nhận; sau đó mở lại tòa và xác nhận lần nữa',
    expected: 'Lần đầu bị từ chối, không tạo hợp đồng; lần sau thành công với 98 hợp đồng',
    run: () => withSystem(async ({ db, generate, confirm, count }) => {
      const plan = created(await generate());
      db.exec("UPDATE buildings SET status='SUA_CHUA' WHERE code='B13'");
      const refused = await confirm(plan.code);
      assert.deepEqual([refused.status, count('dorm_contracts')], [409, 0]);
      db.exec("UPDATE buildings SET status='HOAT_DONG' WHERE code='B13'");
      assert.deepEqual([(await confirm(plan.code)).status, count('dorm_contracts')], [200, 98]);
      return `409: "${refused.data.error}"; mở lại tòa: 98 hợp đồng`;
    }) },
  { id: 'G11', title: 'Mã xã được đọc từ CSDL cho cả người mới và người đang ở',
    input: 'Đợt demo: gán xã cho ALG002, và cho ALG001 đang ở phòng B9-102 theo đợt cũ',
    expected: 'Dữ liệu vào của thuật toán có đúng mã xã của cả hai',
    run: () => withSystem(({ db }) => {
      const codes = db.prepare('SELECT code FROM communes WHERE province_code=(SELECT province_code FROM students WHERE code=?) LIMIT 1');
      const commune = Object.fromEntries(['ALG001', 'ALG002'].map(s => {
        const { code } = codes.get(s);
        db.prepare('UPDATE students SET commune_code=? WHERE code=?').run(code, s);
        return [s, code];
      }));
      db.exec(`INSERT INTO registration_rounds(code,title,semester,academic_year,opens_at,closes_at,quota,allowed_group,status)
          VALUES('R-CU','Đợt cũ',1,'2025-2026','2025-01-01','2025-01-02',5,'TAT_CA','DA_DONG');
        INSERT INTO applications(code,student_code,round_code,room_type_code,submitted_at,status) VALUES('HS-CU','ALG001','R-CU','P8','2025-01-01','DAT');
        INSERT INTO dorm_contracts(code,application_code,student_code,bed_code,status,created_by,created_at)
          SELECT 'HD-CU','HS-CU','ALG001','B9-102-1','CON_HIEU_LUC',id,'2025-01-01' FROM accounts WHERE role='MANAGER';
        UPDATE beds SET status='DANG_O' WHERE code='B9-102-1'`);
      const input = loadAllocationInput(db, db.prepare('SELECT * FROM registration_rounds WHERE code=?').get(DEMO));
      assert.equal(input.eligible.find(a => a.student_code === 'ALG002').commune_code, commune.ALG002);
      assert.equal(input.residents.find(a => a.student_code === 'ALG001').commune_code, commune.ALG001);
      return `ALG002 (mới): ${commune.ALG002}; ALG001 (đang ở): ${commune.ALG001}`;
    }) },

  // ---------------------------------------------------------------- H
  { id: 'H1', title: '2.000 bộ dữ liệu ngẫu nhiên, đối chiếu với vét cạn',
    input: 'Mỗi bộ 1–7 phòng P6 (có phòng dở dang, giường bảo trì, phòng khóa giới), 0–19 nam và 0–19 nữ',
    expected: 'Có cách xếp hết thì thuật toán luôn xếp hết và đổi giới ít phòng nhất; không có thì từ chối',
    run() {
      const roll = dice(99);
      let solved = 0, refused = 0;
      for (let round = 0; round < 2000; round += 1) {
        const rooms = Array.from({ length: 1 + roll(7) }, (_, i) => {
          const occupied = roll(10) < 3 ? 1 + roll(4) : 0;
          return { code: `P-${i}`, gender: roll(2) ? 'NAM' : 'NU', occupied, broken: roll(10) < 3 ? 1 : 0, shared: roll(5) > 0 };
        });
        const beds = rooms.flatMap(r => room(r.code, r.gender, r));
        const need = { NAM: roll(20), NU: roll(20) };
        if (!need.NAM && !need.NU) continue;
        let fewest = Infinity;
        for (let mask = 0; mask < 1 << rooms.length; mask += 1) {
          const have = { NAM: 0, NU: 0 };
          let changed = 0, allowed = true;
          rooms.forEach((r, i) => {
            const flip = mask >> i & 1;
            if (flip) { changed += 1; if (!r.shared || r.occupied) allowed = false; }
            have[flip ? (r.gender === 'NAM' ? 'NU' : 'NAM') : r.gender] += 6 - r.occupied - r.broken;
          });
          if (allowed && have.NAM >= need.NAM && have.NU >= need.NU) fewest = Math.min(fewest, changed);
        }
        const applications = [...people('A', 'NAM', need.NAM), ...people('B', 'NU', need.NU)];
        const problems = checkFeasibility(applications, beds, 1000);
        assert.equal(problems.length === 0, fewest < Infinity, `bộ ${round}: kết luận khả thi sai`);
        if (fewest < Infinity) {
          assert.equal(solve(applications, beds, { config: { starts: 1, iterations: 10 } }).trace.borrowed.length, fewest, `bộ ${round}: đổi giới thừa phòng`);
          solved += 1;
        } else refused += 1;
      }
      return `${solved} bộ xếp hết, ${refused} bộ từ chối đúng, 0 sai lệch`;
    } },
  { id: 'H2', title: '500 sinh viên', input: 'Bộ dữ liệu experiments/data/kb1-500: 543 giường, 58 người đang ở',
    expected: 'Đủ 500 người, 0 vi phạm, dưới 5 giây', run: () => largeScale('kb1-500', 500) },
  { id: 'H3', title: '1.000 sinh viên', input: 'Bộ dữ liệu experiments/data/kb2-1000: 1.073 giường, 51 người đang ở',
    expected: 'Đủ 1.000 người, 0 vi phạm, dưới 5 giây', run: () => largeScale('kb2-1000', 1000) },

  // ---------------------------------------------------------------- I
  { id: 'I1', title: 'Chuyển sang phòng còn chỗ',
    input: 'Phương án demo; kéo 1 nam P6 sang phòng P6 nam khác còn giường trống',
    expected: 'Chuyển được; sinh viên có giường mới, điểm được tính lại, chưa giữ giường nào',
    run: () => withBoard(async ({ plan, move, pick, freeRoom, count, db }) => {
      const to = freeRoom(plan(), 'NAM', 'P6'), student = pick(plan(), x => x.gender === 'NAM' && x.room_type_code === 'P6' && x.room_code !== to);
      const r = await move({ application_code: student.application_code, room_code: to });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      const moved = r.data.item.details.find(x => x.id === student.id);
      assert.deepEqual([moved.room_code, moved.bed_code.startsWith(`${to}-`)], [to, true]);
      checkScores(db, r.data.item);
      assert.equal(count("beds WHERE status<>'TRONG'"), 0);
      return r.data.message;
    }) },
  { id: 'I2', title: 'Hoán đổi hai sinh viên khi cả hai phòng đều đầy',
    input: 'Hai phòng P8 nam đều 8/8; thả một sinh viên lên một sinh viên ở phòng kia',
    expected: 'Hai người đổi giường cho nhau, hai phòng vẫn 8/8',
    run: () => withBoard(async ({ plan, move, pick, db }) => {
      const a = pick(plan(), x => x.room_code === 'B5-101'), b = pick(plan(), x => x.room_code === 'B6-101');
      const r = await move({ application_code: a.application_code, swap_with: b.application_code });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      const bedOf = x => r.data.item.details.find(y => y.id === x.id).bed_code;
      assert.deepEqual([bedOf(a), bedOf(b)], [b.bed_code, a.bed_code]);
      for (const code of ['B5-101', 'B6-101']) assert.equal(r.data.item.details.filter(x => x.room_code === code).length, 8);
      checkScores(db, r.data.item);
      return r.data.message;
    }) },
  { id: 'I3', title: 'Sai loại phòng',
    input: 'Kéo 1 nam đăng ký P8 sang phòng P6 nam còn chỗ',
    expected: 'Không cho chuyển, báo sai loại phòng; phương án giữ nguyên',
    run: () => withBoard(async ({ plan, refused, pick, freeRoom }) =>
      refused({ application_code: pick(plan(), x => x.gender === 'NAM' && x.room_type_code === 'P8').application_code, room_code: freeRoom(plan(), 'NAM', 'P6') }, /sai loại phòng/)) },
  { id: 'I4', title: 'Sai giới tính, kể cả khi hoán đổi',
    input: 'Kéo 1 nữ P6 sang phòng P6 đang xếp nam còn chỗ; rồi thả 1 nữ P8 lên 1 nam P8',
    expected: 'Cả hai lần không cho chuyển, báo sai giới tính; phương án giữ nguyên',
    run: () => withBoard(async ({ plan, refused, pick, freeRoom }) => {
      const female = type => pick(plan(), x => x.gender === 'NU' && x.room_type_code === type).application_code;
      await refused({ application_code: female('P8'), swap_with: pick(plan(), x => x.gender === 'NAM' && x.room_type_code === 'P8').application_code }, /sai giới tính/);
      return refused({ application_code: female('P6'), room_code: freeRoom(plan(), 'NAM', 'P6') }, /sai giới tính/);
    }) },
  { id: 'I5', title: 'Phòng đã đủ người',
    input: 'Kéo 1 nam P8 từ B5-101 thả vào phòng B6-101 đang 8/8 (không thả lên sinh viên nào)',
    expected: 'Không cho chuyển, gợi ý hoán đổi; phương án giữ nguyên',
    run: () => withBoard(async ({ plan, refused, pick }) =>
      refused({ application_code: pick(plan(), x => x.room_code === 'B5-101').application_code, room_code: 'B6-101' }, /đã đủ người/)) },
  { id: 'I11', title: 'Phòng 7/8 người nhưng giường còn lại đang bảo trì',
    input: 'Giường B6-101-5 bảo trì, thêm phòng P8 B6-102; kéo 1 nam P8 từ phòng khác vào B6-101 đang 7/8',
    expected: 'Không cho chuyển, báo rõ giường số 5 đang bảo trì; vẫn hoán đổi được',
    run: () => withBoard(async ({ plan, move, refused, pick, api }) => {
      const inside = plan().details.filter(x => x.room_code === 'B6-101');
      assert.equal(inside.length, 7);
      const board = (await api('GET', `/api/allocation-plans/${plan().code}/board`)).data.items.find(x => x.room_code === 'B6-101');
      assert.deepEqual([board.free_beds, board.maintenance_beds], [7, '5']);
      const a = pick(plan(), x => x.gender === 'NAM' && x.room_type_code === 'P8' && x.room_code !== 'B6-101');
      const message = await refused({ application_code: a.application_code, room_code: 'B6-101' }, /giường số 5 đang bảo trì/);
      assert.equal((await move({ application_code: a.application_code, swap_with: inside[0].application_code })).status, 200);
      return message;
    }, db => {
      db.exec("UPDATE beds SET status='BAO_TRI' WHERE code='B6-101-5'; INSERT INTO rooms(code,building_code,room_type_code,floor) VALUES('B6-102','B6','P8',1)");
      db.prepare("INSERT INTO beds(code,room_code,bed_number) VALUES('B6-102-1','B6-102',1)").run();
    }) },
  { id: 'I6', title: 'Chuyển vào phòng trống của tòa khác giới',
    input: 'Thêm phòng P6 trống B9-103 ở tòa nữ. Kéo 1 nam vào khi phòng khóa theo tòa, rồi khi phòng dùng chung; sau đó kéo 1 nữ vào',
    expected: 'Phòng khóa: không cho. Dùng chung: được, và từ đó phòng thành phòng nam nên nữ không vào được',
    run: () => withBoard(async ({ db, plan, move, refused, pick }) => {
      db.exec("INSERT INTO rooms(code,building_code,room_type_code,floor,is_shared) VALUES('B9-103','B9','P6',1,0)");
      for (let i = 1; i <= 6; i += 1) db.prepare("INSERT INTO beds(code,room_code,bed_number) VALUES(?,'B9-103',?)").run(`B9-103-${i}`, i);
      const someone = gender => pick(plan(), x => x.gender === gender && x.room_type_code === 'P6').application_code;
      await refused({ application_code: someone('NAM'), room_code: 'B9-103' }, /chỉ dành cho nữ theo tòa/);
      db.exec("UPDATE rooms SET is_shared=1 WHERE code='B9-103'");
      const r = await move({ application_code: someone('NAM'), room_code: 'B9-103' });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      assert.deepEqual(r.data.item.trace.borrowed, [{ room_code: 'B9-103', room_type_code: 'P6', from: 'NU', to: 'NAM' }]);
      await refused({ application_code: someone('NU'), room_code: 'B9-103' }, /đang dành cho nam/);
      return 'Khóa: từ chối; dùng chung: chuyển được; nữ vào sau: từ chối';
    }) },
  { id: 'I7', title: 'Phòng đã có người ở từ trước',
    input: 'ALG001 (nữ) đang ở B9-102 theo đợt cũ; kéo 1 nam P8, rồi 1 nữ P8 vào phòng này',
    expected: 'Nam: không cho. Nữ: được nếu còn giường, và người đang ở giữ nguyên',
    run: () => withBoard(async ({ api, plan, move, refused, pick }) => {
      const board = (await api('GET', `/api/allocation-plans/${plan().code}/board`)).data.items.find(x => x.room_code === 'B9-102');
      assert.deepEqual(board.residents.map(x => x.student_code), ['ALG001']);
      await refused({ application_code: pick(plan(), x => x.gender === 'NAM' && x.room_type_code === 'P8').application_code, room_code: 'B9-102' }, /dành cho nữ/);
      const a = pick(plan(), x => x.room_code === 'B13-102'), b = pick(plan(), x => x.room_code === 'B9-102');
      const r = await move({ application_code: a.application_code, swap_with: b.application_code });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      assert.notEqual(r.data.item.details.find(x => x.id === a.id).bed_code, 'B9-102-1');
      return `Nam: từ chối; nữ: ${r.data.message}`;
    }, occupyOldRoom) },
  { id: 'I8', title: 'Chỉ chỉnh được phương án dự kiến, và chỉ cán bộ được chỉnh',
    input: 'Gọi chuyển phòng bằng tài khoản sinh viên; rồi xác nhận phương án và chuyển tiếp',
    expected: 'Lần lượt 403 và 409',
    run: () => withBoard(async ({ plan, move, confirm, login, request, pick }) => {
      const body = { application_code: pick(plan(), x => x.room_code === 'B5-101').application_code, swap_with: pick(plan(), x => x.room_code === 'B6-101').application_code };
      const student = await request('POST', `/api/allocation-plans/${plan().code}/move`, body, await login('sv01@ktx.local', 'Sinhvien@123456'));
      assert.equal((await confirm(plan().code)).status, 200);
      const late = await move(body);
      assert.deepEqual([student.status, late.status], [403, 409]);
      return `Sinh viên: ${student.status}; sau xác nhận: ${late.status} "${late.data.error}"`;
    }) },
  { id: 'I9', title: 'Xác nhận sau khi chỉnh tay',
    input: 'Hoán đổi 2 sinh viên và chuyển 1 sinh viên, rồi xác nhận',
    expected: '98 hợp đồng đúng theo giường sau khi chỉnh, 0 vi phạm',
    run: () => withBoard(async ({ db, plan, move, confirm, pick, freeRoom }) => {
      const beds = db.prepare('SELECT code,room_code,status FROM beds').all();
      assert.equal((await move({ application_code: pick(plan(), x => x.room_code === 'B5-201').application_code, swap_with: pick(plan(), x => x.room_code === 'B6-201').application_code })).status, 200);
      const to = freeRoom(plan(), 'NAM', 'P6');
      assert.equal((await move({ application_code: pick(plan(), x => x.gender === 'NAM' && x.room_type_code === 'P6' && x.room_code !== to).application_code, room_code: to })).status, 200);
      const wanted = plan().details.map(x => `${x.application_code}:${x.bed_code}`).sort();
      assert.equal((await confirm(plan().code)).status, 200);
      assert.deepEqual(db.prepare('SELECT application_code a, bed_code b FROM dorm_contracts').all().map(x => `${x.a}:${x.b}`).sort(), wanted);
      const audit = auditPlan(db, plan().code, beds, DEMO);
      assert.ok(Object.values(audit).every(n => n === 0), JSON.stringify(audit));
      return `${wanted.length} hợp đồng khớp, 0 vi phạm`;
    }) },
  { id: 'I10', title: '300 thao tác kéo thả ngẫu nhiên',
    input: 'Thêm 1 phòng P6 trống dùng chung; 300 lần chuyển hoặc hoán đổi ngẫu nhiên, đúng lẫn sai',
    expected: 'Sau mỗi lần, phương án vẫn đủ 98 người, 0 vi phạm; lần bị từ chối không đổi gì; điểm luôn khớp khi tính lại',
    run: () => withBoard(async ({ db, plan, move }) => {
      db.exec("INSERT INTO rooms(code,building_code,room_type_code,floor) VALUES('B9-103','B9','P6',1)");
      for (let i = 1; i <= 6; i += 1) db.prepare("INSERT INTO beds(code,room_code,bed_number) VALUES(?,'B9-103',?)").run(`B9-103-${i}`, i);
      const beds = db.prepare('SELECT code,room_code,status FROM beds').all(), rooms = [...new Set(beds.map(x => x.room_code))], roll = dice(5);
      const state = () => JSON.stringify(plan().details.map(x => [x.application_code, x.bed_code]));
      let done = 0, denied = 0;
      for (let i = 0; i < 300; i += 1) {
        const before = state(), list = plan().details, a = list[roll(list.length)];
        // Một nửa số lần chọn đích cùng loại phòng, để có đủ cả lần đúng lẫn lần sai.
        const similar = roll(2), others = similar ? list.filter(x => x.room_type_code === a.room_type_code) : list;
        const targets = similar ? rooms.filter(code => code.startsWith('B9-103') || others.some(x => x.room_code === code)) : rooms;
        const r = await move({ application_code: a.application_code, ...(roll(2) ? { swap_with: others[roll(others.length)].application_code } : { room_code: targets[roll(targets.length)] }) });
        assert.ok([200, 409].includes(r.status), `lần ${i}: ${r.status} ${JSON.stringify(r.data)}`);
        if (r.status === 200) { done += 1; assert.notEqual(state(), before); checkScores(db, plan()); } else { denied += 1; assert.equal(state(), before); }
        const audit = auditPlan(db, plan().code, beds, DEMO);
        assert.ok(Object.values(audit).every(n => n === 0), `lần ${i}: ${JSON.stringify(audit)}`);
      }
      assert.ok(done > 20 && denied > 20, `chỉ ${done} lần được, ${denied} lần từ chối`);
      return `${done} lần chuyển được, ${denied} lần từ chối, 0 vi phạm`;
    }) },

  // ---------------------------------------------------------------- J
  { id: 'J1', title: 'Đổi trọng số thì đổi cách ghép',
    input: '8 nam: 2 tỉnh × 2 ngành, mỗi tổ hợp 2 người; 2 phòng P6. Chạy với tỉnh 100%, rồi với ngành 100%',
    expected: 'Lần 1 mỗi phòng một tỉnh, lần 2 mỗi phòng một ngành',
    run() {
      const applications = people('SV', 'NAM', 8).map((a, i) => ({ ...a, province_code: `T${i % 2}`, program_code: `N${Math.floor(i / 2) % 2}` }));
      const beds = [...room('M-101', 'NAM'), ...room('M-102', 'NAM')], only = name => ({ config: { weights: { [name]: 1 } } });
      const byProvince = solve(applications, beds, only('province')), byProgram = solve(applications, beds, only('program'));
      for (const x of byProvince.trace.rooms) assert.deepEqual([x.province_similarity, x.program_similarity < 1], [1, true]);
      for (const x of byProgram.trace.rooms) assert.deepEqual([x.program_similarity, x.province_similarity < 1], [1, true]);
      return 'Tỉnh 100%: 2 phòng thuần tỉnh; ngành 100%: 2 phòng thuần ngành';
    } },
  { id: 'J2', title: 'Trọng số không hợp lệ bị từ chối',
    input: 'Gửi lần lượt: tổng 90%, có số âm, thiếu một tiêu chí, tiêu chí lạ',
    expected: 'Cả bốn lần lỗi 400, không lưu phương án nào',
    run: () => withSystem(async ({ api, count }) => {
      const good = (await api('GET', '/api/allocation-weights')).data.item, { cohort, ...missing } = good;
      const send = weights => api('POST', '/api/allocation-plans/generate', { round_code: DEMO, seed: 'X', weights });
      const replies = [await send({ ...good, province: good.province - 10 }), await send({ ...good, province: good.province + 50, cohort: cohort - 50 }), await send(missing), await send({ ...good, abc: 0 })];
      assert.deepEqual(replies.map(r => r.status), [400, 400, 400, 400]);
      assert.match(replies[0].data.error, /90%/);
      assert.equal(count('allocation_plans'), 0);
      return `"${replies[0].data.error}"`;
    }) },
  { id: 'J3', title: 'Không gửi trọng số thì dùng mặc định trong code',
    input: 'Tạo phương án không kèm trọng số, rồi tạo lại với đúng trọng số mặc định',
    expected: 'Hai phương án giống hệt nhau, và trọng số được lưu trong phương án',
    run: () => withSystem(async ({ api, generate }) => {
      const first = created(await generate('J')), weights = (await api('GET', '/api/allocation-weights')).data.item;
      const second = created(await api('POST', '/api/allocation-plans/generate', { round_code: DEMO, seed: 'J', weights }));
      const beds = plan => plan.details.map(x => x.bed_code).join();
      assert.deepEqual(first.config.weights, DEFAULT_WEIGHTS);
      assert.deepEqual([second.config.weights, beds(second)], [first.config.weights, beds(first)]);
      return 'Giống hệt nhau';
    }) },
  { id: 'J4', title: 'Chuyển tay dùng đúng trọng số của phương án',
    input: 'Tạo phương án demo với ngành 100%, rồi hoán đổi 2 nam P8',
    expected: 'Điểm sau khi chuyển tính theo ngành 100%, không quay về mặc định',
    run: () => withSystem(async ({ db, api }) => {
      const weights = { province: 0, commune: 0, region: 0, school: 0, program: 100, cohort: 0 };
      const plan = created(await api('POST', '/api/allocation-plans/generate', { round_code: DEMO, seed: 'J', weights }));
      const of = code => plan.details.find(x => x.room_code === code).application_code;
      const r = await api('POST', `/api/allocation-plans/${plan.code}/move`, { application_code: of('B5-101'), swap_with: of('B6-101') });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      checkScores(db, r.data.item);
      for (const x of r.data.item.trace.rooms) near(x.room_similarity_score, x.program_similarity);
      return `F: ${so(plan.plan_score)} → ${so(r.data.item.plan_score)}`;
    }) }
];
