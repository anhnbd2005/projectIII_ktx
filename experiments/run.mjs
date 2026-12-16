/**
 * node experiments/run.mjs            Chạy toàn bộ trên CSV đã lưu, ghi experiments/results/
 * node experiments/run.mjs --generate Sinh lại CSV từ seed trước khi chạy (kết quả phải giống từng byte)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { handleAPI } from '../server/src/api.js';
import { loadAllocationInput } from '../server/src/allocation-data.js';
import { CRITERIA, DEFAULTS, assignRoomGender, checkFeasibility, planRooms, runAllocation, similarity } from '../server/src/allocation-engine.js';
import { ASSUMPTIONS, generate } from './generate.mjs';
import { MANAGER, ROUND, TABLES, auditPlan, buildDatabase, readCatalog, readDataset, sha256, toCSV } from './lib.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const RESULTS = path.join(ROOT, 'results');
const SCENARIOS = [{ name: 'kb1-500', n: 500, seed: 'KTX-TN-500' }, { name: 'kb2-1000', n: 1000, seed: 'KTX-TN-1000' }];
const MAIN = { seed: 'KTX-2026', starts: 8, iterations: 2000 };
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ktx-tn-'));
fs.mkdirSync(RESULTS, { recursive: true });

const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
const sd = list => Math.sqrt(mean(list.map(x => (x - mean(list)) ** 2)));
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const quantile = (list, q) => [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) * q)];
const time = fn => { const t = performance.now(); const value = fn(); return [value, performance.now() - t]; };
const keyOf = x => `${x.gender ?? x.gender_policy}::${x.room_type_code}`;
const group = (items, key) => Map.groupBy(items, key);

async function withServer(db, action) {
  const config = { seedDemo: false, secureCookie: false, appOrigin: '' };
  const server = http.createServer((req, res) => { void handleAPI(db, config, req, res); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let cookie = '';
  const call = async (method, route, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), cookie }, body: body && JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(`${method} ${route}: ${response.status} ${JSON.stringify(data)}`);
    cookie = response.headers.get('set-cookie')?.split(';')[0] ?? cookie;
    return data;
  };
  try {
    await call('POST', '/api/auth/login', MANAGER);
    return await action(call);
  } finally { await new Promise(resolve => server.close(resolve)); }
}

/** Phương án đối chứng: cùng phòng, cùng số người mỗi phòng, chỉ khác cách chọn người. Trả về SimScore. */
function baseline(selected, input, order) {
  const residents = group(input.residents, r => r.room_code), beds = group(assignRoomGender(selected, input.beds).beds, keyOf);
  const scores = [];
  for (const [key, students] of group(selected, keyOf)) {
    const queue = order(students);
    for (const room of planRooms(beds.get(key), students.length)) {
      const people = [...(residents.get(room.code) ?? []), ...queue.splice(0, room.size)];
      let total = 0, pairs = 0;
      for (let i = 0; i < people.length; i += 1) for (let j = i + 1; j < people.length; j += 1) { total += similarity(people[i], people[j]); pairs += 1; }
      if (pairs) scores.push(total / pairs);
    }
  }
  return mean(scores);
}
const shuffled = salt => list => list.map(x => [sha256(`${salt}|${x.code}`), x]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(x => x[1]);

const report = { environment: {}, config: MAIN, defaults: DEFAULTS, criteria: CRITERIA, assumptions: ASSUMPTIONS, scenarios: {} };
report.environment = { node: process.version, cpu: os.cpus()[0].model, cores: os.cpus().length, platform: `${os.platform()} ${os.arch()}`,
  engine_sha256: sha256(fs.readFileSync(path.join(ROOT, '../server/src/allocation-engine.js'))),
  data_loader_sha256: sha256(fs.readFileSync(path.join(ROOT, '../server/src/allocation-data.js'))) };

const catalogDb = buildDatabase(path.join(temp, 'catalog.sqlite'), Object.fromEntries(TABLES.map(t => [t, []])));
const catalog = readCatalog(catalogDb);
catalogDb.close();

for (const scenario of SCENARIOS) {
  const dir = path.join(ROOT, 'data', scenario.name);
  if (process.argv.includes('--generate') || !fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
    const data = generate(scenario, catalog);
    for (const table of TABLES) fs.writeFileSync(path.join(dir, `${table}.csv`), toCSV(data[table]));
  }
  const data = readDataset(dir);
  const db = buildDatabase(path.join(temp, `${scenario.name}.sqlite`), data);
  const round = db.prepare('SELECT * FROM registration_rounds WHERE code=?').get(ROUND);
  const initialBeds = db.prepare('SELECT code,room_code,status FROM beds').all();
  const [input, loadMs] = time(() => loadAllocationInput(db, round));
  const selected = input.eligible;
  const solve = options => runAllocation({ applications: selected, beds: input.beds, residents: input.residents,
    seed: options.seed, config: { starts: options.starts, iterations: options.iterations } });

  // 1. Đường chạy thật: API tạo phương án → kiểm tra → xác nhận → kiểm tra lại
  const out = {};
  const { plan, again, generateMs, confirmMs } = await withServer(db, async call => {
    const body = { round_code: ROUND, seed: MAIN.seed, starts: MAIN.starts, iterations: MAIN.iterations };
    let t = performance.now();
    const first = (await call('POST', '/api/allocation-plans/generate', body)).item;
    const generateTime = performance.now() - t;
    const second = (await call('POST', '/api/allocation-plans/generate', body)).item;
    out.audit_draft = auditPlan(db, first.code, initialBeds);
    t = performance.now();
    await call('POST', `/api/allocation-plans/${first.code}/confirm`, {});
    return { plan: first, again: second, generateMs: generateTime, confirmMs: performance.now() - t };
  });
  out.audit_confirmed = auditPlan(db, plan.code, initialBeds);
  out.after_confirm = {
    held_beds: db.prepare("SELECT COUNT(*) n FROM beds WHERE status='GIU_CHO'").get().n,
    new_contracts: db.prepare("SELECT COUNT(*) n FROM dorm_contracts WHERE status='CHO_NHAN_PHONG'").get().n,
    foreign_key_errors: db.prepare('PRAGMA foreign_key_check').all().length
  };
  const flat = p => p.details.map(d => `${d.application_code}:${d.bed_code}:${d.unassigned_reason}`).join('\n');
  out.reproducible = flat(plan) === flat(again);
  out.result_sha256 = sha256(flat(plan));

  // 2. Số liệu tổng quan
  const students = new Map(data.students.map(s => [s.code, s]));
  const details = plan.details.map(d => ({ ...d, ...students.get(d.student_code), code: d.application_code }));
  const assigned = details.filter(d => d.bed_code), waiting = details.filter(d => !d.bed_code);
  const rooms = plan.trace.rooms;
  const usableRooms = group(input.beds, b => b.room_code);
  const totals = { total: data.rooms.length, beds: data.beds.length };
  out.dataset = { ...scenario, applicants: input.eligible.length, rejected: data.applications.filter(a => a.status === 'KHONG_DAT').length,
    residents: input.residents.length, buildings: data.buildings.length, rooms: totals.total, beds: totals.beds,
    usable_beds: input.beds.length, maintenance_beds: data.beds.filter(b => b.status === 'BAO_TRI').length,
    maintenance_rooms: data.rooms.filter(r => r.status === 'BAO_TRI').length, quota: round.quota,
    unmatched_names: input.unmatched,
    files: Object.fromEntries(TABLES.map(t => [`${t}.csv`, sha256(fs.readFileSync(path.join(dir, `${t}.csv`)))])) };
  const applicants = data.applications.filter(a => a.status === 'DAT').map(a => ({ ...students.get(a.student_code), room_type: a.room_type_code }));
  const distribution = field => Object.fromEntries([...group(applicants, s => s[field] || '(nước ngoài)')].map(([k, v]) => [k, v.length]).sort((a, b) => b[1] - a[1]));
  out.distribution = Object.fromEntries(['gender', 'room_type', 'priority_group', 'cohort', 'school_code', 'country_code', 'province_code'].map(f => [f, distribution(f)]));
  out.distribution.communes_used = new Set(applicants.map(s => s.commune_code).filter(Boolean)).size;

  const demand = group(input.eligible, keyOf), supply = group(input.beds, keyOf);
  const finalSupply = group(assignRoomGender(input.eligible, input.beds).beds, keyOf);
  out.borrowed = plan.trace.borrowed;
  out.segments = [...new Set([...demand.keys(), ...supply.keys()])].sort().map(key => {
    const trace = plan.trace.segments.find(s => s.key === key), need = demand.get(key)?.length ?? 0, have = supply.get(key)?.length ?? 0, after = finalSupply.get(key)?.length ?? 0;
    const opened = rooms.filter(r => keyOf(r) === key);
    return { key, applicants: need, beds: have, gap: have - need, beds_after: after,
      rooms_used: opened.length, room_sizes: opened.map(r => r.assigned_students + r.occupied_before).sort((a, b) => b - a),
      greedy: trace.greedy_score, sa: trace.best_score };
  });
  out.allocation = { applicants: details.length, assigned: assigned.length, waiting: waiting.length, rate: assigned.length / details.length,
    reasons: Object.fromEntries([...group(waiting, d => d.unassigned_reason)].map(([k, v]) => [k, v.length])),
    spare_beds_elsewhere: input.beds.length - assigned.length };
  const rates = rooms.map(r => r.occupancy_rate), fresh = rooms.filter(r => r.occupied_before === 0);
  const freeInUsed = rooms.reduce((sum, r) => sum + usableRooms.get(r.room_code).length - r.assigned_students, 0);
  const people = assigned.length + input.residents.length;
  const physical = data.beds.filter(b => b.status !== 'BAO_TRI' && data.rooms.find(r => r.code === b.room_code).status === 'BINH_THUONG').length;
  out.usage = { usable_beds: input.beds.length, filled: assigned.length, bed_fill_rate: assigned.length / input.beds.length,
    dorm_occupancy: people / physical, usable_rooms: usableRooms.size, used_rooms: rooms.length, room_use_rate: rooms.length / usableRooms.size,
    unopened_rooms: [...usableRooms.values()].filter(b => b[0].occupied_beds === 0).length - fresh.length,
    partial_rooms: [...usableRooms.values()].filter(b => b[0].occupied_beds > 0).length, partial_rooms_used: rooms.length - fresh.length,
    full_rooms: rooms.filter(r => usableRooms.get(r.room_code).length === r.assigned_students).length,
    empty_beds_in_used_rooms: freeInUsed,
    empty_beds_per_room: Object.fromEntries([...group(rooms, r => usableRooms.get(r.room_code).length - r.assigned_students)].map(([k, v]) => [k, v.length]).sort((a, b) => a[0] - b[0])), mean_occupancy: mean(rates), min_occupancy: Math.min(...rates), sd_occupancy: sd(rates) };

  // 3. Ưu tiên và cân bằng
  out.priority = ['UT1', 'UT2', 'UT3', 'THUONG'].map(g => {
    const all = details.filter(d => d.priority_group === g), ok = all.filter(d => d.bed_code);
    return { group: g, applicants: all.length, assigned: ok.length, waiting: all.length - ok.length, rate: ok.length / all.length };
  });
  // Đổi toàn bộ thời gian nộp và đảo thứ tự đầu vào: kết quả phải giữ nguyên.
  const key = r => r.assignments.map(a => `${a.application.code}:${a.bed.code}`).sort().join();
  out.independent_of_submission_time = key(solve(MAIN)) === key(runAllocation({ ...input, seed: MAIN.seed, config: MAIN,
    applications: shuffled('thoi-gian')(input.eligible).map((a, i) => ({ ...a, submitted_at: new Date(i * 1000).toISOString() })) }));
  const floorOf = code => code.slice(0, -2);
  out.mixed_floors = [...group(rooms, r => floorOf(r.room_code)).values()].filter(list => new Set(list.map(r => r.gender)).size > 1).length;
  const sims = rooms.map(r => r.room_similarity_score).filter(x => x !== null), personal = assigned.map(d => d.compatibility_score).filter(x => x !== null);
  const randoms = Array.from({ length: 20 }, (_, i) => baseline(selected, input, shuffled(`rd${i}`)));
  out.quality = { sim_score: plan.compat_score, variance_penalty: 1 - plan.balance_score, objective: plan.plan_score,
    baseline_random: mean(randoms), baseline_fifo: baseline(selected, input, x => [...x]),
    greedy_f: mean(out.segments.map(s => s.greedy)), sa_f: mean(out.segments.map(s => s.sa)),
    room_similarity: { min: Math.min(...sims), p10: quantile(sims, .1), median: median(sims), max: Math.max(...sims), sd: sd(sims) },
    personal: { min: Math.min(...personal), p10: quantile(personal, .1), median: median(personal), max: Math.max(...personal),
      below_0_10: personal.filter(x => x < 0.1).length, zero: personal.filter(x => x < 1e-9).length },
    no_roommate: assigned.length - personal.length };
  const byCode = new Map(input.eligible.map(a => [a.code, a]));
  const criterion = (a, b, field) => (a[field] && b[field] ? Number(a[field] === b[field]) : null);
  out.criteria = Object.entries(CRITERIA).map(([name, { weight, field }]) => {
    const pairs = [...group(selected, keyOf).values()].flatMap(list => list.flatMap((a, i) => list.slice(i + 1).map(b => criterion(a, b, field)))).filter(x => x !== null);
    return { name, weight, plan: plan.trace.summary[`${name}_similarity`], random_pair: mean(pairs),
      with_match: mean(assigned.map(d => Number(assignedHasMatch(d, field)))) };
  });
  function assignedHasMatch(d, field) {
    const me = byCode.get(d.code);
    const mates = [...assigned.filter(x => x.room_code === d.room_code && x.code !== d.code).map(x => byCode.get(x.code)),
      ...input.residents.filter(r => r.room_code === d.room_code)];
    return mates.some(m => criterion(me, m, field) === 1);
  }

  // 4. Độ ổn định theo seed, ảnh hưởng tham số, mốc tham chiếu
  out.seeds = Array.from({ length: 10 }, (_, i) => `SEED-${i + 1}`).map(seed => { const [r, ms] = time(() => solve({ ...MAIN, seed })); return { seed, F: r.score.planScore, assigned: r.assignments.length, ms }; });
  out.parameters = [[1, 500], [1, 2000], [4, 2000], [8, 2000], [8, 5000], [30, 5000]].map(([starts, iterations]) => {
    const runs = [1, 2, 3].map(() => time(() => solve({ seed: MAIN.seed, starts, iterations })));
    return { starts, iterations, F: runs[0][0].score.planScore, ms: median(runs.map(r => r[1])) };
  });
  const reference = solve({ seed: 'THAM-CHIEU', starts: 5, iterations: 100000 });
  out.reference = { starts: 5, iterations: 100000, F: reference.score.planScore };
  const solver = Array.from({ length: 5 }, () => time(() => solve(MAIN))[1]);
  out.timing = { load_ms: loadMs, solve_ms: median(solver), api_generate_ms: generateMs, api_confirm_ms: confirmMs };

  fs.writeFileSync(path.join(RESULTS, `${scenario.name}-assignments.csv`), toCSV(details.map(d => ({
    application_code: d.code, student_code: d.student_code, gender: d.gender, priority_group: d.priority_group, school_code: d.school_code,
    program_code: d.program_code, cohort: d.cohort, commune_code: d.commune_code, province_code: d.province_code, country_code: d.country_code,
    room_type: d.room_type_code, room_code: d.room_code, bed_code: d.bed_code, compatibility_score: d.compatibility_score?.toFixed(4), reason: d.unassigned_reason }))));
  fs.writeFileSync(path.join(RESULTS, `${scenario.name}-rooms.csv`), toCSV(rooms.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(4) : v])))));
  report.scenarios[scenario.name] = out;
  db.close();
  console.log(scenario.name, 'xong');
}

// 5. Bộ kiểm tra có thực sự bắt lỗi không: cố ý làm hỏng phương án trong CSDL tạm
{
  const db = buildDatabase(path.join(temp, 'mutation.sqlite'), readDataset(path.join(ROOT, 'data', SCENARIOS[0].name)));
  const beds = db.prepare('SELECT code,room_code,status FROM beds').all();
  const plan = await withServer(db, async call => (await call('POST', '/api/allocation-plans/generate', { round_code: ROUND, seed: 'X', starts: 1, iterations: 10 })).item);
  const some = sql => db.prepare(sql).get();
  const placed = some(`SELECT id,bed_code FROM allocation_details WHERE plan_code='${plan.code}' AND bed_code IS NOT NULL`);
  const bedOf = (where) => some(`SELECT be.code FROM beds be JOIN rooms r ON r.code=be.room_code JOIN buildings b ON b.code=r.building_code WHERE ${where}
    AND be.code NOT IN (SELECT bed_code FROM allocation_details WHERE bed_code IS NOT NULL) LIMIT 1`).code;
  const me = some(`SELECT s.gender g,a.room_type_code t FROM allocation_details d JOIN applications a ON a.code=d.application_code JOIN students s ON s.code=a.student_code WHERE d.id=${placed.id}`);
  const tests = {
    'Sai loại phòng': () => bedOf(`b.gender_policy='${me.g}' AND r.room_type_code<>'${me.t}' AND be.status='TRONG' AND r.status='BINH_THUONG'`),
    'Giường không trống trước khi xếp': () => bedOf(`b.gender_policy='${me.g}' AND be.status='BAO_TRI'`),
    'Phòng hoặc tòa không hoạt động': () => bedOf(`b.gender_policy='${me.g}' AND r.status='BAO_TRI'`)
  };
  report.mutation = Object.entries(tests).map(([name, bed]) => {
    db.prepare('UPDATE allocation_details SET bed_code=? WHERE id=?').run(bed(), placed.id);
    const found = auditPlan(db, plan.code, beds)[name];
    db.prepare('UPDATE allocation_details SET bed_code=? WHERE id=?').run(placed.bed_code, placed.id);
    return { planted: name, detected: found > 0 };
  });
  const setBed = (id, bed) => db.prepare('UPDATE allocation_details SET bed_code=? WHERE id=?').run(bed, id);
  const other = some(`SELECT d.id, d.bed_code FROM allocation_details d JOIN applications a ON a.code=d.application_code
    JOIN students s ON s.code=a.student_code WHERE d.plan_code='${plan.code}' AND s.gender<>'${me.g}' AND a.room_type_code='${me.t}' LIMIT 1`);
  const exchange = (x, y) => { setBed(placed.id, null); setBed(other.id, x); setBed(placed.id, y); };
  exchange(placed.bed_code, other.bed_code); // đổi chỗ một nam và một nữ
  report.mutation.push({ planted: 'Phòng lẫn nam nữ (kể cả người đang ở)', detected: auditPlan(db, plan.code, beds)['Phòng lẫn nam nữ (kể cả người đang ở)'] > 0 });
  exchange(other.bed_code, placed.bed_code);
  db.prepare('UPDATE allocation_details SET bed_code=NULL WHERE id=?').run(placed.id);
  report.mutation.push({ planted: 'Hồ sơ Đạt không được xếp giường', detected: auditPlan(db, plan.code, beds)['Hồ sơ Đạt không được xếp giường'] > 0 });
  db.prepare('UPDATE allocation_details SET bed_code=? WHERE id=?').run(placed.bed_code, placed.id);
  report.mutation.push({ planted: '(không cài lỗi)', detected: Object.values(auditPlan(db, plan.code, beds)).some(v => v > 0) });
  db.close();
}

// 6. Không đủ chỗ thật: đóng dần phòng P6 trống cho đến khi tổng giường P6 ít hơn số người đăng ký
{
  const db = buildDatabase(path.join(temp, 'shortage.sqlite'), readDataset(path.join(ROOT, 'data', SCENARIOS[0].name)));
  const close = db.prepare(`UPDATE rooms SET status='BAO_TRI' WHERE code=(SELECT r.code FROM rooms r JOIN room_gender g ON g.room_code=r.code
    WHERE r.room_type_code='P6' AND r.status='BINH_THUONG' AND g.can_lend=1 ORDER BY r.code LIMIT 1)`);
  const p6 = () => db.prepare(`SELECT COUNT(*) n FROM beds be JOIN rooms r ON r.code=be.room_code WHERE r.room_type_code='P6' AND r.status='BINH_THUONG' AND be.status='TRONG'`).get().n;
  const demand = db.prepare("SELECT COUNT(*) n FROM applications WHERE round_code=? AND status='DAT' AND room_type_code='P6'").get(ROUND).n;
  let closed = 0;
  while (p6() >= demand) { close.run(); closed += 1; }
  const message = await withServer(db, async call => call('POST', '/api/allocation-plans/generate', { round_code: ROUND, seed: 'X' }).then(() => 'ĐÃ TẠO (SAI)', error => error.message));
  report.shortage = { closed_rooms: closed, p6_demand: demand, p6_beds: p6(), message, plans_saved: db.prepare('SELECT COUNT(*) n FROM allocation_plans').get().n };
  db.close();
}

// 7. Khả năng mở rộng, cấu hình mặc định
report.scaling = [250, 500, 1000, 2000, 4000].map(n => {
  const db = buildDatabase(path.join(temp, `scale-${n}.sqlite`), generate({ n, seed: 'KTX-TN-SCALE' }, catalog));
  const round = db.prepare('SELECT * FROM registration_rounds WHERE code=?').get(ROUND);
  const [input, load] = time(() => loadAllocationInput(db, round));
  const problems = checkFeasibility(input.eligible, input.beds, input.remainingQuota);
  if (problems.length) { db.close(); return { n, problems }; }
  const run = starts => runAllocation({ applications: input.eligible, beds: input.beds, residents: input.residents, seed: MAIN.seed, config: { starts, iterations: 2000 } });
  const runs = Array.from({ length: 3 }, () => time(() => run(8)));
  db.close();
  const segments = runs[0][0].trace.segments;
  const borrowed = runs[0][0].trace.borrowed.length;
  return { n, assigned: runs[0][0].assignments.length, borrowed, largest_segment: Math.max(...segments.map(s => s.students)), load_ms: load, solve_ms: median(runs.map(r => r[1])),
    greedy_f: mean(segments.map(s => s.greedy_score)), sa_f: mean(segments.map(s => s.best_score)) };
});
fs.writeFileSync(path.join(RESULTS, 'results.json'), `${JSON.stringify(report, null, 2)}\n`);
fs.rmSync(temp, { recursive: true, force: true });
console.log('Đã ghi experiments/results/results.json');
