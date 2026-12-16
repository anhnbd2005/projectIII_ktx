// Chạy thử thuật toán trên CSDL thật. CHỈ ĐỌC, không ghi gì.
//   node scripts/try-allocation.mjs [MA_DOT] [SEED] [STARTS] [ITERATIONS]
import { DatabaseSync } from 'node:sqlite';
import { config } from '../server/src/config.js';
import { loadAllocationInput } from '../server/src/allocation-data.js';
import { checkFeasibility, runAllocation } from '../server/src/allocation-engine.js';

const [roundCode = 'DOT-ALGO-DEMO', seed = 'THU-NGHIEM', starts = '8', iterations = '2000'] = process.argv.slice(2);
const db = new DatabaseSync(config.dbPath, { readOnly: true });
const round = db.prepare('SELECT * FROM registration_rounds WHERE code = ?').get(roundCode);
if (!round) throw new Error(`Không tìm thấy đợt ${roundCode}. Đã chạy npm run db:seed chưa?`);
const input = loadAllocationInput(db, round);
db.close();

const started = performance.now();
const problems = checkFeasibility(input.eligible, input.beds, input.remainingQuota);
if (problems.length) {
  console.log(`Chưa thể xếp hết ${input.eligible.length} sinh viên:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
const result = runAllocation({ applications: input.eligible, beds: input.beds, residents: input.residents, seed,
  config: { starts: Number(starts), iterations: Number(iterations) } });
const elapsed = Math.round(performance.now() - started);

const round4 = value => (typeof value === 'number' ? Math.round(value * 10000) / 10000 : value);
const rounded = row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, round4(value)]));
const { segments, borrowed, rooms, summary, validation } = result.trace;

console.log(`Đợt ${roundCode} | hồ sơ ${input.eligible.length} | giường trống ${input.beds.length}`
  + ` | chỉ tiêu còn ${input.remainingQuota} | đang ở sẵn ${input.residents.length}`);
for (const [kind, names] of Object.entries(input.unmatched)) {
  if (names.length) console.log(`Không có trong danh mục ${kind}: ${names.join(', ')}`);
}
for (const room of borrowed) console.log(`Phòng trống ${room.room_code} (${room.room_type_code}) được gán cho ${room.to}, tòa ${room.from}`);
console.log('\nBalanced Greedy so với sau SA');
console.table(Object.fromEntries(segments.map(s => [s.key, rounded({
  sinh_vien: s.students, phong: s.rooms, F_greedy: s.greedy_score, F_sau_SA: s.best_score })])));
console.log('\nKết quả xếp phòng');
console.table(result.assignments.map(({ application: a, bed, compatibilityScore }) => ({
  sinh_vien: a.student_code, phong: bed.room_code, giuong: bed.code, loai: bed.room_type_code,
  nganh: a.program, khoa: a.cohort, tinh: a.hometown_province, diem: round4(compatibilityScore) })));
console.log('\nSử dụng phòng và mức tương đồng');
console.table(rooms.map(rounded));
console.log('\nTổng hợp:', rounded(summary));
console.log('Kiểm tra:', validation);
console.log(`Thời gian: ${elapsed} ms`);
