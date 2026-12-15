// Chạy thử allocation-engine.js trên CSDL thật của dự án. CHỈ ĐỌC, không ghi gì.
// Đặt file vào thư mục scripts/ rồi chạy:  node scripts/try-allocation.mjs [MA_DOT] [SEED]
import { DatabaseSync } from 'node:sqlite';
import { config } from '../server/src/config.js';
import { selectApplications, runAllocation, verifyHardConstraints } from '../server/src/allocation-engine.js';

const roundCode = process.argv[2] || 'DOT-ALGO-DEMO';
const seed = process.argv[3] || 'THU-NGHIEM';
const db = new DatabaseSync(config.dbPath, { readOnly: true });
const ACTIVE = "('CHO_NHAN_PHONG','CON_HIEU_LUC')";

const round = db.prepare('SELECT * FROM registration_rounds WHERE code = ?').get(roundCode);
if (!round) throw new Error(`Không tìm thấy đợt ${roundCode}. Đã chạy npm run db:seed chưa?`);

const applications = db.prepare(`
  SELECT a.code, a.student_code, a.round_code, a.submitted_at, a.room_type_code,
         s.full_name, s.gender, s.priority_group, s.faculty, s.cohort,
         s.hometown_province, s.training_score
  FROM applications a JOIN students s ON s.code = a.student_code
  WHERE a.round_code = ? AND a.status = 'DAT'
    AND NOT EXISTS (SELECT 1 FROM dorm_contracts c WHERE c.application_code = a.code)
    AND NOT EXISTS (SELECT 1 FROM dorm_contracts c WHERE c.student_code = a.student_code
                    AND c.status IN ${ACTIVE})
  ORDER BY a.submitted_at, a.code`).all(roundCode);

const beds = db.prepare(`
  SELECT be.code, be.room_code, be.bed_number, be.status,
         r.room_type_code, r.floor, r.building_code, b.gender_policy,
         (SELECT COUNT(*) FROM beds o WHERE o.room_code = r.code
           AND o.status IN ('GIU_CHO','DANG_O')) AS occupied_beds
  FROM beds be
  JOIN rooms r ON r.code = be.room_code
  JOIN buildings b ON b.code = r.building_code
  WHERE be.status = 'TRONG' AND r.status = 'BINH_THUONG' AND b.status = 'HOAT_DONG'
  ORDER BY r.code, be.bed_number`).all();

const { n: confirmed } = db.prepare(`
  SELECT COUNT(*) AS n FROM dorm_contracts c JOIN applications a ON a.code = c.application_code
  WHERE a.round_code = ? AND c.status IN ${ACTIVE}`).get(roundCode);
const quota = Math.max(0, round.quota - confirmed);
db.close();

// Nhu cầu và số giường theo từng phân đoạn (giới tính × loại phòng)
const segments = {};
const segment = key => (segments[key] ??= { ho_so: 0, giuong: 0, da_xep: 0 });
for (const a of applications) segment(`${a.gender} ${a.room_type_code}`).ho_so++;
for (const b of beds) segment(`${b.gender_policy} ${b.room_type_code}`).giuong++;

const started = performance.now();
const { selected, waiting } = selectApplications(applications, beds, quota);
const result = runAllocation({ applications: selected, beds, seed, config: { starts: 8, iterations: 2000 } });
const elapsed = Math.round(performance.now() - started);

for (const { application: a } of result.assignments) segment(`${a.gender} ${a.room_type_code}`).da_xep++;

const violations = verifyHardConstraints(result.assignments);
if (result.assignments.length > quota) violations.push('Vượt chỉ tiêu');

console.log(`Đợt ${roundCode} | hồ sơ ${applications.length} | giường trống ${beds.length} | chỉ tiêu còn ${quota}`);
console.table(segments);
console.log(`Được chọn ${selected.length}, chờ ${waiting.length}`);
console.log(`Đã xếp ${result.assignments.length}, chưa xếp ${result.unassigned.length}`);
console.log('Điểm:', result.score);
console.log('Vi phạm:', violations.length ? violations : 'không');
console.log(`Thời gian: ${elapsed} ms`);

// Danh sách từng phòng để soát bằng mắt
const rooms = {};
for (const { application: a, bed } of result.assignments) {
  (rooms[bed.room_code] ??= []).push(`${a.student_code} (${a.faculty}, ${a.hometown_province}, ${a.cohort})`);
}
for (const [room, members] of Object.entries(rooms)) console.log(`\n${room}\n  ${members.join('\n  ')}`);