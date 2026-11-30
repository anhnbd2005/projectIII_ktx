/**
 * THUẬT TOÁN PHÂN PHÒNG — PHẦN CẦN TRIỂN KHAI
 *
 * File này chỉ còn KHUNG: tên hàm, dữ liệu vào/ra mà phần còn lại của hệ thống (server/src/api.js,
 * src/pages/Allocation.jsx) đang sử dụng, và hàm kiểm tra ràng buộc cứng. Cách chọn hồ sơ, cách xếp
 * phòng, hàm đánh giá và tham số do người triển khai tự thiết kế.
 *
 * Được gọi từ api.js:
 *   - GET  /api/fifo/:round                → selectApplications(...)   (xem trước, không ghi CSDL)
 *   - POST /api/allocation-plans/generate  → selectApplications(...) rồi runAllocation(...)
 *     Kết quả được lưu vào allocation_plans / allocation_details (trạng thái DU_KIEN, chưa giữ giường).
 *   - POST /api/allocation-plans/:code/confirm → api.js tự kiểm tra lại và giữ giường, tạo hợp đồng.
 */

/**
 * Một hồ sơ (application) do api.js truyền vào — đã lọc: trạng thái DAT, chưa từng có hợp đồng,
 * đã sắp theo submitted_at ASC, code ASC.
 * @typedef {Object} Application
 * @property {string} code               Mã hồ sơ
 * @property {string} student_code
 * @property {string} round_code
 * @property {string} submitted_at       ISO 8601, thời điểm nộp (server ghi)
 * @property {string} room_type_code     Loại phòng sinh viên đăng ký (VD 'P6', 'P8', 'P10')
 * @property {string} full_name
 * @property {'NAM'|'NU'} gender
 * @property {string|null} faculty
 * @property {string|null} cohort
 * @property {string|null} hometown_province
 * @property {number|null} training_score   Điểm rèn luyện 0–100; null nếu chưa có (VD tân sinh viên)
 */

/**
 * Một giường trống do api.js truyền vào — đã lọc: beds.status = 'TRONG', phòng BINH_THUONG, tòa HOAT_DONG.
 * @typedef {Object} Bed
 * @property {string} code
 * @property {string} room_code
 * @property {number} bed_number
 * @property {'TRONG'} status
 * @property {string} room_type_code
 * @property {number} floor
 * @property {string} building_code
 * @property {'NAM'|'NU'} gender_policy    Giới tính của tòa
 * @property {number} occupied_beds         Số giường trong cùng phòng đang GIU_CHO / DANG_O
 */

/**
 * Chọn những hồ sơ được đưa vào bước xếp phòng; phần còn lại vào danh sách chờ.
 *
 * @param {Application[]} applications  Hồ sơ hợp lệ của đợt (thứ tự như mô tả ở trên)
 * @param {Bed[]} beds                  Giường trống hợp lệ hiện tại
 * @param {number} quota                Chỉ tiêu còn lại = registration_rounds.quota − số hợp đồng đang hiệu lực của đợt
 * @returns {{ selected: Application[], waiting: { application: Application, reason: string }[] }}
 *   - selected: hồ sơ đưa vào runAllocation
 *   - waiting : hồ sơ không được chọn, kèm lý do hiển thị cho cán bộ
 */
export function selectApplications(applications, beds, quota) {
  // TODO: triển khai quy tắc chọn hồ sơ.
  // Tạm thời: chưa chọn ai, để màn hình FIFO hiển thị rõ là chưa có thuật toán.
  return {
    selected: [],
    waiting: applications.map(application => ({ application, reason: 'Chưa triển khai thuật toán chọn hồ sơ' }))
  };
}

/**
 * Xếp các hồ sơ đã chọn vào giường.
 *
 * @param {Object} input
 * @param {Application[]} input.applications  = selected của selectApplications
 * @param {Bed[]} input.beds                  Giường trống hợp lệ hiện tại
 * @param {string} input.seed                 "Mã lần chạy" cán bộ nhập; cùng dữ liệu + cùng seed nên cho cùng kết quả
 * @param {Object} [input.config]             Tham số từ màn hình Phân phòng: { starts, iterations }
 *                                            (ý nghĩa do người triển khai quy định; có thể bỏ qua)
 * @returns {{
 *   assignments: { application: Application, bed: Bed, compatibilityScore: number|null }[],
 *   unassigned:  { application: Application, reason: string }[],
 *   score:  { compatScore: number, balanceScore: number, planScore: number },
 *   config: Object,
 *   trace:  { seed: string, stages: string[], segments: Object[], verified: boolean, violations: string[] }
 * }}
 *
 * Ghi chú cho giao diện (src/pages/Allocation.jsx):
 *   - score.* được hiển thị ở mục "Kết quả phương án" (số thực, khuyến nghị 0–1).
 *   - trace.stages: tên các bước, hiển thị ở mục "Quá trình lập phương án".
 *   - trace.segments: mỗi phần tử { key, students, beds, best_score?, note?, result?,
 *       starts?: [{ start, score, initial_score?, accepted_moves?, attempted_moves?, ... }] }.
 *     Có thể đổi cấu trúc này, nhưng khi đổi cần sửa phần hiển thị tương ứng trong Allocation.jsx.
 *   - compatibilityScore: hiển thị ở cột "Điểm cá nhân"; null hiển thị "—".
 */
export function runAllocation({ applications, beds, seed = 'KTX-DEMO', config = {} }) {
  // TODO: triển khai thuật toán xếp phòng.
  const assignments = [];
  const violations = verifyHardConstraints(assignments);
  if (violations.length) throw new Error(`Phương án vi phạm ràng buộc: ${violations.join('; ')}`);
  return {
    assignments,
    unassigned: applications.map(application => ({ application, reason: 'Chưa triển khai thuật toán phân phòng' })),
    score: { compatScore: 0, balanceScore: 0, planScore: 0 },
    config: { ...config },
    trace: { seed, stages: [], segments: [], verified: true, violations }
  };
}

/**
 * Ràng buộc cứng — phương án nào cũng phải thỏa trước khi được lưu.
 * Nên gọi hàm này với kết quả trước khi trả về (như trong runAllocation ở trên).
 * @param {{ application: Application, bed: Bed }[]} assignments
 * @returns {string[]} danh sách vi phạm (rỗng = hợp lệ)
 */
export function verifyHardConstraints(assignments) {
  const violations = [];
  const applications = new Set();
  const beds = new Set();
  for (const item of assignments) {
    if (applications.has(item.application.code)) violations.push(`Hồ sơ trùng: ${item.application.code}`);
    if (beds.has(item.bed.code)) violations.push(`Giường trùng: ${item.bed.code}`);
    applications.add(item.application.code);
    beds.add(item.bed.code);
    if (item.application.gender !== item.bed.gender_policy) violations.push(`Sai giới tính: ${item.application.code}`);
    if (item.application.room_type_code !== item.bed.room_type_code) violations.push(`Sai loại phòng: ${item.application.code}`);
    if (item.bed.status !== 'TRONG') violations.push(`Giường không trống: ${item.bed.code}`);
  }
  return violations;
}
