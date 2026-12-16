/**
 * Đọc dữ liệu đầu vào của thuật toán phân phòng từ CSDL. CHỈ SELECT.
 * Dùng chung cho API (api.js) và script thử nghiệm (scripts/try-allocation.mjs).
 */

/** Q1 – Hồ sơ Đạt của đợt, chưa từng có hợp đồng, sinh viên chưa ở nội trú theo đợt khác. Thứ tự chỉ để hiển thị. */
const APPLICATIONS_SQL = `
  SELECT a.code, a.student_code, a.round_code, a.submitted_at, a.room_type_code, a.preferred_building,
         s.full_name, s.gender, s.priority_group, s.faculty, s.program, s.cohort, s.hometown_province,
         s.school_code, s.program_code, s.province_code, s.commune_code
  FROM applications a
  JOIN students s ON s.code = a.student_code
  WHERE a.round_code = ? AND a.status = 'DAT'
    -- Hồ sơ đã từng có hợp đồng (kể cả đã hủy vì không nhận phòng) không quay lại hàng đợi.
    AND NOT EXISTS (SELECT 1 FROM dorm_contracts c WHERE c.application_code = a.code)
    AND NOT EXISTS (SELECT 1 FROM dorm_contracts c WHERE c.student_code = a.student_code
                    AND c.status IN ('CHO_NHAN_PHONG','CON_HIEU_LUC'))
  ORDER BY a.submitted_at, a.code`;

/** Q2 – Giường trống trong phòng và tòa đang hoạt động, kèm giới tính hiện tại, sức chứa, số giường đã có người và
 *  số thứ tự các giường bảo trì của phòng (chỉ để hiển thị). */
const BEDS_SQL = `
  SELECT be.code, be.room_code, be.bed_number, be.status,
         r.room_type_code, r.floor, r.building_code, g.gender AS gender_policy, g.can_lend, rt.capacity,
         (SELECT COUNT(*) FROM beds o WHERE o.room_code = r.code
            AND o.status IN ('GIU_CHO','DANG_O')) AS occupied_beds,
         (SELECT GROUP_CONCAT(o.bed_number, ', ') FROM beds o WHERE o.room_code = r.code
            AND o.status = 'BAO_TRI') AS maintenance_beds
  FROM beds be
  JOIN rooms r ON r.code = be.room_code
  JOIN buildings b ON b.code = r.building_code
  JOIN room_types rt ON rt.code = r.room_type_code
  JOIN room_gender g ON g.room_code = r.code
  WHERE be.status = 'TRONG' AND r.status = 'BINH_THUONG' AND b.status = 'HOAT_DONG'
  ORDER BY r.code, be.bed_number`;

/** Q3 – Người đang ở hoặc chờ nhận phòng, trong những phòng còn giường trống (thành viên cố định). */
const RESIDENTS_SQL = `
  SELECT be.room_code, s.code AS student_code, s.full_name, s.faculty, s.program, s.cohort, s.hometown_province,
         s.school_code, s.program_code, s.province_code, s.commune_code
  FROM dorm_contracts c
  JOIN beds be ON be.code = c.bed_code
  JOIN students s ON s.code = c.student_code
  WHERE c.status IN ('CHO_NHAN_PHONG','CON_HIEU_LUC')
    AND EXISTS (SELECT 1 FROM beds f WHERE f.room_code = be.room_code AND f.status = 'TRONG')
  ORDER BY be.room_code, be.bed_number`;

/** Q4 – Số hợp đồng đang hiệu lực của đợt, để tính chỉ tiêu còn lại. */
const CONFIRMED_SQL = `
  SELECT COUNT(*) AS n FROM dorm_contracts c
  JOIN applications a ON a.code = c.application_code
  WHERE a.round_code = ? AND c.status IN ('CHO_NHAN_PHONG','CON_HIEU_LUC')`;

/** Q5 – Danh mục, để lấy vùng và để tra tên → mã cho hồ sơ cũ chưa có mã. */
const PROVINCES_SQL = `
  SELECT name, code, region_code FROM provinces
  UNION ALL
  SELECT pa.name, p.code, p.region_code FROM province_aliases pa JOIN provinces p ON p.code = pa.province_code`;
const SCHOOLS_SQL = 'SELECT name, code FROM schools';
const PROGRAMS_SQL = 'SELECT name, code, school_code FROM programs';

const nameKey = name => String(name ?? '').normalize('NFC').toLowerCase()
  .replace(/^\s*(tỉnh|thành phố|tp\.?|trường|khoa|viện)\s+/, '').replace(/\s+/g, ' ').trim();

/** Tra theo mã trước, rồi theo tên. Tên không nhận ra được ghi lại và coi như thiếu dữ liệu. */
function createLookup(rows) {
  const byCode = new Map(rows.map(row => [row.code, row]));
  const byName = new Map(rows.map(row => [nameKey(row.name), row]));
  const unmatched = new Set();
  const find = (code, name) => {
    const row = byCode.get(code) ?? byName.get(nameKey(name));
    if (!row && name) unmatched.add(name);
    return row;
  };
  return { find, unmatched };
}

export function loadAllocationInput(db, round) {
  const provinces = createLookup(db.prepare(PROVINCES_SQL).all());
  const schools = createLookup(db.prepare(SCHOOLS_SQL).all());
  const programs = createLookup(db.prepare(PROGRAMS_SQL).all());
  const withCodes = person => {
    const province = provinces.find(person.province_code, person.hometown_province);
    const program = programs.find(person.program_code, person.program);
    const school = program?.school_code ?? schools.find(person.school_code, person.faculty)?.code;
    return { ...person, province_code: province?.code ?? null, region_code: province?.region_code ?? null,
      program_code: program?.code ?? null, school_code: school ?? null };
  };
  const confirmed = db.prepare(CONFIRMED_SQL).get(round.code).n;
  return {
    eligible: db.prepare(APPLICATIONS_SQL).all(round.code).map(withCodes),
    beds: db.prepare(BEDS_SQL).all(),
    residents: db.prepare(RESIDENTS_SQL).all().map(withCodes),
    confirmed,
    remainingQuota: Math.max(0, round.quota - confirmed),
    unmatched: { 'tỉnh': [...provinces.unmatched], 'trường/khoa': [...schools.unmatched], 'ngành': [...programs.unmatched] }
  };
}
