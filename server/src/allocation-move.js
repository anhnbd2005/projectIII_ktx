/**
 * Chỉnh tay phương án dự kiến: chuyển một sinh viên sang phòng khác, hoặc hoán đổi hai sinh viên.
 * Hàm thuần: nhận dữ liệu, trả về phương án mới; không ghi CSDL.
 */
import { evaluatePlan, verifyHardConstraints } from './allocation-engine.js';

const genderName = gender => (gender === 'NAM' ? 'nam' : 'nữ');

/** Lỗi do thao tác không hợp lệ; api.js trả nguyên văn cho cán bộ. */
export class MoveError extends Error {}

/** Dựng lại assignments từ các dòng đã lưu. Dữ liệu nền đã đổi (giường mất, hồ sơ rút…) thì báo tạo lại. */
function currentAssignments(details, input) {
  const applications = new Map(input.eligible.map(item => [item.code, item]));
  const beds = new Map(input.beds.map(bed => [bed.code, bed]));
  return details.map(({ application_code, bed_code }) => {
    const application = applications.get(application_code), bed = beds.get(bed_code);
    if (!application) throw new MoveError(`Hồ sơ ${application_code} không còn hợp lệ. Hãy tạo lại phương án.`);
    if (!bed) throw new MoveError(`Giường ${bed_code} trong phương án không còn trống. Hãy tạo lại phương án.`);
    return { application, bed };
  });
}

/**
 * Lý do sinh viên không thể vào phòng (rỗng = vào được).
 * @param {Object} application
 * @param {Object[]} roomBeds       Các giường trống ban đầu của phòng
 * @param {Object[]} roommates      Sinh viên khác của phương án sẽ ở cùng phòng sau khi chuyển
 */
function reasonsAgainst(application, roomBeds, roommates) {
  const [room] = roomBeds, reasons = [];
  if (application.room_type_code !== room.room_type_code) {
    reasons.push(`sai loại phòng: sinh viên đăng ký ${application.room_type_code}, phòng này là ${room.room_type_code}`);
  }
  if (room.occupied_beds > 0 || roommates.length) {
    // Phòng đã có người: giới tính theo người đang ở, hoặc theo những người cùng được xếp.
    const gender = room.occupied_beds > 0 ? room.gender_policy : roommates[0].gender;
    if (application.gender !== gender) reasons.push(`sai giới tính: phòng đang dành cho ${genderName(gender)}`);
  } else if (application.gender !== room.gender_policy && !room.can_lend) {
    reasons.push(`sai giới tính: phòng chỉ dành cho ${genderName(room.gender_policy)} theo tòa`);
  }
  return reasons;
}

/**
 * @param {Object} input            Kết quả loadAllocationInput
 * @param {{ application_code: string, bed_code: string }[]} details  Phương án hiện tại
 * @param {{ application_code: string, room_code?: string, swap_with?: string }} move
 *   room_code: chuyển vào giường trống số nhỏ nhất của phòng; swap_with: đổi giường với hồ sơ này
 * @param {{ lambda1?: number, weights?: Object }} [config]  Tham số đã lưu của phương án
 * @returns {{ changes: { application: Object, from: Object, to: Object }[], borrowed: Object[] } & ReturnType<evaluatePlan>}
 */
export function moveStudent(input, details, move, { lambda1, weights } = {}) {
  const before = currentAssignments(details, input);
  const bedsOf = code => input.beds.filter(bed => bed.room_code === code);
  const find = code => {
    const item = before.find(x => x.application.code === code);
    if (!item) throw new MoveError(`Hồ sơ ${code} không có trong phương án`);
    return item;
  };
  const item = find(move.application_code);
  const other = move.swap_with ? find(move.swap_with) : null;
  const target = other ? other.bed.room_code : move.room_code;
  if (item.bed.room_code === target) {
    throw new MoveError(other ? 'Hai sinh viên đang ở cùng phòng' : `${item.application.full_name} đang ở phòng ${target}`);
  }
  const targetBeds = bedsOf(target);
  if (!targetBeds.length) throw new MoveError(`Không chuyển được: phòng ${target} không còn giường trống hoặc không hoạt động`);

  const staying = room => before.filter(x => x.bed.room_code === room && x !== item && x !== other).map(x => x.application);
  const check = (application, room) => {
    const reasons = reasonsAgainst(application, bedsOf(room), staying(room));
    return reasons.length ? `${application.full_name} không vào được ${room} (${reasons.join('; ')})` : '';
  };
  const problems = [check(item.application, target), other ? check(other.application, item.bed.room_code) : ''].filter(Boolean);
  const used = new Set(before.map(x => x.bed.code));
  const freeBed = targetBeds.filter(bed => !used.has(bed.code)).sort((a, b) => a.bed_number - b.bed_number)[0];
  if (!other && !freeBed) {
    const broken = targetBeds[0].maintenance_beds;
    problems.push(`phòng ${target} ${broken ? `không còn giường dùng được (giường số ${broken} đang bảo trì)` : 'đã đủ người'}; hãy thả lên một sinh viên trong phòng để hoán đổi`);
  }
  if (problems.length) throw new MoveError(`Không chuyển được: ${problems.join('. ')}`);

  const destination = new Map([[item, other ? other.bed : freeBed]]);
  if (other) destination.set(other, item.bed);
  const after = before.map(x => ({ application: x.application, bed: destination.get(x) ?? x.bed }));
  // gender_policy của phòng mượn được ghi theo người ở, giống cách runAllocation làm.
  const violations = verifyHardConstraints(after.map(x => ({ ...x, bed: { ...x.bed, gender_policy: x.application.gender } })));
  if (violations.length) throw new MoveError(`Không chuyển được: ${violations.join('; ')}`);

  const borrowed = new Map();
  for (const { application, bed } of after) {
    if (application.gender !== bed.gender_policy) {
      borrowed.set(bed.room_code, { room_code: bed.room_code, room_type_code: bed.room_type_code, from: bed.gender_policy, to: application.gender });
    }
  }
  return {
    ...evaluatePlan({ assignments: after, beds: input.beds, residents: input.residents, lambda1, weights }),
    borrowed: [...borrowed.values()],
    changes: [...destination].map(([x, to]) => ({ application: x.application, from: x.bed, to }))
  };
}

/** Các phòng có thể nhận sinh viên, để vẽ bảng kéo thả. Người trong phương án lấy từ details. */
export function boardRooms(input, buildingNames) {
  const rooms = new Map();
  for (const bed of input.beds) {
    if (!rooms.has(bed.room_code)) {
      rooms.set(bed.room_code, { room_code: bed.room_code, building_name: buildingNames.get(bed.building_code), room_type_code: bed.room_type_code,
        floor: bed.floor, capacity: bed.capacity, occupied_beds: bed.occupied_beds, gender: bed.gender_policy, can_lend: bed.can_lend, maintenance_beds: bed.maintenance_beds, free_beds: 0, residents: [] });
    }
    rooms.get(bed.room_code).free_beds += 1;
  }
  for (const { room_code, student_code, full_name, program, cohort, hometown_province } of input.residents) {
    rooms.get(room_code)?.residents.push({ student_code, full_name, program, cohort, hometown_province });
  }
  return [...rooms.values()];
}
