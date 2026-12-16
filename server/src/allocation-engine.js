/**
 * THUẬT TOÁN PHÂN PHÒNG: Balanced Greedy + Simulated Annealing.
 *
 * Hàm thuần: không đọc/ghi CSDL. Dữ liệu vào do allocation-data.js chuẩn bị.
 *   Bước 1–2  checkFeasibility, assignRoomGender  kiểm tra đủ chỗ, gán giới tính phòng trống, tách nhóm
 *   Bước 3    planRooms, balancedGreedy       số người mỗi phòng, phương án đầu X0
 *   Bước 4    evaluate                        F = SimScore − λ1·Var(tỉ lệ lấp đầy)
 *   Bước 5    anneal                          SA chỉ dùng phép Swap, chạy nhiều lần từ X0
 *   Bước 6    verifyHardConstraints, report   kiểm tra, phân giường, thống kê
 *
 * Mọi hồ sơ đưa vào đều được xếp; không đủ chỗ thì báo lỗi, không có danh sách chờ.
 * Thời gian nộp không ảnh hưởng đến kết quả.
 * Được gọi từ api.js: GET /api/fifo/:round, POST /api/allocation-plans/generate.
 *
 * @typedef {Object} Person  Trường bị thiếu (null, rỗng) thì tiêu chí đó bị bỏ qua.
 * @property {string} student_code
 * @property {string|null} [province_code]
 * @property {string|null} [commune_code]   Mã xã/phường
 * @property {string|null} [region_code]
 * @property {string|null} [school_code]
 * @property {string|null} [program_code]  Chương trình chuẩn và tiên tiến là hai mã khác nhau → khác ngành
 * @property {string|null} [cohort]
 *
 * @typedef {Person & { code: string, gender: 'NAM'|'NU', room_type_code: string }} Application
 * @typedef {Person & { room_code: string }} Resident  Người đang ở sẵn, không bị di chuyển
 *
 * @typedef {Object} Bed  Giường trống
 * @property {string} code
 * @property {string} room_code
 * @property {number} bed_number
 * @property {'TRONG'} status
 * @property {string} room_type_code
 * @property {number} floor
 * @property {string} building_code
 * @property {'NAM'|'NU'} gender_policy  Giới tính hiện tại của phòng: theo người đang ở, phòng trống thì theo tòa
 * @property {0|1} [can_lend]           1 = phòng trống, được phép gán cho giới kia
 * @property {number} occupied_beds  Số giường trong phòng đang GIU_CHO / DANG_O
 * @property {number} capacity       Sức chứa của loại phòng
 */

/** Tiêu chí tương đồng: trọng số w_k và trường dữ liệu để so sánh. */
export const CRITERIA = {
  province: { weight: 0.28, field: 'province_code' },
  commune: { weight: 0.08, field: 'commune_code' },
  region: { weight: 0.12, field: 'region_code' },
  school: { weight: 0.16, field: 'school_code' },
  program: { weight: 0.24, field: 'program_code' },
  cohort: { weight: 0.12, field: 'cohort' }
};
const CRITERIA_LIST = Object.entries(CRITERIA);
/** Trọng số mặc định, dùng khi màn hình Phân phòng không gửi trọng số riêng: { province: 0.28, … } */
export const DEFAULT_WEIGHTS = Object.fromEntries(CRITERIA_LIST.map(([name, criterion]) => [name, criterion.weight]));

/** Tham số mặc định của SA; starts và iterations lấy từ màn hình Phân phòng. */
export const DEFAULTS = {
  starts: 8,          // N_run
  iterations: 2000,   // số phép thử trên mỗi phòng trong một lần chạy; L = iterations × R / số mức nhiệt độ
  t0: 0.02, alpha: 0.95, tMin: 0.0005, // theo thang RoomScore; trong SA được chia cho số phòng R
  patience: 30,       // K: số chu kỳ liên tiếp không cải thiện thì dừng, chỉ đếm từ nửa sau
  lambda1: 0.5        // hệ số phạt phương sai tỉ lệ lấp đầy
};
const EPSILON = 1e-9;

const segmentKey = (gender, roomType) => `${gender}::${roomType}`;
const applicationKey = application => segmentKey(application.gender, application.room_type_code);
const bedKey = bed => segmentKey(bed.gender_policy, bed.room_type_code);
const pairCount = k => k * (k - 1) / 2;

function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

// ---------------------------------------------------------------- Độ tương đồng

/** s_k(A,B): 1 nếu giống, 0 nếu khác, null nếu một trong hai thiếu dữ liệu. */
function criterionSimilarity(a, b, field) {
  const x = String(a[field] ?? '').normalize('NFC').trim().toLowerCase();
  const y = String(b[field] ?? '').normalize('NFC').trim().toLowerCase();
  return x && y ? Number(x === y) : null;
}

/** Sim(A,B) = Σ w_k·s_k / Σ w_k trên các tiêu chí cả hai cùng có dữ liệu; không có tiêu chí nào thì 0. */
export function similarity(a, b, weights = DEFAULT_WEIGHTS) {
  let total = 0, weight = 0;
  for (const [name, criterion] of CRITERIA_LIST) {
    const w = weights[name] ?? 0; // 0 = không xét tiêu chí này
    if (!w) continue;
    const value = criterionSimilarity(a, b, criterion.field);
    if (value === null) continue;
    total += w * value;
    weight += w;
  }
  return weight ? total / weight : 0;
}

// ---------------------------------------------------------------- Bước 1–2: kiểm tra khả thi, gán giới tính phòng trống

const otherGender = gender => (gender === 'NAM' ? 'NU' : 'NAM');
const countBeds = rooms => rooms.reduce((sum, room) => sum + room.beds.length, 0);

/**
 * Chia các phòng trống cho nam và nữ sao cho nam có ít nhất needNam giường, nữ ít nhất needNu giường,
 * và ít phòng phải đổi giới nhất. Quy hoạch động theo tổng số giường của nam nên luôn tìm ra nếu có.
 * @returns {Set|null} Các phòng phải đổi giới; null nếu không có cách chia.
 */
function splitEmptyRooms(rooms, needNam, needNu) {
  const total = countBeds(rooms);
  let cost = new Array(total + 1).fill(Infinity);
  cost[0] = 0;
  const toNam = [];
  for (const room of rooms) {
    const size = room.beds.length, home = room.gender_policy;
    const next = new Array(total + 1).fill(Infinity), choice = new Uint8Array(total + 1);
    for (let sum = 0; sum <= total; sum += 1) {
      const asNu = cost[sum] + (home === 'NU' ? 0 : 1);
      const asNam = sum >= size ? cost[sum - size] + (home === 'NAM' ? 0 : 1) : Infinity;
      // Bằng nhau thì giữ nguyên giới → phòng đứng trước trong danh sách được đổi trước.
      const nam = asNam < asNu || (asNam === asNu && home === 'NAM');
      next[sum] = nam ? asNam : asNu;
      choice[sum] = nam ? 1 : 0;
    }
    cost = next;
    toNam.push(choice);
  }
  let best = -1;
  for (let sum = Math.max(0, needNam); sum <= total - Math.max(0, needNu); sum += 1) {
    if (cost[sum] < Infinity && (best < 0 || cost[sum] < cost[best])) best = sum;
  }
  if (best < 0) return null;
  const moved = new Set();
  for (let index = rooms.length - 1, sum = best; index >= 0; index -= 1) {
    const gender = toNam[index][sum] ? 'NAM' : 'NU';
    if (gender !== rooms[index].gender_policy) moved.add(rooms[index]);
    if (gender === 'NAM') sum -= rooms[index].beds.length;
  }
  return moved;
}

/**
 * Gán giới tính cho phòng trống dùng chung, theo từng loại phòng.
 * Đủ phòng thì mỗi giới ở tòa của mình. Thiếu thì đổi giới ít phòng trống nhất (chỉ phòng can_lend).
 * Không có cách nào đủ chỗ cho cả hai giới thì ghi vào shortages.
 * @param {Application[]} applications
 * @param {Bed[]} beds
 * @returns {{ beds: Bed[], borrowed: { room_code: string, room_type_code: string, from: string, to: string }[],
 *   shortages: { room_type_code: string, nam: number, nu: number, beds: number, unlockable: boolean, rooms_needed: number }[] }}
 *   beds: như đầu vào, nhưng gender_policy của phòng được mượn đã đổi sang giới mượn.
 */
export function assignRoomGender(applications, beds) {
  const demand = groupBy(applications, applicationKey);
  const rooms = [...groupBy(beds, bed => bed.room_code)].map(([code, items]) => ({ ...items[0], code, beds: items }));
  const borrowed = [], shortages = [];
  for (const type of new Set(applications.map(a => a.room_type_code))) {
    const side = gender => {
      const own = rooms.filter(room => room.room_type_code === type && room.gender_policy === gender);
      const empty = own.filter(room => room.occupied_beds === 0);
      const students = demand.get(segmentKey(gender, type))?.length ?? 0;
      // N' trong proposal: số người còn lại sau khi lấp các phòng đã có người.
      const needed = Math.max(0, students - countBeds(own.filter(room => room.occupied_beds > 0)));
      return { gender, students, beds: countBeds(own), empty, needed, missing: needed - countBeds(empty) };
    };
    const nam = side('NAM'), nu = side('NU');
    if (nam.missing <= 0 && nu.missing <= 0) continue;
    const split = (canLend, extra = []) => {
      const fixed = me => countBeds(me.empty.filter(room => !canLend(room)));
      // Đổi từ tầng cao nhất trở xuống để các phòng đổi giới nằm gần nhau.
      const pool = [...nam.empty, ...nu.empty, ...extra].filter(canLend)
        .sort((a, b) => (a.building_code < b.building_code ? 1 : a.building_code > b.building_code ? -1 : 0)
          || b.floor - a.floor || (a.code < b.code ? 1 : -1));
      return splitEmptyRooms(pool, nam.needed - fixed(nam), nu.needed - fixed(nu));
    };
    const moved = split(room => room.can_lend);
    if (moved) {
      for (const room of moved) {
        borrowed.push({ room_code: room.code, room_type_code: type, from: room.gender_policy, to: otherGender(room.gender_policy) });
      }
      continue;
    }
    // Số phòng trống tối thiểu cần thêm để xếp hết.
    const sample = rooms.find(room => room.room_type_code === type);
    const size = sample ? sample.capacity ?? sample.occupied_beds + sample.beds.length : 1;
    const added = { gender_policy: 'NAM', building_code: '', floor: 0, code: '', can_lend: 1, beds: new Array(size) };
    let needed = 1;
    while (!split(room => room.can_lend, new Array(needed).fill(added))) needed += 1;
    shortages.push({ room_type_code: type, nam: nam.students, nu: nu.students, beds: nam.beds + nu.beds,
      unlockable: split(() => true) !== null, rooms_needed: sample ? needed : null });
  }
  const newGender = new Map(borrowed.map(item => [item.room_code, item.to]));
  return { borrowed, shortages,
    beds: beds.map(bed => (newGender.has(bed.room_code) ? { ...bed, gender_policy: newGender.get(bed.room_code) } : bed)) };
}

/**
 * Điều kiện để chạy: mọi hồ sơ đều có thể được xếp. Không có danh sách chờ.
 * @param {number} quota  Chỉ tiêu còn lại của đợt
 * @returns {string[]} Lý do chưa chạy được (rỗng = chạy được)
 */
export function checkFeasibility(applications, beds, quota) {
  const problems = [];
  if (applications.length > quota) {
    problems.push(`Có ${applications.length} hồ sơ Đạt nhưng chỉ tiêu còn ${quota}: cần lọc lại hồ sơ ở bước xét duyệt`);
  }
  for (const item of assignRoomGender(applications, beds).shortages) {
    problems.push(`Phòng ${item.room_type_code}: ${item.nam + item.nu} sinh viên (${item.nam} nam, ${item.nu} nữ), ${item.beds} giường trống`
      + (item.unlockable ? '; sẽ đủ nếu bật "dùng chung" cho các phòng trống đang cố định giới tính'
        : item.rooms_needed ? `; cần thêm ít nhất ${item.rooms_needed} phòng` : '; chưa có phòng nào thuộc loại này'));
  }
  return problems;
}

// ---------------------------------------------------------------- Bước 3: phương án ban đầu

/**
 * Chọn phòng và số người mới mỗi phòng. Cần: count ≤ số giường.
 *  - Phòng đã có người: lấp trước, phòng ít giường trống nhất trước.
 *  - Còn lại N': mở ít phòng trống nhất rồi chia đều (d phòng q+1 người, các phòng khác q người).
 */
export function planRooms(beds, count) {
  const rooms = [...groupBy(beds, bed => bed.room_code)].map(([code, items]) => ({
    code, size: 0, occupied: items[0].occupied_beds,
    capacity: items[0].capacity ?? items[0].occupied_beds + items.length,
    building: items[0].building_code, floor: items[0].floor,
    beds: [...items].sort((a, b) => a.bed_number - b.bed_number)
  }));
  const byPlace = (a, b) => (a.building < b.building ? -1 : a.building > b.building ? 1 : 0)
    || a.floor - b.floor || (a.code < b.code ? -1 : 1);
  const partial = rooms.filter(room => room.occupied > 0)
    .sort((a, b) => a.beds.length - b.beds.length || byPlace(a, b));
  const empty = rooms.filter(room => room.occupied === 0)
    .sort((a, b) => b.beds.length - a.beds.length || byPlace(a, b));

  let remaining = count;
  for (const room of partial) {
    room.size = Math.min(room.beds.length, remaining);
    remaining -= room.size;
  }
  const opened = [];
  for (let free = 0; free < remaining;) {
    const room = empty[opened.length];
    opened.push(room);
    free += room.beds.length;
  }
  // Chia lần lượt từng người; với các phòng cùng sức chứa, kết quả đúng bằng công thức q, d.
  while (remaining > 0) {
    for (const room of opened) {
      if (remaining > 0 && room.size < room.beds.length) { room.size += 1; remaining -= 1; }
    }
  }
  return [...partial, ...opened].filter(room => room.size > 0);
}

/**
 * Balanced Greedy. Phòng trống: hạt giống là người có tổng tương đồng cao nhất với những người chưa xếp.
 * Phòng đã có người: nhóm ban đầu là những người đang ở. Bằng điểm thì chọn mã sinh viên nhỏ hơn.
 * @param {number[][]} matrix   Ma trận tương đồng, chỉ số 0..n−1 là sinh viên mới, từ n là người đang ở
 * @param {string[]} codes      Mã của n sinh viên mới
 * @param {number[]} sizes      Số người mới mỗi phòng (tổng = n)
 * @param {number[][]} fixed    Chỉ số người đang ở của từng phòng
 */
export function balancedGreedy(matrix, codes, sizes, fixed = sizes.map(() => [])) {
  const left = new Set(codes.map((_, index) => index));
  const totals = codes.map((_, i) => codes.reduce((sum, __, j) => sum + (i === j ? 0 : matrix[i][j]), 0));
  const best = scores => {
    let choice = -1;
    for (const index of left) {
      if (choice < 0 || scores[index] > scores[choice] + EPSILON
        || (scores[index] > scores[choice] - EPSILON && codes[index] < codes[choice])) choice = index;
    }
    return choice;
  };
  return sizes.map((size, r) => {
    const members = [];
    const affinity = codes.map((_, i) => fixed[r].reduce((sum, j) => sum + matrix[i][j], 0));
    while (members.length < size) {
      const added = best(members.length || fixed[r].length ? affinity : totals);
      left.delete(added);
      members.push(added);
      for (const index of left) {
        affinity[index] += matrix[added][index];
        totals[index] -= matrix[added][index];
      }
    }
    return members;
  });
}

// ---------------------------------------------------------------- Bước 4: hàm đánh giá

/** RoomScore: tương đồng trung bình của các cặp trong phòng; null nếu chưa đủ hai người. */
function roomScore(people, matrix) {
  if (people.length < 2) return null;
  let total = 0;
  for (let i = 0; i < people.length; i += 1) {
    for (let j = i + 1; j < people.length; j += 1) total += matrix[people[i]][people[j]];
  }
  return total / pairCount(people.length);
}

/**
 * F(X) = SimScore(X) − λ1·Var(x) − λ2·(R_used − R_min).
 * planRooms luôn mở số phòng mới ít nhất và SA chỉ hoán đổi, nên R_used = R_min và số hạng λ2 bằng 0.
 */
function evaluate(scores, occupancies, lambda1) {
  const known = scores.filter(score => score !== null);
  const mean = list => list.reduce((sum, value) => sum + value, 0) / list.length;
  const sim = known.length ? mean(known) : 0;
  const average = occupancies.length ? mean(occupancies) : 0;
  const variance = occupancies.length ? mean(occupancies.map(x => (x - average) ** 2)) : 0;
  return { sim, variance, objective: sim - lambda1 * variance };
}

// ---------------------------------------------------------------- Bước 5: Simulated Annealing

/** Sinh số giả ngẫu nhiên [0, 1) tất định theo chuỗi (băm FNV-1a → mulberry32). */
function createRandom(text) {
  let state = 2166136261;
  for (let i = 0; i < text.length; i += 1) state = Math.imul(state ^ text.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Một lần chạy SA từ X0. Swap giữ nguyên số người mỗi phòng nên Var và số phòng không đổi:
 * ΔF = ΔSimScore, chỉ phụ thuộc hai phòng có người đổi chỗ.
 * SimScore là trung bình trên R phòng nên ΔF tỉ lệ với 1/R. Nhiệt độ cũng chia cho R, nếu không thì
 * với nhóm nhiều phòng, mọi nước đi xấu đều được nhận và SA thành đi ngẫu nhiên.
 */
function anneal(initial, fixed, matrix, settings, random) {
  const members = initial.map(list => [...list]);
  const headcounts = members.map((list, r) => list.length + fixed[r].length);
  const counted = headcounts.filter(k => k >= 2).length;
  const pairWeight = headcounts.map(k => (k >= 2 ? 1 / pairCount(k) / counted : 0));
  const cycles = Math.max(1, Math.ceil(Math.log(settings.tMin / settings.t0) / Math.log(settings.alpha)));
  const trials = Math.max(1, Math.ceil(settings.iterations * members.length / cycles)); // L
  let gain = 0, bestGain = 0, best = initial, accepted = 0, attempted = 0, stale = 0;

  for (let cycle = 0, T = settings.t0 / Math.max(1, counted); cycle < cycles && stale < settings.patience; cycle += 1, T *= settings.alpha) {
    let improved = false;
    for (let trial = 0; trial < trials; trial += 1) {
      const ra = Math.floor(random() * members.length);
      let rb = Math.floor(random() * (members.length - 1));
      if (rb >= ra) rb += 1;
      const ia = Math.floor(random() * members[ra].length), ib = Math.floor(random() * members[rb].length);
      const a = members[ra][ia], b = members[rb][ib];
      let changeA = 0, changeB = 0;
      for (const m of members[ra]) if (m !== a) changeA += matrix[b][m] - matrix[a][m];
      for (const m of fixed[ra]) changeA += matrix[b][m] - matrix[a][m];
      for (const m of members[rb]) if (m !== b) changeB += matrix[a][m] - matrix[b][m];
      for (const m of fixed[rb]) changeB += matrix[a][m] - matrix[b][m];
      const delta = changeA * pairWeight[ra] + changeB * pairWeight[rb];
      attempted += 1;
      if (delta >= 0 || random() < Math.exp(delta / T)) {
        members[ra][ia] = b;
        members[rb][ib] = a;
        gain += delta;
        accepted += 1;
        if (gain > bestGain + EPSILON) {
          bestGain = gain;
          best = members.map(list => [...list]);
          improved = true;
        }
      }
    }
    // Nửa đầu nhiệt độ còn cao, chưa vượt được Greedy là bình thường → chưa đếm.
    stale = improved || cycle < cycles / 2 ? 0 : stale + 1;
  }
  return { members: best, gain: bestGain, accepted, attempted };
}

/** Xếp một nhóm (giới tính × loại phòng). Cần: 1 ≤ students.length ≤ beds.length. */
function solveSegment(key, students, beds, residentsByRoom, seed, settings) {
  const rooms = planRooms(beds, students.length);
  const people = [...students];
  const fixed = rooms.map(room => (residentsByRoom.get(room.code) ?? []).map(person => people.push(person) - 1));
  const matrix = people.map(a => people.map(b => similarity(a, b, settings.weights)));
  const initial = balancedGreedy(matrix, students.map(s => s.student_code), rooms.map(room => room.size), fixed);
  const occupancies = rooms.map(room => (room.occupied + room.size) / room.capacity);
  const score = members => evaluate(members.map((list, r) => roomScore([...fixed[r], ...list], matrix)),
    occupancies, settings.lambda1);

  const first = score(initial);
  const trace = { key, students: students.length, beds: beds.length, rooms: rooms.length,
    new_rooms: rooms.filter(room => room.occupied === 0).length, greedy_score: first.objective };
  let members = initial;
  if (rooms.length === 1) {
    trace.note = 'chỉ dùng một phòng, không cần tối ưu';
  } else {
    trace.starts = [];
    let bestGain = 0;
    for (let run = 1; run <= settings.starts; run += 1) {
      const result = anneal(initial, fixed, matrix, settings, createRandom(`${seed}|${key}|${run}`));
      trace.starts.push({ start: run, initial_score: first.objective, score: first.objective + result.gain,
        accepted_moves: result.accepted, attempted_moves: result.attempted });
      if (result.gain > bestGain + EPSILON) { bestGain = result.gain; members = result.members; }
    }
  }
  trace.best_score = score(members).objective;

  const assignments = rooms.flatMap((room, r) =>
    // Phân giường: theo thứ tự mã sinh viên.
    [...members[r]].sort((a, b) => a - b).map((index, position) => ({ application: students[index], bed: room.beds[position] })));
  return { assignments, trace };
}

// ---------------------------------------------------------------- Bước 6: tổng hợp

/**
 * Chấm điểm một phương án bất kỳ: do thuật toán xếp, hoặc sau khi cán bộ chuyển phòng bằng tay.
 * @param {Object} input
 * @param {{ application: Application, bed: Bed }[]} input.assignments
 * @param {Bed[]} input.beds         Mọi giường trống trước khi xếp
 * @param {Resident[]} input.residents
 * @param {number} [input.lambda1]
 * @param {Object} [input.weights]   Trọng số tiêu chí, mặc định DEFAULT_WEIGHTS
 * @returns {{ assignments: { application: Application, bed: Bed, compatibilityScore: number|null }[],
 *   rooms: Object[], score: Object, summary: Object }}
 */
export function evaluatePlan({ assignments, beds, residents = [], lambda1 = DEFAULTS.lambda1, weights = DEFAULT_WEIGHTS }) {
  const bedsByRoom = groupBy(beds, bed => bed.room_code);
  const residentsByRoom = groupBy(residents, person => person.room_code);
  const personal = new Map();
  const rooms = [...groupBy(assignments, item => item.bed.room_code)].map(([code, members]) => {
    const people = [...(residentsByRoom.get(code) ?? []), ...members.map(item => item.application)];
    const everyone = people.map((_, index) => index);
    const matrix = people.map(a => people.map(b => similarity(a, b, weights)));
    members.forEach((item, position) => {
      const me = people.length - members.length + position;
      personal.set(item, people.length < 2 ? null
        : everyone.reduce((sum, other) => sum + (other === me ? 0 : matrix[me][other]), 0) / (people.length - 1));
    });
    const { occupied_beds: occupied, capacity = occupied + bedsByRoom.get(code).length, room_type_code } = members[0].bed;
    const stats = {
      room_code: code, room_type_code, gender: members[0].application.gender, capacity,
      occupied_before: occupied, assigned_students: members.length, empty_beds: capacity - occupied - members.length,
      occupancy_rate: (occupied + members.length) / capacity, room_similarity_score: roomScore(everyone, matrix)
    };
    for (const [name, { field }] of CRITERIA_LIST) {
      let total = 0, pairs = 0;
      for (let i = 0; i < people.length; i += 1) {
        for (let j = i + 1; j < people.length; j += 1) {
          const value = criterionSimilarity(people[i], people[j], field);
          if (value !== null) { total += value; pairs += 1; }
        }
      }
      stats[`${name}_similarity`] = pairs ? total / pairs : null;
    }
    return stats;
  });

  const total = evaluate(rooms.map(room => room.room_similarity_score), rooms.map(room => room.occupancy_rate), lambda1);
  const average = name => {
    const known = rooms.map(room => room[name]).filter(value => value !== null);
    return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
  };
  return {
    assignments: assignments.map(item => ({ ...item, compatibilityScore: personal.get(item) })),
    rooms,
    score: { compatScore: total.sim, balanceScore: 1 - total.variance, planScore: total.objective },
    summary: {
      total_students: assignments.length,
      assigned_students: assignments.length,
      total_rooms: bedsByRoom.size,
      used_rooms: rooms.length,
      empty_rooms: [...bedsByRoom.values()].filter(items => items[0].occupied_beds === 0).length
        - rooms.filter(room => room.occupied_before === 0).length,
      remaining_beds: beds.length - assignments.length,
      objective_score: total.objective,
      ...Object.fromEntries(CRITERIA_LIST.map(([name]) => [`${name}_similarity`, average(`${name}_similarity`)]))
    }
  };
}

const positiveInteger = (value, fallback) => (Number.isInteger(value) && value > 0 ? value : fallback);

/**
 * Xếp MỌI hồ sơ vào giường. Ném lỗi nếu không đủ chỗ (gọi checkFeasibility trước để có thông báo).
 * @param {Object} input
 * @param {Application[]} input.applications  Hồ sơ Đạt đã lọc xong; thứ tự không ảnh hưởng kết quả
 * @param {Bed[]} input.beds
 * @param {Resident[]} [input.residents]      Người đang ở trong các phòng còn giường
 * @param {string} [input.seed]               Cùng dữ liệu + cùng seed → cùng kết quả
 * @param {Object} [input.config]             { starts, iterations, weights }, xem DEFAULTS và DEFAULT_WEIGHTS
 * @returns {{
 *   assignments: { application: Application, bed: Bed, compatibilityScore: number|null }[],
 *   score:  { compatScore: number, balanceScore: number, planScore: number },
 *   config: Object,
 *   trace:  Object
 * }}
 *   score: compatScore = SimScore, balanceScore = 1 − Var(tỉ lệ lấp đầy), planScore = F.
 *   trace: { seed, stages, segments, borrowed, rooms, summary, validation, verified, violations } – được lưu vào
 *   allocation_plans.trace_json và hiển thị ở src/pages/Allocation.jsx.
 */
export function runAllocation({ applications, beds, residents = [], seed = 'KTX-DEMO', config = {} }) {
  const settings = {
    ...DEFAULTS,
    starts: positiveInteger(config.starts, DEFAULTS.starts),
    iterations: positiveInteger(config.iterations, DEFAULTS.iterations),
    weights: config.weights ?? DEFAULT_WEIGHTS
  };
  const { beds: usableBeds, borrowed, shortages } = assignRoomGender(applications, beds);
  if (shortages.length) throw new Error(`Không đủ chỗ: ${checkFeasibility(applications, beds, Infinity).join('; ')}`);
  const ordered = [...applications].sort((a, b) => (a.student_code < b.student_code ? -1 : 1));
  const bedGroups = groupBy(usableBeds, bedKey);
  const residentsByRoom = groupBy(residents, person => person.room_code);
  const placed = [], segments = [];

  for (const [key, students] of groupBy(ordered, applicationKey)) {
    const solved = solveSegment(key, students, bedGroups.get(key), residentsByRoom, seed, settings);
    placed.push(...solved.assignments);
    segments.push(solved.trace);
  }

  const violations = verifyHardConstraints(placed);
  if (placed.length !== applications.length) violations.push('Còn sinh viên chưa được xếp');
  if (violations.length) throw new Error(`Phương án vi phạm ràng buộc: ${violations.join('; ')}`);

  const { assignments, rooms, score, summary } = evaluatePlan({ assignments: placed, beds, residents, lambda1: settings.lambda1, weights: settings.weights });
  return {
    assignments,
    score,
    config: settings,
    trace: {
      seed,
      stages: [
        'Kiểm tra đủ chỗ cho mọi hồ sơ Đạt',
        'Gán giới tính cho phòng trống dùng chung, tách nhóm theo giới tính và loại phòng',
        'Chọn phòng, chốt số người mỗi phòng',
        'Tạo phương án đầu bằng Balanced Greedy',
        'Tối ưu bằng Simulated Annealing (hoán đổi sinh viên)',
        'Kiểm tra ràng buộc cứng và phân giường'
      ],
      segments, borrowed, rooms, summary,
      validation: { unassigned_students: 0, violations: violations.length, validation_status: 'HOP_LE' },
      verified: true, violations
    }
  };
}

/**
 * Ràng buộc cứng — phương án nào cũng phải thỏa trước khi được lưu.
 * Mỗi giường chỉ dùng một lần nên số người mới không thể vượt số giường trống của phòng.
 * @param {{ application: Application, bed: Bed }[]} assignments
 * @returns {string[]} danh sách vi phạm (rỗng = hợp lệ)
 */
export function verifyHardConstraints(assignments) {
  const violations = [];
  const applications = new Set();
  const students = new Set();
  const beds = new Set();
  for (const item of assignments) {
    if (applications.has(item.application.code)) violations.push(`Hồ sơ trùng: ${item.application.code}`);
    if (students.has(item.application.student_code)) violations.push(`Sinh viên trùng: ${item.application.student_code}`);
    if (beds.has(item.bed.code)) violations.push(`Giường trùng: ${item.bed.code}`);
    applications.add(item.application.code);
    students.add(item.application.student_code);
    beds.add(item.bed.code);
    if (item.application.gender !== item.bed.gender_policy) violations.push(`Sai giới tính: ${item.application.code}`);
    if (item.application.room_type_code !== item.bed.room_type_code) violations.push(`Sai loại phòng: ${item.application.code}`);
    if (item.bed.status !== 'TRONG') violations.push(`Giường không trống: ${item.bed.code}`);
  }
  return violations;
}
