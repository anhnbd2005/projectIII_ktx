import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth.js';

export function inTransaction(db, action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../db/migrations');

// Keep SQL schema changes in numbered files, never silently rewrite an existing DB.
export function applyMigrations(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    checksum TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`);
  const migrations = fs.readdirSync(MIGRATIONS_DIR)
    .filter(name => /^\d{3}_[a-z0-9_]+\.sql$/.test(name)).sort();
  for (const filename of migrations) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, filename), 'utf8').replace(/\r\n/g, '\n');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const version = filename.replace(/\.sql$/, '');
    const existing = db.prepare('SELECT checksum FROM schema_migrations WHERE version=?').get(version);
    if (existing) {
      if (existing.checksum !== checksum) {
        throw new Error(`Migration ${version} was modified after execution. Create a new migration instead.`);
      }
      continue;
    }
    inTransaction(db, () => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations(version,checksum,applied_at) VALUES(?,?,?)')
        .run(version, checksum, new Date().toISOString());
    });
  }
}

export function connectDatabase(filename, demoConfig = {}) {
  fs.mkdirSync(path.dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
    applyMigrations(db);
    if (demoConfig?.seedDemo) {
      if (process.env.NODE_ENV === 'production') throw new Error('Demo seed is disabled in production.');
      seedDemo(db, demoConfig);
    }
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function getMigrationStatus(db) {
  return db.prepare('SELECT version, applied_at FROM schema_migrations ORDER BY version').all();
}

const BASE_DEMO_PROGRAMS = [['SV001','IT1'],['SV002','EE1'],['SV003','IT2']];

function seedDemo(db, c) {
  if (!c.demoAdminPassword || !c.demoManagerPassword || !c.demoOperationsPassword || !c.demoStudentPassword) {
    throw new Error('SEED_DEMO=true: can dien du mat khau tai khoan mau trong .env');
  }
  const hasBaseDemo = db.prepare('SELECT COUNT(*) AS total FROM accounts').get().total > 0;
  if (!hasBaseDemo) inTransaction(db, () => {
    const employee = db.prepare('INSERT INTO employees(code,full_name,email,role) VALUES(?,?,?,?)');
    employee.run('NV000', 'Quản trị hệ thống', 'admin@ktx.local', 'ADMIN');
    employee.run('NV001', 'Cán bộ KTX', 'canbo@ktx.local', 'MANAGER');

    const student = db.prepare(`INSERT INTO students
      (code,full_name,email,birth_date,gender,faculty,cohort,hometown_province,priority_group,training_score,phone)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
    student.run('SV001','Nguyễn Minh Anh','sv01@ktx.local','2007-05-04','NAM','Công nghệ thông tin','K70','Hà Nội','THUONG',85,'0900000001');
    student.run('SV002','Trần Thị Lan','sv02@ktx.local','2007-04-03','NU','Điện - Điện tử','K70','Hải Phòng','THUONG',90,'0900000002');
    student.run('SV003','Lê Hoàng Nam','sv03@ktx.local','2006-12-02','NAM','Công nghệ thông tin','K69','Nghệ An','UT2',80,'0900000003');
    for (const [studentCode, programCode] of BASE_DEMO_PROGRAMS) linkDemoStudent(db,studentCode,programCode);

    const account = db.prepare(`INSERT INTO accounts
      (id,email,password_hash,role,student_code,employee_code) VALUES(?,?,?,?,?,?)`);
    account.run(randomUUID(),'admin@ktx.local',hashPassword(c.demoAdminPassword),'ADMIN',null,'NV000');
    account.run(randomUUID(),'canbo@ktx.local',hashPassword(c.demoManagerPassword),'MANAGER',null,'NV001');
    for(const [code,email] of [['SV001','sv01@ktx.local'],['SV002','sv02@ktx.local'],['SV003','sv03@ktx.local']]) {
      account.run(randomUUID(),email,hashPassword(c.demoStudentPassword),'STUDENT',code,null);
    }
    // Tên nhà theo kiểu KTX Bách khoa; phân nam/nữ và số tầng là dữ liệu mô phỏng.
    const addBuilding = db.prepare('INSERT INTO buildings(code,name,gender_policy,floors,status) VALUES(?,?,?,?,?)');
    for (const row of [
      // Bản demo chỉ dùng 2 tầng mỗi nhà cho gọn (phòng tầng 1: x01–x02, tầng 2: x01).
      ['B5','Nhà B5','NAM',2,'HOAT_DONG'],
      ['B6','Nhà B6','NAM',2,'HOAT_DONG'],
      ['B10','Nhà B10','NAM',2,'HOAT_DONG'],
      ['B9','Nhà B9','NU',2,'HOAT_DONG'],
      ['B13','Nhà B13','NU',2,'HOAT_DONG']
    ]) addBuilding.run(...row);
    // Loại phòng và tiền ở/tháng theo Thông báo 90/TB-DVHT (12/8/2026) của KTX ĐHBK Hà Nội:
    // phòng 6/8/10 người, vệ sinh khép kín, nóng lạnh, điều hòa. Định mức điện nước là thông số mô phỏng.
    const roomTypes = [
      ['P6','Phòng 6 người – khép kín, điều hòa',6,1050000,20,3],
      ['P8','Phòng 8 người – khép kín, điều hòa',8,730000,20,3],
      ['P10','Phòng 10 người – khép kín, điều hòa',10,550000,20,3]
    ];
    const addType = db.prepare('INSERT INTO room_types(code,name,capacity,monthly_fee,electricity_allowance,water_allowance) VALUES(?,?,?,?,?,?)');
    for (const row of roomTypes) addType.run(...row);
    const capacityOf = Object.fromEntries(roomTypes.map(([code,,capacity]) => [code, capacity]));
    const addRoom = db.prepare('INSERT INTO rooms(code,building_code,room_type_code,floor) VALUES(?,?,?,?)');
    const addBed = db.prepare('INSERT INTO beds(code,room_code,bed_number) VALUES(?,?,?)');
    for(const [code,building,type,floor] of [
      // Mỗi phân đoạn (loại phòng × giới tính) đúng 2 phòng → cân bằng và vét cạn được để kiểm chứng tối ưu.
      // Nam: B5, B6, B10
      ['B5-101','B5','P8',1],['B5-102','B5','P6',1],['B5-201','B5','P10',2],
      ['B6-101','B6','P8',1],['B6-201','B6','P10',2],
      ['B10-101','B10','P6',1],
      // Nữ: B9, B13
      ['B9-101','B9','P6',1],['B9-102','B9','P8',1],['B9-201','B9','P10',2],
      ['B13-101','B13','P6',1],['B13-102','B13','P8',1],['B13-201','B13','P10',2]
    ]) {
      addRoom.run(code,building,type,floor);
      for(let number=1;number<=capacityOf[type];number++)addBed.run(`${code}-${number}`,code,number);
    }
    const now = Date.now();
    const opens = new Date(now - 86400_000).toISOString();
    const closes = new Date(now + 14 * 86400_000).toISOString();
    db.prepare(`INSERT INTO registration_rounds
      (code,title,semester,academic_year,opens_at,closes_at,quota,allowed_group,status)
      VALUES (?,?,?,?,?,?,?,?,?)`)
      .run('DOT-DEMO','Đợt đăng ký nội trú học kỳ 1',1,'2026-2027',opens,closes,6,'TAT_CA','DANG_MO');
    db.prepare(`INSERT INTO applications
      (code,student_code,round_code,room_type_code,preferred_building,evidence,submitted_at,status)
      VALUES(?,?,?,?,?,?,?,?)`)
      .run('HS-DEMO-01','SV001','DOT-DEMO','P6',null,null,new Date(now - 1800_000).toISOString(),'CHO_DUYET');
  });
  const hasOperations = db.prepare("SELECT 1 FROM accounts WHERE role='OPERATOR' LIMIT 1").get();
  if (!hasOperations) inTransaction(db, () => {
    db.prepare('INSERT OR IGNORE INTO employees(code,full_name,email,role) VALUES(?,?,?,?)')
      .run('NV002','Nhân viên vận hành – kế toán','vanhanh@ktx.local','OPERATOR');
    const employee = db.prepare("SELECT code FROM employees WHERE code='NV002'").get();
    if (employee) db.prepare(`INSERT OR IGNORE INTO accounts
      (id,email,password_hash,role,student_code,employee_code) VALUES(?,?,?,?,?,?)`)
      .run(randomUUID(),'vanhanh@ktx.local',hashPassword(c.demoOperationsPassword),'OPERATOR',null,'NV002');
  });
}

// Dữ liệu demo cho đợt DOT-ALGO-DEMO: 98 hồ sơ DAT. Mỗi cặp (loại phòng, giới tính) có 2 phòng.
// Mỗi nhóm gồm vài "cụm" sinh viên giống nhau về khoa/quê/khóa, nộp xen kẽ nhau.
// P6 nam có 14 hồ sơ nên có thêm phòng thứ ba (B10-102, xem seedAllocationDemoData).
const ALG_SEGMENTS = [
  { gender:'NAM', type:'P6', clusters:[   // 14 SV · 2 phòng × 6
    [5,'Công nghệ thông tin','Hà Nội','K70'], [5,'Cơ khí','Nghệ An','K69'], [4,'Điện - Điện tử','Thanh Hóa','K70'] ] },
  { gender:'NU', type:'P6', clusters:[    // 12 SV · 2 phòng × 6
    [5,'Kinh tế','Hải Phòng','K70'], [4,'Hóa học','Ninh Bình','K69'], [3,'Công nghệ thông tin','Hà Nội','K70'] ] },
  { gender:'NAM', type:'P8', clusters:[   // 16 SV · 2 phòng × 8
    [7,'Công nghệ thông tin','Hà Nội','K70'], [5,'Cơ khí','Hà Nội','K69'], [4,'Điện - Điện tử','Thanh Hóa','K71'] ] },
  { gender:'NU', type:'P8', clusters:[    // 16 SV · 2 phòng × 8
    [7,'Kinh tế','Hải Phòng','K70'], [5,'Hóa học','Ninh Bình','K69'], [4,'Công nghệ thông tin','Hải Phòng','K71'] ] },
  { gender:'NAM', type:'P10', clusters:[  // 20 SV · 2 phòng × 10
    [9,'Cơ khí','Thanh Hóa','K71'], [7,'Hóa học','Ninh Bình','K70'], [4,'Công nghệ thông tin','Hà Nội','K70'] ] },
  { gender:'NU', type:'P10', clusters:[   // 20 SV · 2 phòng × 10
    [9,'Công nghệ thông tin','Hà Nội','K70'], [6,'Hóa học','Hà Nội','K69'], [5,'Kinh tế','Hưng Yên','K71'] ] }
];
const ALG_FAMILY = ['Nguyễn','Trần','Lê','Phạm','Hoàng','Vũ','Đặng','Bùi','Đỗ','Ngô','Dương','Lý'];
const ALG_MIDDLE = { NAM:['Văn','Minh','Đức','Quang','Hữu'], NU:['Thị','Thu','Ngọc','Thanh','Mai'] };
const ALG_GIVEN = {
  NAM:['An','Bình','Cường','Dũng','Giang','Hải','Hùng','Khánh','Long','Nam','Phúc','Quân','Sơn','Tâm','Tuấn','Việt'],
  NU:['Anh','Chi','Dung','Hà','Hương','Lan','Linh','Mai','Ngân','Phương','Quỳnh','Trang','Uyên','Yến']
};

// Mã ngành trong bảng programs.
const ALG_PROGRAMS = {
  'Công nghệ thông tin':['IT1','IT2'], 'Cơ khí':['ME2','ME1'], 'Điện - Điện tử':['EE1','EE2'],
  'Kinh tế':['EM2','EM3'], 'Hóa học':['CH1','CH2']
};

export function allocationDemoProfiles() {
  const people = [];
  for (const segment of ALG_SEGMENTS) {
    for (const [count, faculty, hometown, cohort] of segment.clusters) {
      for (let i = 0; i < count; i += 1) {
        // Mỗi cụm có một vài thành viên lệch khóa để điểm tương thích không tuyệt đối.
        const shiftedCohort = i % 4 === 3 ? (cohort === 'K70' ? 'K69' : 'K70') : cohort;
        people.push({ gender:segment.gender, roomType:segment.type, faculty, hometown, cohort:shiftedCohort });
      }
    }
  }
  // Xáo trộn tất định (LCG) để thứ tự nộp xen kẽ các cụm.
  let state = 20261;
  const next = () => (state = (state * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = people.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [people[i], people[j]] = [people[j], people[i]];
  }
  return people.map((person, index) => {
    const n = index + 1;
    const name = `${ALG_FAMILY[(n * 7) % ALG_FAMILY.length]} ${ALG_MIDDLE[person.gender][n % 5]} ${ALG_GIVEN[person.gender][(n * 5) % ALG_GIVEN[person.gender].length]}`;
    return { ...person, code:`ALG${String(n).padStart(3,'0')}`, application:`HS-ALG-${String(n).padStart(2,'0')}`,
      name, programCode:ALG_PROGRAMS[person.faculty][n % 2], score: 70 + ((n * 37) % 26) };
  });
}

/** Gán mã danh mục cho sinh viên demo. Bỏ qua người đã có mã, nên không ghi đè dữ liệu đã nhập. */
function linkDemoStudent(db, studentCode, programCode) {
  db.prepare(`UPDATE students SET school_code=s.code, faculty=s.name, program_code=p.code, program=p.name
    FROM programs p JOIN schools s ON s.code=p.school_code
    WHERE students.code=? AND students.school_code IS NULL AND p.code=?`).run(studentCode,programCode);
  db.prepare(`UPDATE students SET province_code=v.code FROM provinces v
    WHERE students.code=? AND students.province_code IS NULL AND v.name=students.hometown_province`).run(studentCode);
}

export function seedAllocationDemoData(db) {
  inTransaction(db, () => {
    for (const [studentCode, programCode] of BASE_DEMO_PROGRAMS) linkDemoStudent(db,studentCode,programCode);
    const now = Date.now();
    const profiles = allocationDemoProfiles();
    // 14 nam đăng ký P6: thêm phòng thứ ba để mọi hồ sơ của đợt demo đều có chỗ.
    db.prepare("INSERT OR IGNORE INTO rooms(code,building_code,room_type_code,floor) VALUES('B10-102','B10','P6',1)").run();
    const addBed = db.prepare("INSERT OR IGNORE INTO beds(code,room_code,bed_number) VALUES(?,'B10-102',?)");
    for (let number = 1; number <= 6; number += 1) addBed.run(`B10-102-${number}`,number);
    db.prepare(`INSERT OR IGNORE INTO registration_rounds
      (code,title,semester,academic_year,opens_at,closes_at,quota,allowed_group,status)
      VALUES('DOT-ALGO-DEMO','Đợt phân phòng học kỳ 1 năm học 2026–2027',1,'2026-2027',?,?,100,'TAT_CA','DA_DONG')`)
      .run(new Date(now - 30 * 86400_000).toISOString(),new Date(now - 86400_000).toISOString());
    const addStudent = db.prepare(`INSERT OR IGNORE INTO students
      (code,full_name,email,birth_date,gender,faculty,cohort,hometown_province,priority_group,training_score,phone)
      VALUES(?,?,?,NULL,?,?,?,?, 'THUONG',?,NULL)`);
    const addApplication = db.prepare(`INSERT OR IGNORE INTO applications
      (code,student_code,round_code,room_type_code,preferred_building,evidence,submitted_at,status)
      VALUES(?,?,'DOT-ALGO-DEMO',?,NULL,NULL,?,'DAT')`);
    profiles.forEach((p, index) => {
      // K71 là tân sinh viên năm 2026: kỳ đầu tiên chưa có điểm rèn luyện.
      addStudent.run(p.code,p.name,`${p.code.toLowerCase()}@demo.local`,p.gender,p.faculty,p.cohort,p.hometown,
        p.cohort === 'K71' ? null : p.score);
      linkDemoStudent(db,p.code,p.programCode);
      addApplication.run(p.application,p.code,p.roomType,
        new Date(now - 20 * 86400_000 + index * 20 * 60_000).toISOString());
    });
  });
}
