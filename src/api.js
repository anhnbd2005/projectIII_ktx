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
  KHAN: 'Khẩn cấp'
};
export const maintenanceCategories = ['DIEN','NUOC','NOI_THAT','THIET_BI','MANG','KHAC'];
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
