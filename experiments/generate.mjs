/**
 * Sinh dữ liệu mô phỏng cho thực nghiệm phân phòng. Tất định: cùng (n, seed) → cùng dữ liệu.
 *
 * Mọi tỉ lệ dưới đây là GIẢ ĐỊNH MÔ PHỎNG, không phải số liệu thống kê của trường.
 * Số phòng được tính từ nhu cầu KỲ VỌNG (theo tỉ lệ giả định), trước khi bốc ngẫu nhiên người đăng ký, giống
 * thực tế KTX chuẩn bị phòng trước đợt. Vì vậy tổng giường luôn đủ, còn từng nhóm có thể thừa hoặc thiếu.
 */
export const ASSUMPTIONS = {
  bedSlack: 0.05,            // giường dự phòng trên nhu cầu kỳ vọng của mỗi nhóm
  partialRoomRate: 0.15,     // tỉ lệ phòng đã có người ở từ đợt trước
  bedMaintenanceRate: 0.015, // tỉ lệ giường đang bảo trì
  rejectedRate: 0.04,        // hồ sơ KHÔNG ĐẠT nộp thêm, phải bị loại
  foreignRate: 0.02,
  roomTypes: { P6: 0.30, P8: 0.40, P10: 0.30 },
  cohorts: { K71: 0.45, K70: 0.25, K69: 0.17, K68: 0.10, K67: 0.03 },
  // [tỉ trọng sinh viên, tỉ lệ nữ]
  schools: {
    ORG01: [0.10, 0.55], ORG02: [0.02, 0.50], ORG03: [0.20, 0.15], ORG04: [0.11, 0.65], ORG05: [0.05, 0.75],
    ORG06: [0.20, 0.08], ORG07: [0.19, 0.15], ORG08: [0.04, 0.30], ORG09: [0.06, 0.30], ORG10: [0.03, 0.20]
  },
  standardProgramWeight: 2, // ngành chuẩn đông gấp đôi chương trình tiên tiến
  // Trọng số quê quán theo mã tỉnh; tỉnh không liệt kê = 0,3
  provinces: {
    '38': 13, '40': 12, '37': 13, '33': 11, '31': 9, '24': 8, '25': 8, '42': 6, '01': 5, '22': 4, '19': 4,
    '44': 2, '15': 2, '08': 2, '20': 1.5, '14': 1.5, '04': 1, '11': 0.6, '12': 0.4, '46': 0.6, '48': 0.6
  },
  remoteProvinces: ['04', '08', '11', '12', '14', '15', '20'], // tỉ lệ UT2 cao hơn
  foreignCountries: { LA: 0.5, KH: 0.35, MN: 0.15 }
};
export const COUNTRIES = { VN: 'Việt Nam', LA: 'Lào', KH: 'Campuchia', MN: 'Mông Cổ' };
const CAPACITY = { P6: 6, P8: 8, P10: 10 };
const BIRTH_YEAR = { K71: 2008, K70: 2007, K69: 2006, K68: 2005, K67: 2004 };
const FAMILY = { Nguyễn: 38, Trần: 11, Lê: 9, Phạm: 7, Hoàng: 5, Vũ: 4, Đặng: 2, Bùi: 2, Đỗ: 2, Ngô: 1, Dương: 1, Đinh: 1 };
const MIDDLE = { NAM: ['Văn','Minh','Đức','Quang','Hữu','Tuấn','Hoàng','Quốc'], NU: ['Thị','Thu','Ngọc','Thanh','Mai','Phương','Khánh'] };
const GIVEN = {
  NAM: ['An','Bình','Cường','Dũng','Giang','Hải','Hiếu','Hùng','Huy','Khánh','Long','Nam','Phúc','Quân','Sơn','Thắng','Trung','Tuấn','Việt'],
  NU: ['Anh','Chi','Dung','Hà','Hiền','Hương','Lan','Linh','Ly','Mai','Ngân','Nhung','Phương','Quỳnh','Trang','Uyên','Yến']
};

function random(text) {
  let state = 2166136261;
  for (let i = 0; i < text.length; i += 1) state = Math.imul(state ^ text.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param catalog { programs, provinces, communes } đọc từ bảng danh mục của dự án */
export function generate({ n, seed }, catalog) {
  const next = random(`du-lieu|${seed}|${n}`);
  const pick = list => list[Math.floor(next() * list.length)];
  const weighted = table => {
    const entries = Object.entries(table);
    let x = next() * entries.reduce((sum, [, w]) => sum + w, 0);
    for (const [key, w] of entries) if ((x -= w) < 0) return key;
    return entries.at(-1)[0];
  };
  const A = ASSUMPTIONS;
  const schoolWeights = Object.fromEntries(Object.entries(A.schools).map(([k, [w]]) => [k, w]));
  const programWeights = {};
  for (const p of catalog.programs) (programWeights[p.school_code] ??= {})[p.code] = p.is_standard ? A.standardProgramWeight : 1;
  const provinceWeights = Object.fromEntries(catalog.provinces.map(p => [p.code, A.provinces[p.code] ?? 0.3]));
  const communesOf = {};
  for (const c of catalog.communes) (communesOf[c.province_code] ??= []).push(c.code);

  // ---- Phòng và giường
  const female = Object.values(A.schools).reduce((sum, [w, f]) => sum + w * f, 0);
  const rooms = [], beds = [], buildings = [], occupiedBeds = [];
  for (const [gender, share] of [['NAM', 1 - female], ['NU', female]]) {
    const list = [];
    for (const [type, typeShare] of Object.entries(A.roomTypes)) {
      const target = n * share * typeShare * (1 + A.bedSlack);
      for (let free = 0; free < target;) {
        const capacity = CAPACITY[type];
        const occupied = next() < A.partialRoomRate ? 1 + Math.floor(next() * (capacity - 1)) : 0;
        const statuses = Array.from({ length: capacity }, (_, i) =>
          (i < occupied ? 'DANG_O' : next() < A.bedMaintenanceRate ? 'BAO_TRI' : 'TRONG'));
        free += statuses.filter(s => s === 'TRONG').length;
        list.push({ type, statuses, status: 'BINH_THUONG' });
      }
    }
    // Mỗi giới một phòng trống đang bảo trì: không được dùng và không tính vào số giường.
    list.push({ type: 'P8', statuses: Array(8).fill('TRONG'), status: 'BAO_TRI' });
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(next() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    // Tòa 5 tầng × 8 phòng (theo buildings.csv).
    list.forEach((room, index) => {
      const building = `TN-${gender === 'NAM' ? 'M' : 'F'}${Math.floor(index / 40) + 1}`;
      if (index % 40 === 0) buildings.push({ code: building, name: `Tòa thử nghiệm ${building.slice(3)}`, gender_policy: gender, floors: 5, status: 'HOAT_DONG' });
      const floor = Math.floor((index % 40) / 8) + 1;
      const code = `${building}-${floor}0${(index % 8) + 1}`;
      rooms.push({ code, building_code: building, room_type_code: room.type, floor, status: room.status });
      room.statuses.forEach((status, i) => {
        const bed = { code: `${code}-${i + 1}`, room_code: code, bed_number: i + 1, status };
        beds.push(bed);
        if (status === 'DANG_O') occupiedBeds.push({ bed: bed.code, gender, type: room.type });
      });
    });
  }

  // ---- Sinh viên
  const students = [], applications = [];
  const addStudent = fixed => {
    const index = students.length + 1;
    let school, gender;
    do { // người đang ở: lấy mẫu có điều kiện theo giới tính của phòng
      school = weighted(schoolWeights);
      gender = next() < A.schools[school][1] ? 'NU' : 'NAM';
    } while (fixed?.gender && gender !== fixed.gender);
    let cohort;
    do cohort = weighted(A.cohorts); while (fixed && cohort === 'K71');
    const country = next() < A.foreignRate ? weighted(A.foreignCountries) : 'VN';
    const province = country === 'VN' ? weighted(provinceWeights) : '';
    const remote = A.remoteProvinces.includes(province);
    const x = next();
    const priority = country !== 'VN' ? 'THUONG' : x < 0.05 ? 'UT1' : x < (remote ? 0.65 : 0.13) ? 'UT2' : cohort === 'K71' ? 'UT3' : 'THUONG';
    const code = `TN${String(index).padStart(5, '0')}`;
    const pad = value => String(value).padStart(2, '0');
    students.push({
      code, full_name: `${weighted(FAMILY)} ${pick(MIDDLE[gender])} ${pick(GIVEN[gender])}`,
      email: `${code.toLowerCase()}@sv.example.edu.vn`,
      birth_date: `${BIRTH_YEAR[cohort]}-${pad(1 + Math.floor(next() * 12))}-${pad(1 + Math.floor(next() * 28))}`,
      gender, priority_group: priority, school_code: school, program_code: weighted(programWeights[school]), cohort,
      commune_code: province ? pick(communesOf[province]) : '', province_code: province, country_code: country,
      training_score: cohort === 'K71' ? '' : Math.round(65 + next() * 30), phone: `0900${String(index).padStart(6, '0')}`
    });
    return code;
  };
  const residents = occupiedBeds.map(item => ({ student_code: addStudent(item), bed_code: item.bed, room_type_code: item.type }));

  const opens = Date.UTC(2026, 7, 10, 1), days = 10;
  const addApplication = status => {
    const student = addStudent();
    applications.push({ code: '', student_code: student, room_type_code: weighted(A.roomTypes), status,
      // Dồn nhiều vào những ngày đầu.
      submitted_at: new Date(opens + Math.floor(next() ** 1.8 * days * 86400e3)).toISOString() });
  };
  for (let i = 0; i < n; i += 1) addApplication('DAT');
  for (let i = 0; i < Math.round(n * A.rejectedRate); i += 1) addApplication('KHONG_DAT');
  applications.sort((a, b) => (a.submitted_at < b.submitted_at ? -1 : a.submitted_at > b.submitted_at ? 1 : a.student_code < b.student_code ? -1 : 1));
  applications.forEach((a, i) => { a.code = `HS-TN-${String(i + 1).padStart(5, '0')}`; });
  return { buildings, rooms, beds, students, residents, applications };
}
