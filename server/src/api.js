import { randomBytes, randomUUID } from 'node:crypto';
import { createSession, expireSession, sessionCookie, clearSessionCookie, sessionUser, verifyPassword, hashPassword } from './auth.js';
import { inTransaction } from './db.js';
import { loadAllocationInput } from './allocation-data.js';
import { DEFAULT_WEIGHTS, checkFeasibility, runAllocation } from './allocation-engine.js';
import { MoveError, boardRooms, moveStudent } from './allocation-move.js';

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (message, status = 400) => { throw new ApiError(status, message); };
const managers = new Set(['ADMIN','MANAGER']);
const operations = new Set(['OPERATOR','TECHNICIAN','ACCOUNTANT']);
const portalRoles = {
  STUDENT: new Set(['STUDENT']),
  MANAGEMENT: managers,
  OPERATIONS: operations
};

function text(value, field, { max = 100, required = true } = {}) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (required && !result) bad(`${field} không được để trống`);
  if (result.length > max) bad(`${field} không được vượt quá ${max} ký tự`);
  return result || null;
}
function code(value, field) {
  const result = text(value, field, { max: 30 });
  if (!/^[A-Za-z0-9_-]+$/.test(result)) bad(`${field} chỉ dùng chữ, số, dấu - hoặc _`);
  return result.toUpperCase();
}
function choice(value, allowed, field) {
  if (!allowed.includes(value)) bad(`${field} không hợp lệ`);
  return value;
}
function intValue(value, field, min, max = 100_000) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') bad(`${field} không hợp lệ`);
  const num = Number(value);
  if (!Number.isSafeInteger(num) || num < min || num > max) bad(`${field} phải là số nguyên từ ${min} đến ${max}`);
  return num;
}
function money(value, field) { return intValue(value, field, 0, 1_000_000_000); }
function emailValue(value) {
  const email = text(value, 'Email', { max: 120 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) bad('Email không hợp lệ');
  return email;
}
function isoValue(value, field) {
  if (typeof value !== 'string' || value.trim().length < 10) bad(`${field} không hợp lệ`);
  const d = new Date(value);
  if (Number.isNaN(d.valueOf())) bad(`${field} không hợp lệ`);
  return d.toISOString();
}
function dateValue(value, field) {
  if (value == null || value === '') return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) bad(`${field} không hợp lệ`);
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0,10) !== value) bad(`${field} không hợp lệ`);
  return value;
}
function isRequired(condition, message) { if (!condition) bad(message); }
function allowedGroup(group) { return choice(group ?? 'TAT_CA', ['TAT_CA','THUONG','UT1','UT2','UT3'], 'Nhóm đối tượng'); }
function exists(db, table, key) {
  // Table names are internal constants, never user input.
  if (!['buildings','room_types','rooms','beds','students','registration_rounds','allocation_plans'].includes(table)) throw Error('Invalid table');
  const row = db.prepare(`SELECT * FROM ${table} WHERE code = ?`).get(key);
  if (!row) bad('Không tìm thấy dữ liệu liên quan', 404);
  return row;
}
function userPublic(user) {
  return { id: user.id, email: user.email, role: user.role, student_code: user.student_code, employee_code: user.employee_code, full_name: user.full_name };
}
function send(res, status, data, headers = {}) {
  const json = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options':'nosniff', ...headers });
  res.end(json);
}
async function bodyJSON(req) {
  const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') bad('Yêu cầu phải gửi JSON');
  const chunks = []; let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > 64 * 1024) bad('Dữ liệu gửi quá lớn', 413);
    chunks.push(part);
  }
  try {
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!payload || Array.isArray(payload) || typeof payload !== 'object') throw Error('Invalid body');
    return payload;
  } catch { bad('Dữ liệu JSON không hợp lệ'); }
}
// Chống dò mật khẩu: sai 5 lần liên tiếp (theo email + địa chỉ máy) trong 15 phút → khóa đăng nhập 15 phút.
// Lưu trong bộ nhớ tiến trình; khởi động lại server sẽ xóa.
const LOGIN_MAX_FAILURES = 5, LOGIN_WINDOW_MS = 15 * 60_000, LOGIN_LOCK_MS = 15 * 60_000;
const loginFailures = new Map();
function loginLockRemaining(key) {
  const entry = loginFailures.get(key);
  if (!entry) return 0;
  const now = Date.now();
  if (entry.lockedUntil > now) return entry.lockedUntil - now;
  if (entry.lockedUntil || now - entry.first > LOGIN_WINDOW_MS) loginFailures.delete(key);
  return 0;
}
/** Ghi một lần sai; trả về số lần còn được thử trước khi bị khóa. */
function recordLoginFailure(key) {
  const now = Date.now();
  const entry = loginFailures.get(key) ?? { count: 0, first: now, lockedUntil: 0 };
  entry.count++;
  if (entry.count >= LOGIN_MAX_FAILURES) entry.lockedUntil = now + LOGIN_LOCK_MS;
  loginFailures.set(key, entry);
  if (loginFailures.size > 10_000) for (const [k, v] of loginFailures) if (now - v.first > LOGIN_WINDOW_MS && v.lockedUntil < now) loginFailures.delete(k);
  return LOGIN_MAX_FAILURES - entry.count;
}
function mustLogin(user) { if (!user) bad('Bạn cần đăng nhập', 401); }
function mustBeManager(user) { mustLogin(user); if (!managers.has(user.role)) bad('Bạn không có quyền quản lý', 403); }
function mustBeOperations(user) { mustLogin(user); if (!operations.has(user.role)) bad('Bạn không có quyền vận hành – kế toán', 403); }
function protectOrigin(req, configuredOrigin) {
  if (!['POST','PUT','PATCH','DELETE'].includes(req.method)) return;
  const source = req.headers.origin;
  if (!source) return; // Requests made outside browsers are authenticated separately.
  const host = req.headers.host || '';
  const localDev = ['http://localhost:5173', 'http://127.0.0.1:5173',
    'http://localhost:3001', 'http://127.0.0.1:3001'];
  const allowed = configuredOrigin
    ? new Set([new URL(configuredOrigin).origin])
    : new Set(localDev);
  // Same-origin requests to the local HTTP API are allowed in development.
  if (!configuredOrigin && /^(localhost|127\.0\.0\.1):\d+$/.test(host)) {
    allowed.add(`http://${host}`);
  }
  if (!allowed.has(source)) bad('Origin không được phép', 403);
}
function audit(db, user, action, entityType, entityCode, metadata = null) {
  db.prepare(`INSERT INTO audit_events
    (account_id,action,entity_type,entity_code,metadata,occurred_at) VALUES (?,?,?,?,?,?)`)
    .run(user?.id || null, action, entityType, entityCode,
      metadata == null ? null : JSON.stringify(metadata).slice(0,2000), new Date().toISOString());
}

function studentView(db, codeValue) {
  return db.prepare('SELECT * FROM students WHERE code = ?').get(codeValue);
}
function roomsList(db) {
  return db.prepare(`SELECT r.*, b.name AS building_name, b.gender_policy, g.gender AS current_gender, t.name AS room_type_name, t.capacity,
    (SELECT COUNT(*) FROM beds be WHERE be.room_code = r.code) AS total_beds,
    (SELECT COUNT(*) FROM beds be WHERE be.room_code = r.code AND be.status IN ('GIU_CHO','DANG_O')) AS occupied_beds,
    (SELECT COUNT(*) FROM beds be WHERE be.room_code = r.code AND be.status = 'TRONG') AS free_beds,
    CASE WHEN r.status='BINH_THUONG' AND b.status='HOAT_DONG' THEN
      (SELECT COUNT(*) FROM beds be WHERE be.room_code=r.code AND be.status='TRONG') ELSE 0 END AS available_beds
    FROM rooms r JOIN buildings b ON b.code = r.building_code
    JOIN room_types t ON t.code = r.room_type_code
    JOIN room_gender g ON g.room_code = r.code
    ORDER BY r.building_code, r.floor, r.code`).all();
}
function roundsList(db) {
  return db.prepare(`SELECT r.*,
    (SELECT COUNT(*) FROM applications a WHERE a.round_code = r.code) AS applications_count,
    (SELECT COUNT(*) FROM applications a WHERE a.round_code = r.code AND a.status = 'DAT') AS approved_count,
    (SELECT COUNT(*) FROM dorm_contracts c JOIN applications a ON a.code = c.application_code
      WHERE a.round_code = r.code) AS contracts_count
    FROM registration_rounds r ORDER BY r.opens_at DESC, r.code`).all().map(row => ({ ...row, ...roundTerm(row) }));
}
function applicationsList(db, user, query) {
  let sql = `SELECT a.*, s.full_name AS student_name, s.email AS student_email,
    s.gender, s.priority_group, r.title AS round_title, rt.name AS room_type_name,
    u.email AS reviewer_email,
    (SELECT c.status FROM dorm_contracts c WHERE c.application_code = a.code) AS contract_status,
    (SELECT 1 FROM dorm_contracts c WHERE c.student_code = a.student_code AND c.application_code <> a.code
      AND c.status IN ('CHO_NHAN_PHONG','CON_HIEU_LUC')) AS housed_elsewhere
    FROM applications a
    JOIN students s ON s.code = a.student_code
    JOIN registration_rounds r ON r.code = a.round_code
    JOIN room_types rt ON rt.code = a.room_type_code
    LEFT JOIN accounts u ON u.id = a.reviewed_by WHERE 1=1`;
  const params = [];
  if (user.role === 'STUDENT') {
    sql += ' AND a.student_code = ?'; params.push(user.student_code);
  } else {
    if (query.searchParams.get('round')) { sql += ' AND a.round_code = ?'; params.push(query.searchParams.get('round')); }
    if (query.searchParams.get('status')) { sql += ' AND a.status = ?'; params.push(query.searchParams.get('status')); }
  }
  sql += ' ORDER BY a.submitted_at ASC, a.code ASC';
  return db.prepare(sql).all(...params);
}

// ---------------------------------------------------------------- Hợp đồng lưu trú, hóa đơn, sửa chữa

const CONTRACT_SQL = `SELECT c.*, s.full_name, s.gender, a.round_code, rr.title AS round_title,
    be.room_code, be.bed_number, r.building_code, b.name AS building_name, rt.name AS room_type_name, rt.monthly_fee,
    (SELECT COUNT(*) FROM invoices i WHERE i.student_code=c.student_code
      AND i.payment_status IN ('CHUA_THANH_TOAN','QUA_HAN')) AS unpaid_invoices
  FROM dorm_contracts c
  JOIN students s ON s.code=c.student_code
  JOIN applications a ON a.code=c.application_code
  JOIN registration_rounds rr ON rr.code=a.round_code
  JOIN beds be ON be.code=c.bed_code
  JOIN rooms r ON r.code=be.room_code
  JOIN buildings b ON b.code=r.building_code
  JOIN room_types rt ON rt.code=r.room_type_code`;
const CONTRACT_STATUSES = ['CHO_NHAN_PHONG','CON_HIEU_LUC','DA_THANH_LY','DA_HUY'];
/** Hợp đồng đang ở (đã nhận phòng) của sinh viên; null nếu chưa ở KTX. */
function activeStay(db, studentCode) {
  return db.prepare(`${CONTRACT_SQL} WHERE c.student_code=? AND c.status='CON_HIEU_LUC'`).get(studentCode) ?? null;
}
/** Hóa đơn chưa thu đã qua hạn nộp → Quá hạn. Gọi trước khi đọc hóa đơn. */
function markOverdueInvoices(db) {
  db.prepare("UPDATE invoices SET payment_status='QUA_HAN' WHERE payment_status='CHUA_THANH_TOAN' AND due_at < ?")
    .run(new Date().toISOString());
}
const MAINTENANCE_CATEGORIES = ['DIEN','NUOC','NOI_THAT','THIET_BI','MANG','KHAC'];
const MAINTENANCE_OPEN = ['MOI','DA_TIEP_NHAN','DANG_XU_LY'];
const MAINTENANCE_CLOSED = ['DA_HOAN_THANH','TU_CHOI','DA_HUY'];
/** Chỉ đi tiếp, không lùi; yêu cầu đã kết thúc thì không sửa được. DA_HUY chỉ do sinh viên tự hủy. */
function canMoveRequest(from, to) {
  if (MAINTENANCE_CLOSED.includes(from) || to === 'DA_HUY') return false;
  if (MAINTENANCE_CLOSED.includes(to)) return true;
  return MAINTENANCE_OPEN.indexOf(to) > MAINTENANCE_OPEN.indexOf(from);
}
function previousReading(db, roomCode, period) {
  return db.prepare('SELECT * FROM meter_readings WHERE room_code=? AND period<? ORDER BY period DESC LIMIT 1').get(roomCode, period) ?? null;
}

// ---------------------------------------------------------------- Kỳ hợp đồng, tính tiền theo tháng (YYYY-MM)

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Tháng hiện tại theo giờ máy chủ. */
function currentMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`;
}
function monthsBetween(from, to) {
  const out = [];
  for (let m = from; m <= to && out.length < 120; m = addMonths(m, 1)) out.push(m);
  return out;
}
const monthText = month => month ? `${month.slice(5)}/${month.slice(0, 4)}` : '—';
/** Thời hạn mặc định theo học kỳ: HK1 tháng 9 → 1 năm sau, HK2 tháng 2 → 6, HK hè tháng 7 → 8. */
function defaultTerm(semester, academicYear) {
  const years = /^(\d{4})-(\d{4})$/.exec(academicYear ?? '');
  if (!years) return { term_start: null, term_end: null };
  const [, first, second] = years;
  if (Number(semester) === 1) return { term_start: `${first}-09`, term_end: `${second}-01` };
  if (Number(semester) === 2) return { term_start: `${second}-02`, term_end: `${second}-06` };
  return { term_start: `${second}-07`, term_end: `${second}-08` };
}
function roundTerm(round) {
  const fallback = defaultTerm(round.semester, round.academic_year);
  return { term_start: round.term_start ?? fallback.term_start, term_end: round.term_end ?? fallback.term_end };
}
/** Kỳ ghi nhận / lập hóa đơn: đúng dạng và không ở tương lai. */
function periodValue(value, field = 'Kỳ') {
  const period = text(value, field, { max: 7 });
  if (!MONTH_PATTERN.test(period)) bad(`${field} phải có dạng YYYY-MM`);
  if (period > currentMonth()) bad(`${field} ${monthText(period)} chưa tới, không ghi nhận trước được`);
  return period;
}
/** Hợp đồng phải trả tiền tháng `period`: đang ở, đã nhận phòng trước/trong tháng đó, tháng nằm trong thời hạn. */
const BILLABLE_SQL = `c.status='CON_HIEU_LUC' AND substr(c.checked_in_at,1,7) <= ?
  AND (c.term_start IS NULL OR c.term_start <= ?) AND (c.term_end IS NULL OR c.term_end >= ?)`;
function billableResidents(db, roomCode, period) {
  return db.prepare(`SELECT c.student_code FROM dorm_contracts c JOIN beds b ON b.code=c.bed_code
    WHERE b.room_code=? AND b.status='DANG_O' AND ${BILLABLE_SQL} ORDER BY c.student_code`).all(roomCode, period, period, period);
}
const invoiceCode = (period, studentCode) => `HOADON-${period.replace('-', '')}-${studentCode}`;
/** Các tháng hợp đồng phải trả tiền tính đến hết `until`. */
function contractMonths(contract, until) {
  if (!contract.checked_in_at) return [];
  const from = [contract.term_start, contract.checked_in_at.slice(0, 7)].filter(Boolean).sort().at(-1);
  const to = [contract.term_end, until].filter(Boolean).sort()[0];
  return from <= to ? monthsBetween(from, to) : [];
}
/** Lập hóa đơn tiền phòng cho các tháng còn thiếu của một hợp đồng (đến tháng hiện tại). Trả về số hóa đơn mới. */
function ensureRentInvoices(db, user, contract) {
  const room = db.prepare(`SELECT be.room_code, rt.monthly_fee FROM beds be JOIN rooms r ON r.code=be.room_code
    JOIN room_types rt ON rt.code=r.room_type_code WHERE be.code=?`).get(contract.bed_code);
  const exists = db.prepare('SELECT 1 FROM invoices WHERE student_code=? AND period=?');
  const insert = db.prepare(`INSERT INTO invoices(code,student_code,room_code,period,room_fee,electricity_fee,water_fee,
    total_amount,due_at,created_by,created_at) VALUES(?,?,?,?,?,0,0,?,?,?,?)`);
  const now = new Date().toISOString(), due = new Date(Date.now() + 15 * 86400_000).toISOString();
  let created = 0;
  for (const period of contractMonths(contract, currentMonth())) {
    if (exists.get(contract.student_code, period)) continue;
    insert.run(invoiceCode(period, contract.student_code), contract.student_code, room.room_code, period,
      room.monthly_fee, room.monthly_fee, due, user.id, now);
    created++;
  }
  return created;
}
const CONTRACT_FLOW = {
  'check-in': { from:'CHO_NHAN_PHONG', to:'CON_HIEU_LUC', bedFrom:'GIU_CHO', bedTo:'DANG_O', event:'CHECK_IN_CONTRACT',
    wrong:'Chỉ nhận phòng được với hợp đồng đang Chờ nhận phòng', done:'Đã xác nhận sinh viên nhận phòng' },
  cancel: { from:'CHO_NHAN_PHONG', to:'DA_HUY', bedFrom:'GIU_CHO', bedTo:'TRONG', event:'CANCEL_CONTRACT',
    wrong:'Chỉ hủy được hợp đồng đang Chờ nhận phòng', done:'Đã hủy hợp đồng và trả giường về trạng thái trống' },
  terminate: { from:'CON_HIEU_LUC', to:'DA_THANH_LY', bedFrom:'DANG_O', bedTo:'TRONG', event:'TERMINATE_CONTRACT',
    wrong:'Chỉ thanh lý được hợp đồng còn hiệu lực', done:'Đã thanh lý hợp đồng và trả giường về trạng thái trống' }
};
/**
 *   check-in : CHO_NHAN_PHONG → CON_HIEU_LUC, giường GIU_CHO → DANG_O (sinh viên đến nhận phòng, trong thời hạn hợp đồng)
 *   cancel   : CHO_NHAN_PHONG → DA_HUY, giường → TRONG (không đóng lệ phí / không đến nhận phòng)
 *   terminate: CON_HIEU_LUC → DA_THANH_LY, giường → TRONG (trả phòng). Trước đó tự lập hóa đơn tiền phòng các tháng
 *              chưa lập (tính đủ tháng, kể cả tháng trả phòng), rồi chỉ cho thanh lý khi đã thu hết.
 * Hồ sơ đã có hợp đồng (kể cả đã hủy) không còn được đưa vào allocationInput.
 */
function changeContract(db, user, contractCode, action, reason) {
  const flow = CONTRACT_FLOW[action];
  let billed = 0;
  if (action === 'terminate') {
    // Giao dịch riêng: hóa đơn tháng cuối được giữ lại kể cả khi chưa thanh lý được.
    billed = inTransaction(db, () => {
      const item = db.prepare('SELECT * FROM dorm_contracts WHERE code=?').get(contractCode);
      return item?.status === 'CON_HIEU_LUC' ? ensureRentInvoices(db, user, item) : 0;
    });
  }
  const item = inTransaction(db, () => {
    const item = db.prepare('SELECT * FROM dorm_contracts WHERE code=?').get(contractCode);
    if (!item) bad('Không tìm thấy hợp đồng', 404);
    if (item.status !== flow.from) bad(flow.wrong, 409);
    if (action === 'check-in' && item.term_end && item.term_end < currentMonth())
      bad(`Hợp đồng đã hết thời hạn (đến tháng ${monthText(item.term_end)}), không nhận phòng được. Hãy hủy hợp đồng`, 409);
    if (action === 'terminate') {
      markOverdueInvoices(db);
      const unpaid = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(total_amount),0) total FROM invoices
        WHERE student_code=? AND payment_status IN ('CHUA_THANH_TOAN','QUA_HAN')`).get(item.student_code);
      if (unpaid.n) bad((billed ? `Đã lập ${billed} hóa đơn tiền phòng các tháng chưa tính. ` : '')
        + `Sinh viên còn ${unpaid.n} hóa đơn chưa thanh toán (${new Intl.NumberFormat('vi-VN').format(unpaid.total)} đ), chưa thể thanh lý`, 409);
    }
    const bed = db.prepare('UPDATE beds SET status=? WHERE code=? AND status=?').run(flow.bedTo, item.bed_code, flow.bedFrom);
    if (bed.changes !== 1) bad(`Giường ${item.bed_code} không ở trạng thái ${flow.bedFrom === 'GIU_CHO' ? 'Giữ chỗ' : 'Đang ở'}`, 409);
    const now = new Date().toISOString();
    if (action === 'check-in') {
      db.prepare('UPDATE dorm_contracts SET status=?,checked_in_at=?,checked_in_by=? WHERE code=? AND status=?')
        .run(flow.to, now, user.id, item.code, flow.from);
    } else {
      db.prepare('UPDATE dorm_contracts SET status=?,ended_at=?,ended_by=?,end_reason=? WHERE code=? AND status=?')
        .run(flow.to, now, user.id, reason, item.code, flow.from);
    }
    audit(db, user, flow.event, 'dorm_contracts', item.code, { bed: item.bed_code, student: item.student_code, ...(reason ? { reason } : {}) });
    return item;
  });
  return { item, message: flow.done };
}
function activeContractOf(db, studentCode) {
  return db.prepare("SELECT * FROM dorm_contracts WHERE student_code=? AND status IN ('CHO_NHAN_PHONG','CON_HIEU_LUC')").get(studentCode) ?? null;
}

function allocationPlan(db, planCode) {
  const plan = db.prepare(`SELECT p.*, r.title AS round_title
    FROM allocation_plans p JOIN registration_rounds r ON r.code=p.round_code
    WHERE p.code=?`).get(planCode);
  if (!plan) bad('Không tìm thấy phương án phân phòng', 404);
  const details = db.prepare(`SELECT d.*, a.student_code, a.submitted_at, a.room_type_code,
    s.full_name, s.gender, s.faculty, s.program, s.cohort, s.hometown_province, s.training_score,
    r.building_code, b.name AS building_name
    FROM allocation_details d
    JOIN applications a ON a.code=d.application_code
    JOIN students s ON s.code=a.student_code
    LEFT JOIN rooms r ON r.code=d.room_code
    LEFT JOIN buildings b ON b.code=r.building_code
    WHERE d.plan_code=? ORDER BY a.submitted_at, a.code`).all(planCode);
  return {
    ...plan,
    config: JSON.parse(plan.config_json),
    trace: JSON.parse(plan.trace_json),
    details
  };
}

function allocationInput(db, round) {
  const input = loadAllocationInput(db, round);
  return { ...input, problems: checkFeasibility(input.eligible, input.beds, input.remainingQuota) };
}
/** Trọng số theo phần trăm, tổng 100 → phân số cho thuật toán. Không gửi thì dùng mặc định. */
function normalizeWeights(value) {
  if (value === undefined || value === null) return DEFAULT_WEIGHTS;
  const names = Object.keys(DEFAULT_WEIGHTS);
  if (typeof value !== 'object' || Object.keys(value).some(name => !names.includes(name))) bad('Trọng số có tiêu chí không hợp lệ');
  const weights = {};
  let total = 0;
  for (const name of names) {
    const percent = value[name];
    if (typeof percent !== 'number' || !Number.isFinite(percent) || percent < 0 || percent > 100) bad('Mỗi trọng số phải là số từ 0 đến 100');
    weights[name] = percent / 100;
    total += percent;
  }
  if (Math.abs(total - 100) > 0.01) bad(`Tổng trọng số phải bằng 100%, hiện là ${Math.round(total * 100) / 100}%`);
  return weights;
}
function normalizeBuilding(data) {
  return {
    code: code(data.code, 'Mã tòa'),
    name: text(data.name, 'Tên tòa'),
    gender_policy: choice(data.gender_policy, ['NAM','NU'], 'Giới tính tòa'),
    floors: intValue(data.floors, 'Số tầng',1,100),
    status: choice(data.status ?? 'HOAT_DONG', ['HOAT_DONG','SUA_CHUA'],'Trạng thái tòa')
  };
}
function normalizeType(data) {
  return {
    code: code(data.code, 'Mã loại phòng'),
    name: text(data.name, 'Tên loại phòng'),
    capacity: intValue(data.capacity,'Sức chứa',1,30),
    monthly_fee: money(data.monthly_fee,'Giá tháng'),
    electricity_allowance: intValue(data.electricity_allowance ?? 0, 'Định mức điện',0,1000),
    water_allowance: intValue(data.water_allowance ?? 0, 'Định mức nước',0,1000)
  };
}
function normalizeRoom(db, data) {
  const room = {
    code: code(data.code,'Mã phòng'),
    building_code: code(data.building_code,'Mã tòa'),
    room_type_code: code(data.room_type_code,'Mã loại phòng'),
    floor: intValue(data.floor,'Tầng',1,100),
    status: choice(data.status ?? 'BINH_THUONG',['BINH_THUONG','BAO_TRI'],'Trạng thái phòng'),
    is_shared: intValue(data.is_shared ?? 1,'Dùng chung nam nữ',0,1)
  };
  const building = exists(db,'buildings',room.building_code);
  exists(db,'room_types',room.room_type_code);
  if (room.floor > building.floors) bad('Số tầng phòng vượt số tầng của tòa');
  return room;
}
/** Đọc một dòng danh mục; value trống thì trả null (hoặc báo lỗi nếu bắt buộc). */
function catalogEntry(db, table, value, field, required = false) {
  const key = text(value, field, {max:30, required});
  if (!key) return null;
  // table là hằng số nội bộ, không phải dữ liệu người dùng nhập.
  const row = db.prepare(`SELECT * FROM ${table} WHERE code=?`).get(key);
  if (!row) bad(`${field} không có trong danh mục`);
  return row;
}
function normalizeStudent(db, data, existing = null) {
  const school = catalogEntry(db,'schools',data.school_code,'Trường/Khoa',true);
  const program = catalogEntry(db,'programs',data.program_code,'Ngành học');
  if (program && program.school_code !== school.code) bad('Ngành học không thuộc trường/khoa đã chọn');
  const province = catalogEntry(db,'provinces',data.province_code,'Tỉnh/thành quê quán',true);
  const commune = catalogEntry(db,'communes',data.commune_code,'Xã/phường');
  if (commune && commune.province_code !== province.code) bad('Xã/phường không thuộc tỉnh/thành đã chọn');
  const student = {
    code: code(data.code ?? existing?.code, 'Mã sinh viên'),
    full_name: text(data.full_name, 'Họ tên'),
    email: emailValue(data.email),
    birth_date: dateValue(data.birth_date, 'Ngày sinh'),
    gender: choice(data.gender,['NAM','NU'],'Giới tính'),
    school_code: school.code,
    faculty: school.name,
    program_code: program?.code ?? null,
    program: program?.name ?? null,
    cohort: text(data.cohort,'Khóa học',{max:20}),
    province_code: province.code,
    hometown_province: province.name,
    commune_code: commune?.code ?? null,
    priority_group: choice(data.priority_group ?? 'THUONG',['THUONG','UT1','UT2','UT3'],'Nhóm ưu tiên'),
    training_score: data.training_score === '' || data.training_score == null ? null : intValue(data.training_score,'Điểm rèn luyện',0,100),
    phone: text(data.phone,'Số điện thoại',{max:20,required:false})
  };
  return student;
}
function normalizeRound(data) {
  const round = {
    code: code(data.code,'Mã đợt'),
    title: text(data.title,'Tên đợt',{max:140}),
    semester: intValue(data.semester,'Học kỳ',1,3),
    academic_year: text(data.academic_year,'Năm học',{max:20}),
    opens_at: isoValue(data.opens_at,'Ngày mở'),
    closes_at: isoValue(data.closes_at,'Ngày đóng'),
    quota: intValue(data.quota,'Chỉ tiêu',1,100_000),
    allowed_group: allowedGroup(data.allowed_group),
    status: choice(data.status ?? 'SAP_MO',['SAP_MO','DANG_MO','DA_DONG'],'Trạng thái đợt')
  };
  if (round.opens_at >= round.closes_at) bad('Thời gian đóng phải sau thời gian mở');
  // Thời hạn hợp đồng: không nhập thì lấy theo học kỳ + năm học.
  const fallback = defaultTerm(round.semester, round.academic_year);
  for (const [key, field] of [['term_start','Hợp đồng từ tháng'],['term_end','Hợp đồng đến tháng']]) {
    const value = data[key] === '' || data[key] == null ? fallback[key] : data[key];
    if (value == null) bad(`${field} không được để trống (năm học không có dạng YYYY-YYYY để tự suy ra)`);
    if (!MONTH_PATTERN.test(value)) bad(`${field} phải có dạng YYYY-MM`);
    round[key] = value;
  }
  if (round.term_start > round.term_end) bad('Tháng kết thúc hợp đồng phải sau tháng bắt đầu');
  if (monthsBetween(round.term_start, round.term_end).length > 12) bad('Một kỳ hợp đồng không quá 12 tháng');
  return round;
}

export async function handleAPI(db, config, req, res) {
  try {
    const parsed = new URL(req.url, 'http://localhost');
    const path = parsed.pathname;
    const method = req.method?.toUpperCase();
    let match;
    protectOrigin(req, config.appOrigin);
    if (method === 'GET' && path === '/api/health') return send(res,200,{ok:true,service:'KTX API',phase:'MVP-2-ALLOCATION'});
    const user = sessionUser(db,req);

    if (method === 'POST' && path === '/api/auth/login') {
      const input = await bodyJSON(req);
      const email = emailValue(input.email);
      if (typeof input.password !== 'string' || input.password.length > 200) bad('Mật khẩu không hợp lệ');
      const throttleKey = `${email}|${req.socket?.remoteAddress ?? ''}`;
      const lockedFor = loginLockRemaining(throttleKey);
      if (lockedFor) bad(`Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ${Math.ceil(lockedFor / 60_000)} phút`,429);
      const account = db.prepare(`SELECT a.*, COALESCE(s.full_name,e.full_name) AS full_name
        FROM accounts a LEFT JOIN students s ON s.code=a.student_code
        LEFT JOIN employees e ON e.code=a.employee_code WHERE a.email = ?`).get(email);
      if (!account || !account.is_active || !verifyPassword(input.password,account.password_hash)) {
        const left = recordLoginFailure(throttleKey);
        bad(left > 0 ? 'Email hoặc mật khẩu không đúng'
          : `Email hoặc mật khẩu không đúng. Đã sai ${LOGIN_MAX_FAILURES} lần, tạm khóa đăng nhập ${LOGIN_LOCK_MS / 60_000} phút`,401);
      }
      loginFailures.delete(throttleKey);
      const portal = input.portal == null ? null : choice(input.portal,Object.keys(portalRoles),'Cổng đăng nhập');
      if (portal && !portalRoles[portal].has(account.role)) bad('Tài khoản không thuộc cổng đăng nhập đã chọn',403);
      if (account.employee_code) {
        const e = db.prepare('SELECT is_active FROM employees WHERE code = ?').get(account.employee_code);
        if (!e?.is_active) bad('Nhân viên đã ngừng hoạt động',403);
      }
      const token = createSession(db, account.id);
      return send(res,200,{user:userPublic(account)}, {'Set-Cookie':sessionCookie(token,config.secureCookie)});
    }
    if (method === 'GET' && path === '/api/auth/me') {
      mustLogin(user);
      return send(res,200,{user:userPublic(user)});
    }
    if (method === 'POST' && path === '/api/auth/logout') {
      expireSession(db,req);
      return send(res,200,{message:'Đã đăng xuất'},{'Set-Cookie':clearSessionCookie(config.secureCookie)});
    }
    mustLogin(user);
    if (method === 'POST' && path === '/api/auth/change-password') {
      const input = await bodyJSON(req);
      const oldPassword = input.old_password;
      const newPassword = input.new_password;
      if (typeof oldPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length > 200) bad('Mật khẩu không hợp lệ');
      if (newPassword.length < 10) bad('Mật khẩu mới phải có ít nhất 10 ký tự');
      if (newPassword === oldPassword) bad('Mật khẩu mới phải khác mật khẩu cũ');
      inTransaction(db, () => {
        const account = db.prepare('SELECT password_hash FROM accounts WHERE id=?').get(user.id);
        if (!account || !verifyPassword(oldPassword,account.password_hash)) bad('Mật khẩu hiện tại không đúng',403);
        db.prepare('UPDATE accounts SET password_hash=? WHERE id=?').run(hashPassword(newPassword),user.id);
        db.prepare('DELETE FROM sessions WHERE account_id=?').run(user.id);
        audit(db,user,'CHANGE_PASSWORD','accounts',user.id);
      });
      return send(res,200,{message:'Đã đổi mật khẩu. Vui lòng đăng nhập lại.'},
        {'Set-Cookie':clearSessionCookie(config.secureCookie)});
    }
    if (method === 'GET' && path === '/api/audit') {
      mustBeManager(user);
      const limit = intValue(parsed.searchParams.get('limit') || '50','Giới hạn',1,100);
      let sql = `SELECT ev.id,ev.action,ev.entity_type,ev.entity_code,ev.occurred_at,ev.metadata,
          acc.email AS actor_email, acc.role AS actor_role, COALESCE(s.full_name,e.full_name) AS actor_name
        FROM audit_events ev
        LEFT JOIN accounts acc ON acc.id=ev.account_id
        LEFT JOIN students s ON s.code=acc.student_code
        LEFT JOIN employees e ON e.code=acc.employee_code WHERE 1=1`;
      const params = [];
      const entity = parsed.searchParams.get('entity');
      if (entity) { sql += ' AND ev.entity_type=?'; params.push(text(entity,'Loại dữ liệu',{max:40})); }
      const search = parsed.searchParams.get('q');
      if (search) { sql += ' AND (ev.entity_code LIKE ? OR acc.email LIKE ?)'; const like = `%${text(search,'Từ khóa',{max:60})}%`; params.push(like,like); }
      const before = parsed.searchParams.get('before');
      if (before) { sql += ' AND ev.id<?'; params.push(intValue(before,'Mốc',1,Number.MAX_SAFE_INTEGER)); }
      sql += ' ORDER BY ev.id DESC LIMIT ?';
      const items = db.prepare(sql).all(...params,limit + 1);
      return send(res,200,{items:items.slice(0,limit),has_more:items.length > limit});
    }

    if (method === 'GET' && path === '/api/dashboard') {
      if (operations.has(user.role)) bad('Cổng vận hành sử dụng bảng tổng hợp nghiệp vụ riêng',403);
      const totals = {
        buildings: db.prepare('SELECT COUNT(*) n FROM buildings').get().n,
        rooms: db.prepare('SELECT COUNT(*) n FROM rooms').get().n,
        beds_total: db.prepare('SELECT COUNT(*) n FROM beds').get().n,
        beds_free: db.prepare("SELECT COUNT(*) n FROM beds WHERE status='TRONG'").get().n,
        students: db.prepare('SELECT COUNT(*) n FROM students').get().n,
        rounds_open: db.prepare("SELECT COUNT(*) n FROM registration_rounds WHERE status='DANG_MO'").get().n,
        applications_pending: db.prepare("SELECT COUNT(*) n FROM applications WHERE status IN ('CHO_DUYET','CHO_BO_SUNG')").get().n
      };
      if (managers.has(user.role)) {
        markOverdueInvoices(db);
        Object.assign(totals, {
          contracts_waiting: db.prepare("SELECT COUNT(*) n FROM dorm_contracts WHERE status='CHO_NHAN_PHONG'").get().n,
          contracts_active: db.prepare("SELECT COUNT(*) n FROM dorm_contracts WHERE status='CON_HIEU_LUC'").get().n,
          contracts_expired: db.prepare("SELECT COUNT(*) n FROM dorm_contracts WHERE status='CON_HIEU_LUC' AND term_end < ?").get(currentMonth()).n,
          invoices_overdue: db.prepare("SELECT COUNT(*) n FROM invoices WHERE payment_status='QUA_HAN'").get().n,
          requests_open: db.prepare("SELECT COUNT(*) n FROM maintenance_requests WHERE status IN ('MOI','DA_TIEP_NHAN','DANG_XU_LY')").get().n
        });
      }
      if (user.role === 'STUDENT') {
        totals.my_applications = db.prepare('SELECT COUNT(*) n FROM applications WHERE student_code=?').get(user.student_code).n;
        totals.applications_pending = null;
        const me = studentView(db, user.student_code);
        const byBuilding = db.prepare(`SELECT b.code, b.name, COUNT(*) AS free
          FROM beds be JOIN rooms r ON r.code = be.room_code JOIN buildings b ON b.code = r.building_code
          JOIN room_gender g ON g.room_code = r.code
          WHERE be.status = 'TRONG' AND r.status = 'BINH_THUONG' AND b.status = 'HOAT_DONG' AND g.gender = ?
          GROUP BY b.code ORDER BY length(b.code), b.code`).all(me?.gender || '');
        totals.my_gender = me?.gender || null;
        totals.beds_free_for_me = byBuilding.reduce((sum, b) => sum + b.free, 0);
        totals.beds_free_by_building = byBuilding;
        totals.beds_free = null;
        totals.beds_total = null;
      }
      return send(res,200,{totals,rounds:roundsList(db).slice(0,5)});
    }

    if (method === 'GET' && path === '/api/operations/overview') {
      mustBeOperations(user);
      const period = parsed.searchParams.get('period') || new Date().toISOString().slice(0,7);
      markOverdueInvoices(db);
      const totals = {
        readings: db.prepare('SELECT COUNT(*) n FROM meter_readings WHERE period=?').get(period).n,
        unpaid_invoices: db.prepare("SELECT COUNT(*) n FROM invoices WHERE payment_status IN ('CHUA_THANH_TOAN','QUA_HAN')").get().n,
        outstanding: db.prepare("SELECT COALESCE(SUM(total_amount),0) n FROM invoices WHERE payment_status IN ('CHUA_THANH_TOAN','QUA_HAN')").get().n,
        open_requests: db.prepare("SELECT COUNT(*) n FROM maintenance_requests WHERE status IN ('MOI','DA_TIEP_NHAN','DANG_XU_LY')").get().n
      };
      return send(res,200,{period,totals});
    }

    if (method === 'GET' && path === '/api/meter-readings') {
      mustBeOperations(user);
      const period = parsed.searchParams.get('period');
      const rows = period
        ? db.prepare(`SELECT m.*,r.building_code FROM meter_readings m JOIN rooms r ON r.code=m.room_code
            WHERE m.period=? ORDER BY m.room_code`).all(period)
        : db.prepare(`SELECT m.*,r.building_code FROM meter_readings m JOIN rooms r ON r.code=m.room_code
            ORDER BY m.period DESC,m.room_code LIMIT 100`).all();
      return send(res,200,{items:rows});
    }

    if (method === 'GET' && path === '/api/meter-readings/previous') {
      // Chỉ số cuối kỳ gần nhất trước kỳ đang ghi → điền sẵn chỉ số đầu kỳ.
      mustBeOperations(user);
      const roomCode = code(parsed.searchParams.get('room'),'Mã phòng');
      const raw = parsed.searchParams.get('period');
      const period = raw && MONTH_PATTERN.test(raw) ? raw : currentMonth();
      return send(res,200,{item:previousReading(db,roomCode,period),residents:billableResidents(db,roomCode,period).length});
    }

    match = path.match(/^\/api\/meter-readings\/(\d+)$/);
    if (method === 'DELETE' && match) {
      // Ghi sai chỉ số: xóa bản ghi, bỏ tiền điện nước khỏi hóa đơn chưa thu (giữ tiền phòng), rồi ghi lại.
      mustBeOperations(user);
      const removed = inTransaction(db,()=>{
        const item = db.prepare('SELECT * FROM meter_readings WHERE id=?').get(Number(match[1]));
        if (!item) bad('Không tìm thấy bản ghi chỉ số',404);
        const paid = db.prepare(`SELECT COUNT(*) n FROM invoices WHERE room_code=? AND period=?
          AND payment_status='DA_THANH_TOAN'`).get(item.room_code,item.period).n;
        if (paid) bad(`Đã có ${paid} hóa đơn tháng ${monthText(item.period)} của phòng ${item.room_code} được thu tiền, không thể xóa chỉ số`,409);
        const invoices = db.prepare(`UPDATE invoices SET electricity_fee=0,water_fee=0,total_amount=room_fee
          WHERE room_code=? AND period=?`).run(item.room_code,item.period).changes;
        db.prepare('DELETE FROM meter_readings WHERE id=?').run(item.id);
        audit(db,user,'DELETE_METER_READING','meter_readings',`${item.room_code}:${item.period}`,{invoices_reset:invoices});
        return {...item,invoices};
      });
      return send(res,200,{message:`Đã xóa chỉ số phòng ${removed.room_code} tháng ${monthText(removed.period)}`
        + (removed.invoices ? `; bỏ tiền điện nước khỏi ${removed.invoices} hóa đơn (vẫn giữ tiền phòng)` : '')});
    }

    if (method === 'POST' && path === '/api/meter-readings') {
      // Tiền điện nước vượt định mức chia đều cho sinh viên phải trả tiền tháng đó và cộng vào hóa đơn tháng
      // (tạo hóa đơn nếu chưa có: tiền phòng + điện nước).
      mustBeOperations(user);
      const input = await bodyJSON(req);
      const roomCode = code(input.room_code,'Mã phòng');
      const period = periodValue(input.period,'Kỳ ghi nhận');
      const room = db.prepare(`SELECT r.*,t.monthly_fee,t.electricity_allowance,t.water_allowance
        FROM rooms r JOIN room_types t ON t.code=r.room_type_code WHERE r.code=?`).get(roomCode);
      if (!room) bad('Không tìm thấy phòng',404);
      const electricityStart=intValue(input.electricity_start,'Chỉ số điện đầu',0,1_000_000_000);
      const electricityEnd=intValue(input.electricity_end,'Chỉ số điện cuối',electricityStart,1_000_000_000);
      const waterStart=intValue(input.water_start,'Chỉ số nước đầu',0,1_000_000_000);
      const waterEnd=intValue(input.water_end,'Chỉ số nước cuối',waterStart,1_000_000_000);
      const electricityRate=money(input.electricity_rate,'Đơn giá điện');
      const waterRate=money(input.water_rate,'Đơn giá nước');
      if (db.prepare('SELECT 1 FROM meter_readings WHERE room_code=? AND period=?').get(roomCode,period))
        bad(`Phòng ${roomCode} đã có chỉ số tháng ${monthText(period)}. Nếu ghi sai, hãy xóa bản ghi cũ rồi ghi lại`,409);
      const previous=previousReading(db,roomCode,period);
      if (previous && electricityStart<previous.electricity_end)
        bad(`Chỉ số điện đầu không được nhỏ hơn chỉ số cuối tháng ${monthText(previous.period)} (${previous.electricity_end})`);
      if (previous && waterStart<previous.water_end)
        bad(`Chỉ số nước đầu không được nhỏ hơn chỉ số cuối tháng ${monthText(previous.period)} (${previous.water_end})`);
      const residents=billableResidents(db,roomCode,period);
      const now=new Date().toISOString();
      const due=new Date(Date.now()+15*86400_000).toISOString();
      inTransaction(db,()=>{
        db.prepare(`INSERT INTO meter_readings(room_code,period,electricity_start,electricity_end,water_start,water_end,
          electricity_rate,water_rate,resident_count,recorded_by,recorded_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
          .run(roomCode,period,electricityStart,electricityEnd,waterStart,waterEnd,electricityRate,waterRate,residents.length,user.id,now);
        if (residents.length) {
          const electricCharge=Math.max(0,(electricityEnd-electricityStart)-room.electricity_allowance*residents.length)*electricityRate;
          const waterCharge=Math.max(0,(waterEnd-waterStart)-room.water_allowance*residents.length)*waterRate;
          const perElectric=Math.ceil(electricCharge/residents.length),perWater=Math.ceil(waterCharge/residents.length);
          const find=db.prepare('SELECT * FROM invoices WHERE student_code=? AND period=?');
          const update=db.prepare('UPDATE invoices SET electricity_fee=?,water_fee=?,total_amount=room_fee+?+? WHERE code=?');
          const insert=db.prepare(`INSERT INTO invoices(code,student_code,room_code,period,room_fee,electricity_fee,water_fee,
            total_amount,due_at,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
          for (const row of residents) {
            const existing=find.get(row.student_code,period);
            if (existing?.payment_status==='DA_THANH_TOAN')
              bad(`Hóa đơn tháng ${monthText(period)} của ${row.student_code} đã thu tiền, không cộng thêm điện nước được. Hãy hoàn tác "đã thu" trước`,409);
            if (existing) update.run(perElectric,perWater,perElectric,perWater,existing.code);
            else insert.run(invoiceCode(period,row.student_code),row.student_code,roomCode,period,
              room.monthly_fee,perElectric,perWater,room.monthly_fee+perElectric+perWater,due,user.id,now);
          }
        }
        audit(db,user,'RECORD_METER_READING','meter_readings',`${roomCode}:${period}`,{residents:residents.length});
      });
      return send(res,201,{message:residents.length
        ? `Đã lưu chỉ số và cộng tiền điện nước vào hóa đơn tháng ${monthText(period)} của ${residents.length} sinh viên`
        : 'Đã lưu chỉ số; tháng này phòng không có sinh viên phải trả tiền'});
    }

    if (method === 'POST' && path === '/api/invoices/generate') {
      // Lập hóa đơn tiền phòng tháng `period` cho mọi hợp đồng phải trả tháng đó mà chưa có hóa đơn
      // (phòng chưa ghi điện nước vẫn thu tiền phòng; ghi điện nước sau sẽ cộng vào hóa đơn này).
      mustBeOperations(user);
      const period = periodValue((await bodyJSON(req)).period,'Tháng lập hóa đơn');
      const created = inTransaction(db,()=>{
        const rows = db.prepare(`SELECT c.student_code, be.room_code, rt.monthly_fee FROM dorm_contracts c
          JOIN beds be ON be.code=c.bed_code JOIN rooms r ON r.code=be.room_code JOIN room_types rt ON rt.code=r.room_type_code
          WHERE ${BILLABLE_SQL} AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.student_code=c.student_code AND i.period=?)`)
          .all(period,period,period,period);
        const now=new Date().toISOString(), due=new Date(Date.now()+15*86400_000).toISOString();
        const insert=db.prepare(`INSERT INTO invoices(code,student_code,room_code,period,room_fee,electricity_fee,water_fee,
          total_amount,due_at,created_by,created_at) VALUES(?,?,?,?,?,0,0,?,?,?,?)`);
        for (const row of rows) insert.run(invoiceCode(period,row.student_code),row.student_code,row.room_code,period,
          row.monthly_fee,row.monthly_fee,due,user.id,now);
        audit(db,user,'GENERATE_RENT_INVOICES','invoices',period,{created:rows.length});
        return rows.length;
      });
      return send(res,201,{message:created
        ? `Đã lập ${created} hóa đơn tiền phòng tháng ${monthText(period)}`
        : `Mọi sinh viên phải trả tiền tháng ${monthText(period)} đều đã có hóa đơn`,created});
    }

    if (method === 'GET' && path === '/api/invoices') {
      markOverdueInvoices(db);
      const sql=`SELECT i.*,s.full_name FROM invoices i JOIN students s ON s.code=i.student_code`;
      if (user.role==='STUDENT') return send(res,200,{items:db.prepare(`${sql} WHERE i.student_code=? ORDER BY period DESC`).all(user.student_code)});
      mustBeOperations(user);
      return send(res,200,{items:db.prepare(`${sql} ORDER BY period DESC,i.code`).all()});
    }

    match = path.match(/^\/api\/invoices\/([A-Za-z0-9_-]+)\/payment$/);
    if (method === 'PATCH' && match) {
      mustBeOperations(user);
      const input=await bodyJSON(req);
      const status=choice(input.status,['CHUA_THANH_TOAN','DA_THANH_TOAN','QUA_HAN'],'Trạng thái thanh toán');
      const now=new Date().toISOString();
      const paid=status==='DA_THANH_TOAN';
      const result=db.prepare(`UPDATE invoices SET payment_status=?,reconciled_by=?,reconciled_at=? WHERE code=?`)
        .run(status,paid?user.id:null,paid?now:null,match[1]);
      if(result.changes!==1)bad('Không tìm thấy hóa đơn',404);
      markOverdueInvoices(db); // hoàn tác "đã thu" với hóa đơn đã quá hạn → trở lại Quá hạn
      audit(db,user,'RECONCILE_INVOICE','invoices',match[1],{status});
      return send(res,200,{message:'Đã cập nhật trạng thái thanh toán'});
    }

    if (method === 'GET' && path === '/api/maintenance-requests') {
      const base=`SELECT m.*,s.full_name FROM maintenance_requests m JOIN students s ON s.code=m.student_code`;
      if(user.role==='STUDENT')return send(res,200,{items:db.prepare(`${base} WHERE m.student_code=? ORDER BY m.created_at DESC`).all(user.student_code)});
      mustBeOperations(user);
      // Yêu cầu còn mở lên trước, trong đó yêu cầu khẩn lên đầu.
      return send(res,200,{items:db.prepare(`${base} ORDER BY
        CASE WHEN m.status IN ('MOI','DA_TIEP_NHAN','DANG_XU_LY') THEN 0 ELSE 1 END,
        CASE m.priority WHEN 'KHAN' THEN 0 ELSE 1 END, m.created_at DESC`).all()});
    }

    if (method === 'POST' && path === '/api/maintenance-requests') {
      if(user.role!=='STUDENT')bad('Chức năng dành cho sinh viên',403);
      const input=await bodyJSON(req);
      // Phòng lấy theo hợp đồng đang ở, không cho tự nhập → không báo hỏng hộ phòng khác.
      const stay=activeStay(db,user.student_code);
      if(!stay)bad('Chỉ sinh viên đang ở KTX (hợp đồng còn hiệu lực) mới gửi được yêu cầu sửa chữa',409);
      const category=choice(input.category??'KHAC',MAINTENANCE_CATEGORIES,'Loại sự cố');
      const priority=choice(input.priority??'THUONG',['THUONG','KHAN'],'Mức độ');
      const description=text(input.description,'Nội dung yêu cầu',{max:500});
      const requestCode=`YC-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${randomBytes(3).toString('hex').toUpperCase()}`;
      db.prepare(`INSERT INTO maintenance_requests(code,student_code,room_code,category,priority,description,created_at)
        VALUES(?,?,?,?,?,?,?)`)
        .run(requestCode,user.student_code,stay.room_code,category,priority,description,new Date().toISOString());
      audit(db,user,'CREATE_MAINTENANCE_REQUEST','maintenance_requests',requestCode,{room:stay.room_code,category,priority});
      return send(res,201,{message:`Đã gửi yêu cầu sửa chữa cho phòng ${stay.room_code}`,code:requestCode});
    }

    match = path.match(/^\/api\/maintenance-requests\/([A-Za-z0-9_-]+)\/cancel$/);
    if(method==='POST'&&match){
      if(user.role!=='STUDENT')bad('Chức năng dành cho sinh viên',403);
      inTransaction(db,()=>{
        const item=db.prepare('SELECT * FROM maintenance_requests WHERE code=? AND student_code=?').get(match[1],user.student_code);
        if(!item)bad('Không tìm thấy yêu cầu của bạn',404);
        if(item.status!=='MOI')bad('Chỉ hủy được yêu cầu chưa được tiếp nhận',409);
        db.prepare("UPDATE maintenance_requests SET status='DA_HUY',handled_at=? WHERE code=? AND status='MOI'")
          .run(new Date().toISOString(),item.code);
        audit(db,user,'CANCEL_MAINTENANCE_REQUEST','maintenance_requests',item.code);
      });
      return send(res,200,{message:'Đã hủy yêu cầu sửa chữa'});
    }

    match = path.match(/^\/api\/maintenance-requests\/([A-Za-z0-9_-]+)$/);
    if(method==='PATCH'&&match){
      mustBeOperations(user);
      const input=await bodyJSON(req);
      const status=choice(input.status,['DA_TIEP_NHAN','DANG_XU_LY','DA_HOAN_THANH','TU_CHOI'],'Trạng thái xử lý');
      const result=text(input.result,'Kết quả xử lý',{max:500,required:status==='DA_HOAN_THANH'||status==='TU_CHOI'});
      inTransaction(db,()=>{
        const item=db.prepare('SELECT status FROM maintenance_requests WHERE code=?').get(match[1]);
        if(!item)bad('Không tìm thấy yêu cầu',404);
        if(!canMoveRequest(item.status,status))
          bad(MAINTENANCE_CLOSED.includes(item.status) ? 'Yêu cầu đã kết thúc, không thể cập nhật'
            : item.status === status ? 'Yêu cầu đã ở trạng thái này'
            : 'Không thể chuyển yêu cầu về bước trước',409);
        db.prepare(`UPDATE maintenance_requests SET status=?,result=COALESCE(?,result),handled_by=?,handled_at=? WHERE code=? AND status=?`)
          .run(status,result,user.id,new Date().toISOString(),match[1],item.status);
        audit(db,user,'HANDLE_MAINTENANCE_REQUEST','maintenance_requests',match[1],{from:item.status,status});
      });
      return send(res,200,{message:'Đã cập nhật yêu cầu sửa chữa'});
    }
    if (method === 'GET' && path === '/api/buildings') {
      if (operations.has(user.role)) bad('Bạn không có quyền truy cập danh mục quản lý',403);
      return send(res,200,{items:db.prepare(`SELECT b.*,
        (SELECT COUNT(*) FROM rooms r WHERE r.building_code=b.code) AS room_count,
        (SELECT COUNT(*) FROM beds be JOIN rooms r ON r.code=be.room_code WHERE r.building_code=b.code) AS bed_count,
        (SELECT COUNT(*) FROM beds be JOIN rooms r ON r.code=be.room_code WHERE r.building_code=b.code AND be.status='TRONG') AS free_bed_count
      FROM buildings b ORDER BY length(b.code), b.code`).all()});
    }
    if (method === 'GET' && path === '/api/room-types') {
      if (operations.has(user.role)) bad('Bạn không có quyền truy cập danh mục quản lý',403);
      return send(res,200,{items:db.prepare('SELECT * FROM room_types ORDER BY code').all()});
    }
    if (method === 'GET' && path === '/api/rooms') {
      if (user.role==='STUDENT') bad('Bạn không có quyền truy cập danh sách phòng',403);
      return send(res,200,{items:roomsList(db)});
    }
    if (method === 'GET' && path === '/api/beds') {
      mustBeManager(user);
      const room = parsed.searchParams.get('room');
      const sql = `SELECT beds.*, rooms.building_code FROM beds JOIN rooms ON rooms.code=beds.room_code
        ${room ? 'WHERE room_code=?' : ''} ORDER BY room_code,bed_number`;
      return send(res,200,{items:db.prepare(sql).all(...(room?[room]:[]))});
    }
    if (method === 'GET' && path === '/api/rounds') {
      if (operations.has(user.role)) bad('Bạn không có quyền truy cập đợt đăng ký',403);
      return send(res,200,{items:roundsList(db)});
    }
    if (method === 'GET' && path === '/api/students/me') {
      if (user.role !== 'STUDENT') bad('Chức năng dành cho sinh viên',403);
      const student = studentView(db,user.student_code);
      if (!student) bad('Không tìm thấy hồ sơ sinh viên',404);
      return send(res,200,{item:student});
    }
    if (method === 'GET' && path === '/api/students') {
      mustBeManager(user);
      return send(res,200,{items:db.prepare(`SELECT s.*, c.name AS commune_name FROM students s
        LEFT JOIN communes c ON c.code=s.commune_code ORDER BY s.code`).all()});
    }
    const catalogMatch = path.match(/^\/api\/catalog\/(schools|programs|provinces|communes)$/);
    if (method === 'GET' && catalogMatch) {
      mustBeManager(user);
      if (catalogMatch[1] !== 'communes') {
        return send(res,200,{items:db.prepare(`SELECT * FROM ${catalogMatch[1]} ORDER BY name`).all()});
      }
      const province = code(parsed.searchParams.get('province'),'Mã tỉnh');
      return send(res,200,{items:db.prepare('SELECT code,name FROM communes WHERE province_code=? ORDER BY name').all(province)});
    }
    if (method === 'GET' && path === '/api/applications') {
      if (user.role !== 'STUDENT' && !managers.has(user.role)) bad('Không có quyền truy cập hồ sơ',403);
      return send(res,200,{items:applicationsList(db,user,parsed)});
    }
    const fifoMatch = path.match(/^\/api\/fifo\/([A-Za-z0-9_-]+)$/);
    if (method === 'GET' && fifoMatch) {
      mustBeManager(user);
      const round = exists(db,'registration_rounds',fifoMatch[1]);
      const approved = db.prepare("SELECT COUNT(*) n FROM applications WHERE round_code=? AND status='DAT'").get(round.code).n;
      const pending = db.prepare(`SELECT COUNT(*) n FROM applications
        WHERE round_code=? AND status IN ('CHO_DUYET','CHO_BO_SUNG')`).get(round.code).n;
      // Xem trước, không giữ giường. Dùng chung điều kiện với bước tạo phương án.
      const source = allocationInput(db, round);
      return send(res,200,{round_code:round.code,quota:round.quota,approved_total:approved,
        pending_reviews:pending,confirmed_total:source.confirmed,remaining_quota:source.remainingQuota,
        ready_to_run:round.status==='DA_DONG' && pending===0 && !source.problems.length,
        selected:source.eligible, problems:source.problems});
    }

    if (method === 'GET' && path === '/api/allocation-plans') {
      mustBeManager(user);
      const roundCode = parsed.searchParams.get('round');
      const items = roundCode
        ? db.prepare(`SELECT p.*, r.title AS round_title FROM allocation_plans p
            JOIN registration_rounds r ON r.code=p.round_code WHERE p.round_code=?
            ORDER BY p.created_at DESC`).all(code(roundCode,'Mã đợt'))
        : db.prepare(`SELECT p.*, r.title AS round_title FROM allocation_plans p
            JOIN registration_rounds r ON r.code=p.round_code ORDER BY p.created_at DESC LIMIT 50`).all();
      return send(res,200,{items});
    }
    if (method === 'GET' && path === '/api/allocation-weights') {
      mustBeManager(user);
      return send(res,200,{item:Object.fromEntries(Object.entries(DEFAULT_WEIGHTS).map(([name,value]) => [name,Math.round(value*10000)/100]))});
    }
    let allocationMatch = path.match(/^\/api\/allocation-plans\/([A-Za-z0-9_-]+)$/);
    if (method === 'GET' && allocationMatch) {
      mustBeManager(user);
      return send(res,200,{item:allocationPlan(db,allocationMatch[1])});
    }
    if (method === 'POST' && path === '/api/allocation-plans/generate') {
      mustBeManager(user);
      const input = await bodyJSON(req);
      const round = exists(db,'registration_rounds',code(input.round_code,'Mã đợt'));
      if (round.status !== 'DA_DONG') bad('Phải đóng đợt trước khi tạo phương án phân phòng');
      const pending = db.prepare(`SELECT COUNT(*) AS n FROM applications
        WHERE round_code=? AND status IN ('CHO_DUYET','CHO_BO_SUNG')`).get(round.code).n;
      if (pending) bad(`Còn ${pending} hồ sơ chưa có kết quả xét duyệt`);
      const seed = text(input.seed || `${round.code}-DEMO`, 'Seed', {max:80});
      const starts = intValue(input.starts ?? 8, 'Tham số starts', 1, 30);
      const iterations = intValue(input.iterations ?? 2000, 'Tham số iterations', 10, 5000);
      const weights = normalizeWeights(input.weights);
      const source = allocationInput(db,round);
      if (!source.eligible.length) bad('Không có hồ sơ Đạt nào cần phân phòng');
      if (source.problems.length) bad(`Chưa thể xếp hết sinh viên. ${source.problems.join('. ')}`,409);
      const result = runAllocation({
        applications: source.eligible,
        beds: source.beds,
        residents: source.residents,
        seed,
        config: {starts,iterations,weights}
      });
      const planCode = `PA${randomBytes(8).toString('hex').toUpperCase()}`;
      const now = new Date().toISOString();
      inTransaction(db,()=>{
        db.prepare(`INSERT INTO allocation_plans
          (code,round_code,status,seed,config_json,trace_json,compat_score,balance_score,plan_score,
           eligible_count,selected_count,assigned_count,unassigned_count,created_by,created_at)
          VALUES(?,?,'DU_KIEN',?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(planCode,round.code,seed,JSON.stringify(result.config),JSON.stringify(result.trace),
            result.score.compatScore,result.score.balanceScore,result.score.planScore,
            source.eligible.length,source.eligible.length,result.assignments.length,0,user.id,now);
        const insert = db.prepare(`INSERT INTO allocation_details
          (plan_code,application_code,room_code,bed_code,status,compatibility_score,unassigned_reason)
          VALUES(?,?,?,?,?,?,?)`);
        for (const item of result.assignments) {
          insert.run(planCode,item.application.code,item.bed.room_code,item.bed.code,
            'DA_XEP_DU_KIEN',item.compatibilityScore,null);
        }
        audit(db,user,'GENERATE_ALLOCATION_PLAN','allocation_plans',planCode,{
          round:round.code,seed,assigned:result.assignments.length,
          borrowedRooms:result.trace.borrowed.map(item => item.room_code)
        });
      });
      return send(res,201,{message:'Đã tạo phương án dự kiến; chưa thay đổi trạng thái giường',item:allocationPlan(db,planCode)});
    }
    allocationMatch = path.match(/^\/api\/allocation-plans\/([A-Za-z0-9_-]+)\/board$/);
    if (method === 'GET' && allocationMatch) {
      mustBeManager(user);
      const plan = exists(db,'allocation_plans',allocationMatch[1]);
      const buildings = new Map(db.prepare('SELECT code,name FROM buildings').all().map(x => [x.code,x.name]));
      return send(res,200,{items:boardRooms(loadAllocationInput(db,exists(db,'registration_rounds',plan.round_code)),buildings)});
    }
    allocationMatch = path.match(/^\/api\/allocation-plans\/([A-Za-z0-9_-]+)\/move$/);
    if (method === 'POST' && allocationMatch) {
      mustBeManager(user);
      const planCode = allocationMatch[1];
      const input = await bodyJSON(req);
      const move = { application_code:code(input.application_code,'Mã hồ sơ') };
      if (input.swap_with) move.swap_with = code(input.swap_with,'Mã hồ sơ hoán đổi');
      else move.room_code = code(input.room_code,'Mã phòng');
      let message;
      inTransaction(db,()=>{
        const plan = exists(db,'allocation_plans',planCode);
        if (plan.status !== 'DU_KIEN') bad('Chỉ chuyển phòng được khi phương án còn ở trạng thái Dự kiến',409);
        const details = db.prepare("SELECT application_code,bed_code FROM allocation_details WHERE plan_code=? AND status='DA_XEP_DU_KIEN' ORDER BY id").all(planCode);
        let result;
        try {
          result = moveStudent(loadAllocationInput(db,exists(db,'registration_rounds',plan.round_code)),details,move,JSON.parse(plan.config_json));
        } catch (error) {
          if (error instanceof MoveError) bad(error.message,409);
          throw error;
        }
        // Bỏ giường cũ trước vì (plan_code, bed_code) là duy nhất.
        const clear = db.prepare('UPDATE allocation_details SET bed_code=NULL WHERE plan_code=? AND application_code=?');
        for (const change of result.changes) clear.run(planCode,change.application.code);
        const save = db.prepare('UPDATE allocation_details SET room_code=?,bed_code=?,compatibility_score=? WHERE plan_code=? AND application_code=?');
        for (const item of result.assignments) {
          save.run(item.bed.room_code,item.bed.code,item.compatibilityScore,planCode,item.application.code);
        }
        const moves = result.changes.map(x => ({student_code:x.application.student_code,full_name:x.application.full_name,
          from:x.from.room_code,to:x.to.room_code}));
        const trace = JSON.parse(plan.trace_json);
        trace.algorithm_score ??= plan.plan_score;
        trace.manual_changes = [...(trace.manual_changes ?? []),{at:new Date().toISOString(),by:user.email,moves}];
        Object.assign(trace,{rooms:result.rooms,summary:result.summary,borrowed:result.borrowed});
        db.prepare('UPDATE allocation_plans SET trace_json=?,compat_score=?,balance_score=?,plan_score=? WHERE code=?')
          .run(JSON.stringify(trace),result.score.compatScore,result.score.balanceScore,result.score.planScore,planCode);
        audit(db,user,'MOVE_ALLOCATION_STUDENT','allocation_plans',planCode,{moves});
        message = moves.length === 2 ? `Đã hoán đổi ${moves[0].full_name} và ${moves[1].full_name}`
          : `Đã chuyển ${moves[0].full_name} từ ${moves[0].from} sang ${moves[0].to}`;
      });
      return send(res,200,{message,item:allocationPlan(db,planCode)});
    }
    allocationMatch = path.match(/^\/api\/allocation-plans\/([A-Za-z0-9_-]+)\/confirm$/);
    if (method === 'POST' && allocationMatch) {
      mustBeManager(user);
      const planCode = allocationMatch[1];
      inTransaction(db,()=>{
        const plan = db.prepare('SELECT * FROM allocation_plans WHERE code=?').get(planCode);
        if (!plan) bad('Không tìm thấy phương án phân phòng',404);
        if (plan.status !== 'DU_KIEN') bad('Chỉ xác nhận phương án đang ở trạng thái Dự kiến');
        const details = db.prepare(`SELECT d.*, a.student_code, a.status AS application_status,
            a.room_type_code, s.gender, r.room_type_code AS actual_room_type,
            be.room_code, be.status AS bed_status, r.status AS room_status, b.status AS building_status
          FROM allocation_details d
          JOIN applications a ON a.code=d.application_code
          JOIN students s ON s.code=a.student_code
          JOIN beds be ON be.code=d.bed_code
          JOIN rooms r ON r.code=be.room_code
          JOIN buildings b ON b.code=r.building_code
          WHERE d.plan_code=? AND d.status='DA_XEP_DU_KIEN'
          ORDER BY d.id`).all(planCode);
        if (!details.length) bad('Phương án không có dòng hợp lệ để xác nhận');
        const term = roundTerm(db.prepare('SELECT * FROM registration_rounds WHERE code=?').get(plan.round_code));
        if (term.term_end && term.term_end < currentMonth())
          bad(`Thời hạn hợp đồng của đợt đã kết thúc (tháng ${monthText(term.term_end)}), không thể xác nhận phương án`,409);
        // Đọc lại sau mỗi hợp đồng: người đầu tiên vào phòng trống quyết định giới tính của phòng.
        const roomGender = db.prepare('SELECT gender, can_lend FROM room_gender WHERE room_code=?');
        for (const item of details) {
          if (item.application_status !== 'DAT') bad(`Hồ sơ ${item.application_code} không còn ở trạng thái Đạt`,409);
          if (item.bed_status !== 'TRONG') bad(`Giường ${item.bed_code} không còn trống`,409);
          if (item.room_status !== 'BINH_THUONG' || item.building_status !== 'HOAT_DONG')
            bad(`Phòng ${item.room_code} không còn hoạt động`,409);
          if (item.room_type_code !== item.actual_room_type) bad(`Giường ${item.bed_code} sai loại phòng`,409);
          const room = roomGender.get(item.room_code);
          if (item.gender !== room.gender && !room.can_lend) bad(`Giường ${item.bed_code} sai giới tính phòng`,409);
          const active = db.prepare(`SELECT 1 FROM dorm_contracts WHERE student_code=?
            AND status IN ('CHO_NHAN_PHONG','CON_HIEU_LUC')`).get(item.student_code);
          if (active) bad(`Sinh viên ${item.student_code} đã có hợp đồng hiệu lực`,409);
          const reserved = db.prepare("UPDATE beds SET status='GIU_CHO' WHERE code=? AND status='TRONG'").run(item.bed_code);
          if (reserved.changes !== 1) bad(`Giường ${item.bed_code} vừa được người khác sử dụng`,409);
          const contractCode = `HD${randomBytes(8).toString('hex').toUpperCase()}`;
          db.prepare(`INSERT INTO dorm_contracts
            (code,application_code,student_code,bed_code,status,created_by,created_at,term_start,term_end)
            VALUES(?,?,?,?,'CHO_NHAN_PHONG',?,?,?,?)`)
            .run(contractCode,item.application_code,item.student_code,item.bed_code,user.id,new Date().toISOString(),
              term.term_start,term.term_end);
        }
        const now = new Date().toISOString();
        db.prepare("UPDATE allocation_details SET status='DA_CHOT' WHERE plan_code=? AND status='DA_XEP_DU_KIEN'").run(planCode);
        db.prepare(`UPDATE allocation_plans SET status='DA_XAC_NHAN',confirmed_by=?,confirmed_at=?
          WHERE code=? AND status='DU_KIEN'`).run(user.id,now,planCode);
        // Các phương án dự kiến khác của cùng đợt được lập trên dữ liệu giường cũ → hết hiệu lực.
        db.prepare(`UPDATE allocation_plans SET status='DA_HUY'
          WHERE round_code=? AND status='DU_KIEN' AND code<>?`).run(plan.round_code,planCode);
        audit(db,user,'CONFIRM_ALLOCATION_PLAN','allocation_plans',planCode,{assigned:details.length});
      });
      return send(res,200,{message:'Đã xác nhận phương án, giữ giường và tạo hợp đồng Chờ nhận phòng',item:allocationPlan(db,planCode)});
    }

    if (method === 'GET' && path === '/api/contracts') {
      // Sinh viên: hợp đồng của mình (xem phòng, giường được xếp). Cán bộ: toàn bộ, lọc theo trạng thái / đợt.
      const month = currentMonth();
      const withFlags = rows => rows.map(row => ({ ...row,
        expired: row.status === 'CON_HIEU_LUC' && !!row.term_end && row.term_end < month }));
      if (user.role === 'STUDENT') {
        return send(res,200,{items:withFlags(db.prepare(`${CONTRACT_SQL} WHERE c.student_code=? ORDER BY c.created_at DESC`).all(user.student_code))});
      }
      mustBeManager(user);
      let sql = `${CONTRACT_SQL} WHERE 1=1`;
      const params = [];
      const status = parsed.searchParams.get('status');
      if (status === 'HET_HAN') { sql += " AND c.status='CON_HIEU_LUC' AND c.term_end < ?"; params.push(month); }
      else if (status) { sql += ' AND c.status=?'; params.push(choice(status,CONTRACT_STATUSES,'Trạng thái hợp đồng')); }
      const roundCode = parsed.searchParams.get('round');
      if (roundCode) { sql += ' AND a.round_code=?'; params.push(code(roundCode,'Mã đợt')); }
      sql += ` ORDER BY CASE c.status WHEN 'CHO_NHAN_PHONG' THEN 0 WHEN 'CON_HIEU_LUC' THEN 1 ELSE 2 END,
        r.building_code, be.room_code, be.bed_number`;
      markOverdueInvoices(db);
      const counts = Object.fromEntries(CONTRACT_STATUSES.map(s => [s,0]));
      for (const row of db.prepare('SELECT status, COUNT(*) n FROM dorm_contracts GROUP BY status').all()) counts[row.status] = row.n;
      counts.HET_HAN = db.prepare("SELECT COUNT(*) n FROM dorm_contracts WHERE status='CON_HIEU_LUC' AND term_end < ?").get(month).n;
      return send(res,200,{items:withFlags(db.prepare(sql).all(...params)),counts});
    }

    if (method === 'POST' && path === '/api/contracts/terminate-expired') {
      // Cuối kỳ: thanh lý hàng loạt hợp đồng đã hết thời hạn. Người còn nợ được giữ lại để thu tiền trước.
      mustBeManager(user);
      const reason = text((await bodyJSON(req)).reason || 'Hết thời hạn hợp đồng','Lý do thanh lý',{max:255});
      const expired = db.prepare("SELECT code FROM dorm_contracts WHERE status='CON_HIEU_LUC' AND term_end < ? ORDER BY code").all(currentMonth());
      const done = [], skipped = [];
      for (const { code: contractCode } of expired) {
        try { changeContract(db,user,contractCode,'terminate',reason); done.push(contractCode); }
        catch (error) { if (!(error instanceof ApiError)) throw error; skipped.push({ code: contractCode, reason: error.message }); }
      }
      return send(res,200,{message:expired.length
        ? `Đã thanh lý ${done.length}/${expired.length} hợp đồng hết hạn` + (skipped.length ? `; ${skipped.length} hợp đồng còn nợ chưa thanh lý` : '')
        : 'Không có hợp đồng nào hết hạn',done,skipped});
    }

    const contractActionMatch = path.match(/^\/api\/contracts\/([A-Za-z0-9_-]+)\/(check-in|cancel|terminate)$/);
    if (method === 'POST' && contractActionMatch) {
      mustBeManager(user);
      const [, contractCode, action] = contractActionMatch;
      const input = await bodyJSON(req);
      const reason = action === 'check-in' ? null
        : text(input.reason, action === 'cancel' ? 'Lý do hủy' : 'Lý do thanh lý', {max:255});
      const result = changeContract(db,user,contractCode,action,reason);
      return send(res,200,{message:result.message,item:{code:result.item.code,bed_code:result.item.bed_code}});
    }

    if (method === 'POST' && path === '/api/buildings') {
      mustBeManager(user);
      const row = normalizeBuilding(await bodyJSON(req));
      inTransaction(db,()=>{
        db.prepare('INSERT INTO buildings(code,name,gender_policy,floors,status) VALUES(?,?,?,?,?)')
          .run(row.code,row.name,row.gender_policy,row.floors,row.status);
        audit(db,user,'CREATE_BUILDING','buildings',row.code);
      });
      return send(res,201,{message:'Đã tạo tòa nhà',item:row});
    }
    match = path.match(/^\/api\/buildings\/([A-Za-z0-9_-]+)$/);
    if (method === 'PUT' && match) {
      mustBeManager(user);
      const payload = await bodyJSON(req);
      inTransaction(db,()=>{
        const old = exists(db,'buildings',match[1]);
        const row = normalizeBuilding({...old,...payload,code:old.code});
        const affected = db.prepare('SELECT COUNT(*) n FROM rooms WHERE building_code=? AND floor>?').get(old.code,row.floors).n;
        if (affected) bad('Không thể giảm số tầng vì đã có phòng ở tầng cao hơn');
        if (row.gender_policy!==old.gender_policy && db.prepare('SELECT COUNT(*) n FROM rooms WHERE building_code=?').get(old.code).n)
          bad('Không đổi giới tính tòa khi đã có phòng');
        const occupied = db.prepare(`SELECT COUNT(*) n FROM beds be JOIN rooms r ON r.code=be.room_code
          WHERE r.building_code=? AND be.status IN ('GIU_CHO','DANG_O')`).get(old.code).n;
        if (row.status==='SUA_CHUA' && old.status!=='SUA_CHUA' && occupied)
          bad(`Tòa đang có ${occupied} sinh viên ở hoặc giữ chỗ, chưa thể chuyển sang sửa chữa`,409);
        db.prepare('UPDATE buildings SET name=?,gender_policy=?,floors=?,status=? WHERE code=?')
          .run(row.name,row.gender_policy,row.floors,row.status,old.code);
        audit(db,user,'UPDATE_BUILDING','buildings',old.code);
      });
      return send(res,200,{message:'Đã cập nhật tòa nhà'});
    }
    if (method === 'POST' && path === '/api/room-types') {
      mustBeManager(user);
      const row = normalizeType(await bodyJSON(req));
      inTransaction(db,()=>{
        db.prepare(`INSERT INTO room_types(code,name,capacity,monthly_fee,electricity_allowance,water_allowance)
          VALUES (?,?,?,?,?,?)`).run(row.code,row.name,row.capacity,row.monthly_fee,row.electricity_allowance,row.water_allowance);
        audit(db,user,'CREATE_ROOM_TYPE','room_types',row.code);
      });
      return send(res,201,{message:'Đã tạo loại phòng'});
    }
    match = path.match(/^\/api\/room-types\/([A-Za-z0-9_-]+)$/);
    if (method === 'PUT' && match) {
      mustBeManager(user);
      const payload=await bodyJSON(req);
      inTransaction(db,()=>{
        const old = exists(db,'room_types',match[1]);
        const row = normalizeType({...old,...payload,code:old.code});
        const over = db.prepare(`SELECT COUNT(*) n FROM (
          SELECT rooms.code FROM rooms LEFT JOIN beds ON beds.room_code=rooms.code
          WHERE rooms.room_type_code=? GROUP BY rooms.code HAVING COUNT(beds.code)>?)`)
          .get(old.code,row.capacity).n;
        if (over) bad('Không thể giảm sức chứa thấp hơn số giường đã tạo');
        db.prepare(`UPDATE room_types SET name=?,capacity=?,monthly_fee=?,electricity_allowance=?,water_allowance=? WHERE code=?`)
          .run(row.name,row.capacity,row.monthly_fee,row.electricity_allowance,row.water_allowance,old.code);
        audit(db,user,'UPDATE_ROOM_TYPE','room_types',old.code);
      });
      return send(res,200,{message:'Đã cập nhật loại phòng'});
    }
    if (method === 'POST' && path === '/api/rooms') {
      mustBeManager(user);
      const payload=await bodyJSON(req);
      inTransaction(db,()=>{
        const row = normalizeRoom(db,payload);
        db.prepare('INSERT INTO rooms(code,building_code,room_type_code,floor,status,is_shared) VALUES(?,?,?,?,?,?)')
          .run(row.code,row.building_code,row.room_type_code,row.floor,row.status,row.is_shared);
        audit(db,user,'CREATE_ROOM','rooms',row.code);
      });
      return send(res,201,{message:'Đã tạo phòng'});
    }
    match = path.match(/^\/api\/rooms\/([A-Za-z0-9_-]+)$/);
    if (method === 'PUT' && match) {
      mustBeManager(user);
      const payload=await bodyJSON(req);
      inTransaction(db,()=>{
        const old = exists(db,'rooms',match[1]);
        const row = normalizeRoom(db,{...old,...payload,code:old.code});
        const occupied = db.prepare("SELECT COUNT(*) n FROM beds WHERE room_code=? AND status IN ('GIU_CHO','DANG_O')").get(old.code).n;
        if ((row.building_code!==old.building_code || row.room_type_code!==old.room_type_code) && occupied)
          bad('Không đổi tòa/loại phòng khi đã có người');
        if (row.status==='BAO_TRI' && old.status!=='BAO_TRI' && occupied)
          bad(`Phòng đang có ${occupied} sinh viên ở hoặc giữ chỗ, chưa thể đưa vào bảo trì`,409);
        const current = db.prepare(`SELECT g.gender, b.gender_policy FROM room_gender g JOIN rooms r ON r.code=g.room_code
          JOIN buildings b ON b.code=r.building_code WHERE r.code=?`).get(old.code);
        if (!row.is_shared && current.gender!==current.gender_policy)
          bad('Phòng đang có người khác giới tính của tòa, chưa thể tắt dùng chung');
        const count = db.prepare('SELECT COUNT(*) n FROM beds WHERE room_code=?').get(old.code).n;
        const type = exists(db,'room_types',row.room_type_code);
        if (count>type.capacity) bad('Loại phòng mới có sức chứa nhỏ hơn số giường hiện tại');
        db.prepare('UPDATE rooms SET building_code=?,room_type_code=?,floor=?,status=?,is_shared=? WHERE code=?')
          .run(row.building_code,row.room_type_code,row.floor,row.status,row.is_shared,old.code);
        audit(db,user,'UPDATE_ROOM','rooms',old.code);
      });
      return send(res,200,{message:'Đã cập nhật phòng'});
    }
    if (method === 'POST' && path === '/api/beds') {
      mustBeManager(user);
      const input = await bodyJSON(req);
      const c = code(input.code,'Mã giường');
      const r = code(input.room_code,'Mã phòng');
      const num = intValue(input.bed_number,'Số hiệu giường',1,100);
      inTransaction(db,()=>{
        const room = exists(db,'rooms',r);
        const type = exists(db,'room_types',room.room_type_code);
        const count = db.prepare('SELECT COUNT(*) n FROM beds WHERE room_code=?').get(r).n;
        if (count>=type.capacity) bad('Số giường đã đạt sức chứa loại phòng');
        db.prepare("INSERT INTO beds(code,room_code,bed_number,status) VALUES(?,?,?,'TRONG')").run(c,r,num);
        audit(db,user,'CREATE_BED','beds',c);
      });
      return send(res,201,{message:'Đã tạo giường'});
    }
    match = path.match(/^\/api\/beds\/([A-Za-z0-9_-]+)$/);
    if (method === 'PATCH' && match) {
      mustBeManager(user);
      const input = await bodyJSON(req);
      const status = choice(input.status,['TRONG','BAO_TRI'],'Trạng thái giường');
      inTransaction(db,()=>{
        const old = exists(db,'beds',match[1]);
        if (!['TRONG','BAO_TRI'].includes(old.status)) bad('Giường đang có quyền sử dụng, không đổi trạng thái thủ công');
        db.prepare('UPDATE beds SET status=? WHERE code=?').run(status,old.code);
        audit(db,user,'UPDATE_BED','beds',old.code,{oldStatus:old.status,newStatus:status});
      });
      return send(res,200,{message:'Đã đổi trạng thái giường'});
    }
    if (method === 'POST' && path === '/api/students') {
      mustBeManager(user);
      const input = await bodyJSON(req);
      const row = normalizeStudent(db,input);
      const password = text(input.initial_password,'Mật khẩu ban đầu',{max:200});
      if (password.length<10) bad('Mật khẩu phải có ít nhất 10 ký tự');
      inTransaction(db, () => {
        db.prepare(`INSERT INTO students
          (code,full_name,email,birth_date,gender,faculty,cohort,hometown_province,priority_group,training_score,phone,program,
           school_code,program_code,province_code,commune_code)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(row.code,row.full_name,row.email,row.birth_date,row.gender,row.faculty,row.cohort,
            row.hometown_province,row.priority_group,row.training_score,row.phone,row.program,
            row.school_code,row.program_code,row.province_code,row.commune_code);
        db.prepare(`INSERT INTO accounts(id,email,password_hash,role,student_code)
          VALUES (?,?,?,'STUDENT',?)`).run(randomUUID(),row.email,hashPassword(password),row.code);
        audit(db,user,'CREATE_STUDENT','students',row.code);
      });
      return send(res,201,{message:'Đã tạo sinh viên và tài khoản đăng nhập'});
    }
    match = path.match(/^\/api\/students\/([A-Za-z0-9_-]+)$/);
    if (method === 'PUT' && match) {
      mustBeManager(user);
      const old = exists(db,'students',match[1]);
      const row = normalizeStudent(db,{...old,...await bodyJSON(req),code:old.code},old);
      if (row.gender!==old.gender && activeContractOf(db,old.code))
        bad('Sinh viên đang ở hoặc đang được giữ giường theo giới tính hiện tại; hãy hủy/thanh lý hợp đồng trước khi đổi giới tính',409);
      inTransaction(db,()=>{
        db.prepare(`UPDATE students SET full_name=?,email=?,birth_date=?,gender=?,faculty=?,cohort=?,
          hometown_province=?,priority_group=?,training_score=?,phone=?,program=?,
          school_code=?,program_code=?,province_code=?,commune_code=? WHERE code=?`)
          .run(row.full_name,row.email,row.birth_date,row.gender,row.faculty,row.cohort,row.hometown_province,
            row.priority_group,row.training_score,row.phone,row.program,
            row.school_code,row.program_code,row.province_code,row.commune_code,row.code);
        db.prepare('UPDATE accounts SET email=? WHERE student_code=?').run(row.email,row.code);
        audit(db,user,'UPDATE_STUDENT','students',row.code);
      });
      return send(res,200,{message:'Đã cập nhật sinh viên'});
    }
    if (method === 'POST' && path === '/api/rounds') {
      mustBeManager(user);
      const row = normalizeRound(await bodyJSON(req));
      inTransaction(db,()=>{
        db.prepare(`INSERT INTO registration_rounds
          (code,title,semester,academic_year,opens_at,closes_at,quota,allowed_group,status,term_start,term_end)
          VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
          .run(row.code,row.title,row.semester,row.academic_year,row.opens_at,row.closes_at,row.quota,row.allowed_group,row.status,
            row.term_start,row.term_end);
        audit(db,user,'CREATE_ROUND','registration_rounds',row.code,{quota:row.quota,status:row.status});
      });
      return send(res,201,{message:'Đã tạo đợt đăng ký'});
    }
    match = path.match(/^\/api\/rounds\/([A-Za-z0-9_-]+)$/);
    if (method === 'PUT' && match) {
      mustBeManager(user);
      const payload = await bodyJSON(req);
      inTransaction(db, () => {
        const old = exists(db,'registration_rounds',match[1]);
        const row = normalizeRound({...old,...payload,code:old.code});
        const hasApplications = db.prepare('SELECT COUNT(*) n FROM applications WHERE round_code=?').get(old.code).n > 0;
        if (hasApplications && (row.allowed_group!==old.allowed_group || row.quota!==old.quota ||
             row.opens_at!==old.opens_at || row.semester!==old.semester || row.academic_year!==old.academic_year))
          bad('Đợt đã có hồ sơ: không đổi chỉ tiêu, đối tượng, ngày mở hoặc kỳ đăng ký');
        if (old.status === 'DA_DONG' && row.status !== 'DA_DONG') bad('Đợt đã đóng không được mở lại');
        if (old.status === 'DANG_MO' && row.status === 'SAP_MO') bad('Không chuyển đợt đang mở về Sắp mở');
        if (row.status==='DANG_MO' && new Date().toISOString() > row.closes_at)
          bad('Không thể mở một đợt đã quá hạn');
        const oldTerm = roundTerm(old);
        const hasContracts = db.prepare(`SELECT COUNT(*) n FROM dorm_contracts c JOIN applications a ON a.code=c.application_code
          WHERE a.round_code=?`).get(old.code).n > 0;
        if (hasContracts && (row.term_start!==oldTerm.term_start || row.term_end!==oldTerm.term_end))
          bad('Đợt đã có hợp đồng: không đổi thời hạn hợp đồng');
        db.prepare(`UPDATE registration_rounds SET title=?,semester=?,academic_year=?,opens_at=?,closes_at=?,
          quota=?,allowed_group=?,status=?,term_start=?,term_end=? WHERE code=?`)
          .run(row.title,row.semester,row.academic_year,row.opens_at,row.closes_at,
            row.quota,row.allowed_group,row.status,row.term_start,row.term_end,old.code);
        audit(db,user,'UPDATE_ROUND','registration_rounds',old.code,{oldStatus:old.status,newStatus:row.status});
      });
      return send(res,200,{message:'Đã cập nhật đợt đăng ký'});
    }
    if (method === 'POST' && path === '/api/applications') {
      if (user.role!=='STUDENT') bad('Chỉ sinh viên được nộp hồ sơ của mình',403);
      const input = await bodyJSON(req);
      const roundCode = code(input.round_code,'Mã đợt');
      const typeCode = code(input.room_type_code,'Mã loại phòng');
      const evidence = text(input.evidence,'Minh chứng',{max:255,required:false});
      const item = inTransaction(db,()=>{
        const round = exists(db,'registration_rounds',roundCode);
        exists(db,'room_types',typeCode);
        const student = studentView(db,user.student_code);
        if (!student) bad('Không tìm thấy sinh viên',404);
        const now = new Date().toISOString();
        if (round.status!=='DANG_MO' || now < round.opens_at || now > round.closes_at) bad('Đợt chưa mở hoặc đã hết hạn đăng ký');
        if (round.allowed_group!=='TAT_CA' && round.allowed_group!==student.priority_group)
          bad('Bạn không thuộc đối tượng đăng ký của đợt này',403);
        if (db.prepare('SELECT 1 FROM applications WHERE student_code=? AND round_code=?')
          .get(student.code,roundCode)) bad('Bạn đã nộp hồ sơ trong đợt này',409);
        // Đang ở / đang được giữ giường: thuật toán sẽ bỏ qua hồ sơ mới → chặn từ đầu thay vì để chờ mãi.
        if (activeContractOf(db,student.code))
          bad('Bạn đang có hợp đồng lưu trú (đang ở hoặc chờ nhận phòng) nên không đăng ký thêm được. Liên hệ ban quản lý KTX nếu cần gia hạn hoặc đổi phòng',409);
        const applicationCode = 'HS' + randomBytes(8).toString('hex').toUpperCase();
        db.prepare(`INSERT INTO applications
          (code,student_code,round_code,room_type_code,evidence,submitted_at,status)
          VALUES (?,?,?,?,?,?,'CHO_DUYET')`)
          .run(applicationCode,student.code,roundCode,typeCode,evidence,now);
        audit(db,user,'SUBMIT_APPLICATION','applications',applicationCode,{round:roundCode,roomType:typeCode});
        return {code:applicationCode,submitted_at:now};
      });
      return send(res,201,{message:'Đã nộp hồ sơ, đang chờ cán bộ xét duyệt',item});
    }
    match = path.match(/^\/api\/applications\/([A-Za-z0-9_-]+)\/supplement$/);
    if (method === 'PATCH' && match) {
      if (user.role!=='STUDENT') bad('Chỉ sinh viên được bổ sung hồ sơ của mình',403);
      const current = db.prepare('SELECT * FROM applications WHERE code=?').get(match[1]);
      if (!current || current.student_code!==user.student_code) bad('Không tìm thấy hồ sơ của bạn',404);
      if (current.status!=='CHO_BO_SUNG') bad('Hồ sơ không ở trạng thái cần bổ sung');
      const input = await bodyJSON(req);
      const evidence = text(input.evidence,'Thông tin/minh chứng bổ sung',{max:255});
      inTransaction(db, () => {
        const updated = db.prepare(`UPDATE applications SET evidence=?,status='CHO_DUYET',reviewed_by=NULL,
          reviewed_at=NULL,review_reason=NULL WHERE code=? AND status='CHO_BO_SUNG'`).run(evidence,current.code);
        if (updated.changes !== 1) bad('Hồ sơ đã thay đổi, hãy tải lại',409);
        audit(db,user,'SUPPLEMENT_APPLICATION','applications',current.code);
      });
      return send(res,200,{message:'Đã bổ sung hồ sơ; đang chờ xét duyệt lại'});
    }
    match = path.match(/^\/api\/applications\/([A-Za-z0-9_-]+)\/review$/);
    if (method === 'PATCH' && match) {
      mustBeManager(user);
      const input = await bodyJSON(req);
      const status = choice(input.status,['DAT','KHONG_DAT','CHO_BO_SUNG'],'Kết quả xét duyệt');
      const reason = text(input.reason,'Lý do',{max:255,required:status==='KHONG_DAT'||status==='CHO_BO_SUNG'});
      const current = db.prepare('SELECT * FROM applications WHERE code=?').get(match[1]);
      if (!current) bad('Không tìm thấy hồ sơ',404);
      // Thu hồi Đạt → Không đạt: dùng để lọc lại khi số hồ sơ Đạt vượt chỉ tiêu. Chỉ khi hồ sơ chưa có hợp đồng.
      const revoking = current.status==='DAT' && status==='KHONG_DAT';
      if (current.status!=='CHO_DUYET' && !revoking) bad('Chỉ duyệt hồ sơ ở trạng thái Chờ duyệt');
      let message = status==='DAT' ? 'Đã duyệt hồ sơ Đạt' : revoking ? 'Đã thu hồi kết quả Đạt' : 'Đã cập nhật kết quả xét duyệt';
      inTransaction(db, () => {
        if (revoking && db.prepare('SELECT 1 FROM dorm_contracts WHERE application_code=?').get(current.code))
          bad('Hồ sơ đã có hợp đồng lưu trú, không thu hồi được. Hãy hủy hoặc thanh lý hợp đồng',409);
        if (status==='DAT' && activeContractOf(db,current.student_code))
          bad('Sinh viên đang có hợp đồng lưu trú (đang ở hoặc chờ nhận phòng), không duyệt thêm hồ sơ',409);
        const updated = db.prepare(`UPDATE applications SET status=?,reviewed_by=?,reviewed_at=?,review_reason=?
          WHERE code=? AND status=?`)
          .run(status,user.id,new Date().toISOString(),reason,current.code,current.status);
        if (updated.changes !== 1) bad('Hồ sơ đã được người khác xử lý',409);
        if (revoking) {
          // Danh sách hồ sơ Đạt đã đổi → các phương án dự kiến của đợt không còn đúng.
          const stale = db.prepare("UPDATE allocation_plans SET status='DA_HUY' WHERE round_code=? AND status='DU_KIEN'").run(current.round_code).changes;
          if (stale) message += `; ${stale} phương án dự kiến của đợt đã bị hủy, cần tạo lại`;
        }
        if (status==='DAT') {
          const round = db.prepare('SELECT quota FROM registration_rounds WHERE code=?').get(current.round_code);
          const used = db.prepare(`SELECT
              (SELECT COUNT(*) FROM applications a WHERE a.round_code=? AND a.status='DAT'
                AND NOT EXISTS (SELECT 1 FROM dorm_contracts c WHERE c.application_code=a.code))
            + (SELECT COUNT(*) FROM dorm_contracts c JOIN applications a ON a.code=c.application_code
                WHERE a.round_code=? AND c.status IN ('CHO_NHAN_PHONG','CON_HIEU_LUC')) AS n`).get(current.round_code,current.round_code).n;
          if (used > round.quota) message += `. Lưu ý: ${used} hồ sơ Đạt đã vượt chỉ tiêu ${round.quota}; cần thu hồi bớt trước khi phân phòng`;
        }
        audit(db,user,revoking?'REVOKE_APPLICATION':'REVIEW_APPLICATION','applications',current.code,{from:current.status,status,reason});
      });
      return send(res,200,{message});
    }
    match = path.match(/^\/api\/applications\/([A-Za-z0-9_-]+)\/withdraw$/);
    if (method === 'POST' && match) {
      // Sinh viên tự rút hồ sơ khi chưa có kết quả (Chờ duyệt / Chờ bổ sung). Đã Đạt thì liên hệ ban quản lý để thu hồi.
      if (user.role!=='STUDENT') bad('Chỉ sinh viên được rút hồ sơ của mình',403);
      inTransaction(db, () => {
        const current = db.prepare('SELECT * FROM applications WHERE code=? AND student_code=?').get(match[1],user.student_code);
        if (!current) bad('Không tìm thấy hồ sơ của bạn',404);
        if (!['CHO_DUYET','CHO_BO_SUNG'].includes(current.status))
          bad('Chỉ rút được hồ sơ đang chờ duyệt hoặc chờ bổ sung. Hồ sơ đã có kết quả, hãy liên hệ ban quản lý KTX',409);
        db.prepare("DELETE FROM applications WHERE code=? AND status IN ('CHO_DUYET','CHO_BO_SUNG')").run(current.code);
        audit(db,user,'WITHDRAW_APPLICATION','applications',current.code,{round:current.round_code});
      });
      return send(res,200,{message:'Đã rút hồ sơ đăng ký'});
    }
    bad('API không tồn tại',404);
  } catch (error) {
    if (error.code?.startsWith?.('SQLITE_CONSTRAINT_UNIQUE') || error.code==='SQLITE_CONSTRAINT_PRIMARYKEY')
      return send(res,409,{error:'Mã hoặc dữ liệu đã tồn tại (trùng khóa duy nhất)'});
    if (error.code?.startsWith?.('SQLITE_CONSTRAINT_FOREIGNKEY'))
      return send(res,400,{error:'Dữ liệu đang được tham chiếu, không thể thay đổi'});
    if (error.code?.startsWith?.('SQLITE_CONSTRAINT'))
      return send(res,400,{error:'Dữ liệu vi phạm ràng buộc CSDL'});
    if (error.status) return send(res,error.status,{error:error.message});
    console.error('API error:',error);
    return send(res,500,{error:'Lỗi máy chủ. Vui lòng kiểm tra terminal.'});
  }
}
