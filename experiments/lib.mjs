import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { connectDatabase, inTransaction } from '../server/src/db.js';
import { hashPassword } from '../server/src/auth.js';
import { COUNTRIES } from './generate.mjs';

export const ROUND = 'DOT-TN';
export const MANAGER = { email: 'canbo.tn@ktx.local', password: 'ThuNghiem@123456' };
const ACTIVE = "('CHO_NHAN_PHONG','CON_HIEU_LUC')";
export const sha256 = content => createHash('sha256').update(content).digest('hex');

// ---------------------------------------------------------------- CSV
const cell = value => {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
export function toCSV(rows) {
  const columns = Object.keys(rows[0]);
  return `${[columns, ...rows.map(row => columns.map(c => row[c]))].map(line => line.map(cell).join(',')).join('\n')}\n`;
}
/** Chỉ đọc CSV do toCSV ghi từ dữ liệu sinh ra (không ô nào có dấu phẩy, nháy hay xuống dòng). */
export function readCSV(file) {
  const [header, ...lines] = fs.readFileSync(file, 'utf8').trim().split('\n').map(line => line.split(','));
  return lines.map(line => Object.fromEntries(header.map((name, i) => [name, line[i]])));
}
export const TABLES = ['buildings', 'rooms', 'beds', 'students', 'residents', 'applications'];
export const readDataset = dir => Object.fromEntries(TABLES.map(name => [name, readCSV(path.join(dir, `${name}.csv`))]));

export function readCatalog(db) {
  const all = table => db.prepare(`SELECT * FROM ${table} ORDER BY code`).all();
  return { programs: all('programs'), provinces: all('provinces'), communes: all('communes') };
}

// ---------------------------------------------------------------- CSV → CSDL tạm (schema thật của dự án)
export function buildDatabase(file, data) {
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(file + suffix, { force: true });
  const db = connectDatabase(file, { seedDemo: false });
  inTransaction(db, () => {
    db.prepare("INSERT INTO employees(code,full_name,email,role) VALUES('NV-TN','Cán bộ thử nghiệm',?,'MANAGER')").run(MANAGER.email);
    const manager = randomUUID();
    db.prepare("INSERT INTO accounts(id,email,password_hash,role,employee_code) VALUES(?,?,?,'MANAGER','NV-TN')")
      .run(manager, MANAGER.email, hashPassword(MANAGER.password));
    for (const [code, capacity, fee] of [['P6', 6, 1050000], ['P8', 8, 730000], ['P10', 10, 550000]]) {
      db.prepare('INSERT INTO room_types(code,name,capacity,monthly_fee) VALUES(?,?,?,?)').run(code, `Phòng ${capacity} người`, capacity, fee);
    }
    const insert = (table, columns) => {
      const statement = db.prepare(`INSERT INTO ${table}(${columns.join(',')}) VALUES(${columns.map(() => '?').join(',')})`);
      return row => statement.run(...columns.map(c => (row[c] === '' || row[c] === undefined ? null : row[c])));
    };
    data.buildings.forEach(insert('buildings', ['code', 'name', 'gender_policy', 'floors', 'status']));
    data.rooms.forEach(insert('rooms', ['code', 'building_code', 'room_type_code', 'floor', 'status']));
    data.beds.forEach(insert('beds', ['code', 'room_code', 'bed_number', 'status']));
    const names = table => new Map(db.prepare(`SELECT code,name FROM ${table}`).all().map(r => [r.code, r.name]));
    const schools = names('schools'), programs = names('programs'), provinces = names('provinces');
    const addStudent = insert('students', ['code', 'full_name', 'email', 'birth_date', 'gender', 'faculty', 'cohort', 'hometown_province',
      'priority_group', 'training_score', 'phone', 'program', 'school_code', 'program_code', 'province_code', 'commune_code']);
    // Schema chưa có cột quốc gia: người nước ngoài được ghi tên nước vào hometown_province, province_code để trống.
    for (const s of data.students) addStudent({ ...s, faculty: schools.get(s.school_code), program: programs.get(s.program_code),
      hometown_province: s.province_code ? provinces.get(s.province_code) : COUNTRIES[s.country_code] });

    const usable = db.prepare(`SELECT COUNT(*) n FROM beds be JOIN rooms r ON r.code=be.room_code JOIN buildings b ON b.code=r.building_code
      WHERE be.status='TRONG' AND r.status='BINH_THUONG' AND b.status='HOAT_DONG'`).get().n;
    const addRound = db.prepare(`INSERT INTO registration_rounds(code,title,semester,academic_year,opens_at,closes_at,quota,allowed_group,status)
      VALUES(?,?,1,?,?,?,?,'TAT_CA','DA_DONG')`);
    addRound.run('DOT-CU', 'Đợt trước', '2025-2026', '2025-08-01T00:00:00.000Z', '2025-08-20T00:00:00.000Z', Math.max(1, data.residents.length));
    addRound.run(ROUND, 'Đợt thử nghiệm', '2026-2027', '2026-08-10T01:00:00.000Z', '2026-08-20T01:00:00.000Z', Math.max(1, usable));
    const addApplication = insert('applications', ['code', 'student_code', 'round_code', 'room_type_code', 'submitted_at', 'status']);
    const addContract = insert('dorm_contracts', ['code', 'application_code', 'student_code', 'bed_code', 'status', 'created_by', 'created_at']);
    data.residents.forEach((r, i) => {
      addApplication({ ...r, code: `HS-CU-${i + 1}`, round_code: 'DOT-CU', submitted_at: '2025-08-05T00:00:00.000Z', status: 'DAT' });
      addContract({ ...r, code: `HD-CU-${i + 1}`, application_code: `HS-CU-${i + 1}`, status: 'CON_HIEU_LUC', created_by: manager, created_at: '2025-08-21T00:00:00.000Z' });
    });
    data.applications.forEach(a => addApplication({ ...a, round_code: ROUND }));
  });
  return db;
}

// ---------------------------------------------------------------- Kiểm tra ràng buộc, độc lập với thuật toán
/**
 * Đọc bảng allocation_details rồi đối chiếu với dữ liệu gốc bằng SQL; không dùng hàm nào của allocation-engine.js.
 * initialBeds: trạng thái giường TRƯỚC khi chạy, vì xác nhận phương án làm đổi trạng thái.
 */
export function auditPlan(db, planCode, initialBeds, roundCode = ROUND) {
  const count = (sql, ...args) => db.prepare(sql).get(...args).n;
  const placed = `FROM allocation_details d JOIN applications a ON a.code=d.application_code JOIN students s ON s.code=a.student_code
    JOIN beds be ON be.code=d.bed_code JOIN rooms r ON r.code=be.room_code JOIN buildings b ON b.code=r.building_code
    JOIN room_types rt ON rt.code=r.room_type_code WHERE d.plan_code='${planCode}' AND d.bed_code IS NOT NULL`;
  const rows = db.prepare(`SELECT d.bed_code, be.room_code ${placed}`).all();
  const before = new Map(initialBeds.map(b => [b.code, b]));
  const people = new Map();
  for (const b of initialBeds) if (b.status === 'DANG_O' || b.status === 'GIU_CHO') people.set(b.room_code, (people.get(b.room_code) ?? 0) + 1);
  for (const r of rows) people.set(r.room_code, (people.get(r.room_code) ?? 0) + 1);
  const capacity = new Map(db.prepare('SELECT r.code, rt.capacity c FROM rooms r JOIN room_types rt ON rt.code=r.room_type_code').all().map(r => [r.code, r.c]));
  return {
    // Ở tòa khác giới chỉ hợp lệ khi phòng trống hoàn toàn trước khi xếp và được phép dùng chung.
    'Dùng phòng khác giới tòa khi không được phép': db.prepare(`SELECT be.room_code, r.is_shared ${placed} AND s.gender<>b.gender_policy`).all()
      .filter(r => !r.is_shared || initialBeds.some(b => b.room_code === r.room_code && (b.status === 'DANG_O' || b.status === 'GIU_CHO'))).length,
    'Phòng lẫn nam nữ (kể cả người đang ở)': count(`SELECT COUNT(*) n FROM (SELECT room_code FROM (
        SELECT be.room_code, s.gender ${placed}
        UNION SELECT be.room_code, s.gender FROM dorm_contracts c JOIN beds be ON be.code=c.bed_code JOIN students s ON s.code=c.student_code WHERE c.status IN ${ACTIVE})
        GROUP BY room_code HAVING COUNT(DISTINCT gender)>1)`),
    'Sai loại phòng': count(`SELECT COUNT(*) n ${placed} AND a.room_type_code<>r.room_type_code`),
    'Phòng vượt sức chứa': [...people].filter(([room, k]) => k > capacity.get(room)).length,
    'Giường trùng': rows.length - new Set(rows.map(r => r.bed_code)).size,
    'Sinh viên trùng': count(`SELECT COUNT(*)-COUNT(DISTINCT a.student_code) n ${placed}`),
    'Giường không trống trước khi xếp': rows.filter(r => before.get(r.bed_code)?.status !== 'TRONG').length,
    'Phòng hoặc tòa không hoạt động': count(`SELECT COUNT(*) n ${placed} AND (r.status<>'BINH_THUONG' OR b.status<>'HOAT_DONG')`),
    'Hồ sơ không đạt': count(`SELECT COUNT(*) n ${placed} AND a.status<>'DAT'`),
    'Hồ sơ sai đợt': count(`SELECT COUNT(*) n ${placed} AND a.round_code<>?`, roundCode),
    'Vượt chỉ tiêu': Math.max(0, rows.length - count('SELECT quota n FROM registration_rounds WHERE code=?', roundCode)),
    'Hồ sơ Đạt không được xếp giường': count(`SELECT COUNT(*) n FROM applications a WHERE a.round_code=? AND a.status='DAT'
        AND NOT EXISTS (SELECT 1 FROM allocation_details d WHERE d.plan_code=? AND d.application_code=a.code AND d.bed_code IS NOT NULL)`, roundCode, planCode)
  };
}
