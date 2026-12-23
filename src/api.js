export async function api(method, path, payload) {
  const response = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: payload === undefined ? {} : { 'Content-Type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload)
  });
  let result;
  try { result = await response.json(); } catch { throw new Error('Không đọc được phản hồi từ máy chủ'); }
  if (!response.ok) throw new Error(result.error || `Lỗi HTTP ${response.status}`);
  return result;
}

export const statusText = {
  NAM: 'Nam', NU: 'Nữ', HOAT_DONG: 'Đang vận hành', SUA_CHUA: 'Đang sửa chữa',
  BINH_THUONG: 'Bình thường', BAO_TRI: 'Bảo trì', TRONG: 'Trống', GIU_CHO: 'Giữ chỗ', DANG_O: 'Đang ở',
  SAP_MO: 'Sắp mở', DANG_MO: 'Đang mở', DA_DONG: 'Đã đóng',
  CHO_DUYET: 'Chờ duyệt', CHO_BO_SUNG: 'Chờ bổ sung', DAT: 'Đạt', KHONG_DAT: 'Không đạt',
  TAT_CA: 'Tất cả sinh viên', THUONG: 'Thông thường', UT1: 'Nhóm UT1', UT2: 'Nhóm UT2', UT3: 'Nhóm UT3',
  ADMIN: 'Quản trị', MANAGER: 'Cán bộ quản lý', STUDENT: 'Sinh viên',
  OPERATOR: 'Vận hành – kế toán', TECHNICIAN: 'Kỹ thuật', ACCOUNTANT: 'Kế toán',
  DU_KIEN: 'Dự kiến', DA_XAC_NHAN: 'Đã xác nhận', DA_HUY: 'Đã hủy',
  DA_XEP_DU_KIEN: 'Đã xếp dự kiến', CHUA_XEP: 'Chưa xếp', DA_CHOT: 'Đã chốt',
  CHUA_THANH_TOAN: 'Chưa thanh toán', DA_THANH_TOAN: 'Đã thanh toán', QUA_HAN: 'Quá hạn',
  MOI: 'Mới gửi', DA_TIEP_NHAN: 'Đã tiếp nhận', DANG_XU_LY: 'Đang xử lý',
  DA_HOAN_THANH: 'Đã hoàn thành', TU_CHOI: 'Từ chối',
  CHO_NHAN_PHONG: 'Chờ nhận phòng', CON_HIEU_LUC: 'Còn hiệu lực', DA_THANH_LY: 'Đã thanh lý',
  DIEN: 'Điện', NUOC: 'Nước', NOI_THAT: 'Nội thất', THIET_BI: 'Thiết bị', MANG: 'Mạng internet', KHAC: 'Khác',
  KHAN: 'Khẩn cấp', HET_HAN: 'Hết hạn'
};
export const maintenanceCategories = ['DIEN','NUOC','NOI_THAT','THIET_BI','MANG','KHAC'];
/** 2026-09 → 09/2026 */
export const monthLabel = value => value ? `${value.slice(5)}/${value.slice(0,4)}` : '—';
export const termLabel = (start, end) => start && end ? `${monthLabel(start)} – ${monthLabel(end)}` : 'Không giới hạn';
/** Tháng hiện tại theo giờ máy (YYYY-MM). */
export function thisMonth() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
/** Thời hạn hợp đồng mặc định theo học kỳ (giống server). */
export function defaultTerm(semester, academicYear) {
  const years = /^(\d{4})-(\d{4})$/.exec(academicYear || '');
  if (!years) return { term_start: '', term_end: '' };
  const [, first, second] = years;
  if (Number(semester) === 1) return { term_start: `${first}-09`, term_end: `${second}-01` };
  if (Number(semester) === 2) return { term_start: `${second}-02`, term_end: `${second}-06` };
  return { term_start: `${second}-07`, term_end: `${second}-08` };
}

export const auditActions = {
  CHANGE_PASSWORD: 'Đổi mật khẩu',
  CREATE_BUILDING: 'Tạo tòa nhà', UPDATE_BUILDING: 'Sửa tòa nhà',
  CREATE_ROOM_TYPE: 'Tạo loại phòng', UPDATE_ROOM_TYPE: 'Sửa loại phòng',
  CREATE_ROOM: 'Tạo phòng', UPDATE_ROOM: 'Sửa phòng', CREATE_BED: 'Thêm giường', UPDATE_BED: 'Đổi trạng thái giường',
  CREATE_STUDENT: 'Tạo sinh viên', UPDATE_STUDENT: 'Sửa sinh viên',
  CREATE_ROUND: 'Tạo đợt đăng ký', UPDATE_ROUND: 'Sửa đợt đăng ký',
  SUBMIT_APPLICATION: 'Nộp hồ sơ', SUPPLEMENT_APPLICATION: 'Bổ sung hồ sơ', WITHDRAW_APPLICATION: 'Rút hồ sơ',
  REVIEW_APPLICATION: 'Xét duyệt hồ sơ', REVOKE_APPLICATION: 'Thu hồi kết quả Đạt',
  GENERATE_ALLOCATION_PLAN: 'Tạo phương án phân phòng', MOVE_ALLOCATION_STUDENT: 'Chuyển phòng trong phương án',
  CONFIRM_ALLOCATION_PLAN: 'Xác nhận phương án',
  CHECK_IN_CONTRACT: 'Nhận phòng', CANCEL_CONTRACT: 'Hủy hợp đồng', TERMINATE_CONTRACT: 'Thanh lý hợp đồng',
  RECORD_METER_READING: 'Ghi chỉ số điện nước', DELETE_METER_READING: 'Xóa chỉ số điện nước',
  GENERATE_RENT_INVOICES: 'Lập hóa đơn tiền phòng', RECONCILE_INVOICE: 'Đối soát hóa đơn',
  CREATE_MAINTENANCE_REQUEST: 'Gửi yêu cầu sửa chữa', HANDLE_MAINTENANCE_REQUEST: 'Xử lý yêu cầu sửa chữa',
  CANCEL_MAINTENANCE_REQUEST: 'Hủy yêu cầu sửa chữa'
};
export const auditEntities = {
  accounts: 'Tài khoản', buildings: 'Tòa nhà', room_types: 'Loại phòng', rooms: 'Phòng', beds: 'Giường',
  students: 'Sinh viên', registration_rounds: 'Đợt đăng ký', applications: 'Hồ sơ',
  allocation_plans: 'Phương án phân phòng', dorm_contracts: 'Hợp đồng', meter_readings: 'Chỉ số điện nước',
  invoices: 'Hóa đơn', maintenance_requests: 'Yêu cầu sửa chữa'
};
const auditFields = {
  status: 'Trạng thái', from: 'Từ', reason: 'Lý do', round: 'Đợt', roomType: 'Loại phòng', seed: 'Mã lần chạy',
  assigned: 'Số SV được xếp', bed: 'Giường', student: 'Sinh viên', room: 'Phòng', category: 'Loại', priority: 'Mức độ',
  residents: 'Số SV tính tiền', invoices_reset: 'Hóa đơn bỏ điện nước', created: 'Số hóa đơn', oldStatus: 'Trạng thái cũ',
  newStatus: 'Trạng thái mới', quota: 'Chỉ tiêu', moves: 'Chuyển', borrowedRooms: 'Phòng mượn giới'
};
/** Metadata JSON của nhật ký → "Trạng thái: Đạt · Lý do: ..." */
export function auditDetail(metadata) {
  if (!metadata) return '—';
  let data;
  try { data = JSON.parse(metadata); } catch { return metadata; }
  const show = value => Array.isArray(value)
    ? value.map(v => typeof v === 'object' && v ? [v.full_name, v.from && v.to ? `${v.from} → ${v.to}` : ''].filter(Boolean).join(' ') : show(v)).join(', ') || '—'
    : typeof value === 'string' ? label(value) : typeof value === 'object' && value ? JSON.stringify(value) : String(value);
  const shown = Object.entries(data).filter(([, value]) => value != null && value !== '' && !(Array.isArray(value) && !value.length));
  return shown.length ? shown.map(([key, value]) => `${auditFields[key] || key}: ${show(value)}`).join(' · ') : '—';
}
export const label = value => statusText[value] || value || '—';
export const money = value => `${new Intl.NumberFormat('vi-VN').format(value ?? 0)} đ`;
export const dateTime = value => value ? new Date(value).toLocaleString('vi-VN') : '—';
export const shortDate = value => value ? new Date(value).toLocaleDateString('vi-VN') : '—';
export function dateInputNow(daysFromToday = 0) {
  const now = new Date(Date.now() + daysFromToday * 86_400_000);
  const localTime = new Date(now.valueOf() - now.getTimezoneOffset() * 60_000);
  return localTime.toISOString().slice(0,16);
}
export const asISO = value => value ? new Date(value).toISOString() : '';
export const fromISO = value => value ? dateInputNowOffset(new Date(value)) : '';
function dateInputNowOffset(date) {
  const local = new Date(date.valueOf()-date.getTimezoneOffset()*60_000);
  return local.toISOString().slice(0,16);
}
