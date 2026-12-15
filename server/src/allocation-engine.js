/**
 * THUẬT TOÁN PHÂN PHÒNG: Balanced Greedy + Simulated Annealing.
 *
 * Hàm thuần: không đọc/ghi CSDL. Dữ liệu vào do allocation-data.js chuẩn bị.
 *   Bước 1–2  selectApplications, groupBy     chọn hồ sơ, tách nhóm (giới tính × loại phòng)
 *   Bước 3    planRooms, balancedGreedy       số người mỗi phòng, phương án đầu X0
 *   Bước 4    evaluate                        F = SimScore − λ1·Var(tỉ lệ lấp đầy)
 *   Bước 5    anneal                          SA chỉ dùng phép Swap, chạy nhiều lần từ X0
 *   Bước 6    verifyHardConstraints, report   kiểm tra, phân giường, thống kê
 *
 * Được gọi từ api.js: GET /api/fifo/:round, POST /api/allocation-plans/generate.
 *
 * @typedef {Object} Person  Trường bị thiếu (null, rỗng) thì tiêu chí đó bị bỏ qua.
 * @property {string} student_code
 * @property {string|null} [province_code]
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
 * @property {'NAM'|'NU'} gender_policy
 * @property {number} occupied_beds  Số giường trong phòng đang GIU_CHO / DANG_O
 * @property {number} capacity       Sức chứa của loại phòng
 */

/** Tiêu chí tương đồng: trọng số w_k và trường dữ liệu để so sánh. */
export const CRITERIA = {
  province: { weight: 0.25, field: 'province_code' },
  region: { weight: 0.10, field: 'region_code' },
  school: { weight: 0.20, field: 'school_code' },
  program: { weight: 0.30, field: 'program_code' },
  cohort: { weight: 0.15, field: 'cohort' }
};
const CRITERIA_LIST = Object.entries(CRITERIA);

/** Tham số mặc định của SA; starts và iterations lấy từ màn hình Phân phòng. */
export const DEFAULTS = {
  starts: 8,          // N_run
  iterations: 2000,   // số phép thử trên mỗi phòng trong một lần chạy; L = iterations × R / số mức nhiệt độ
  t0: 0.02, alpha: 0.95, tMin: 0.0005, // theo thang RoomScore; trong SA được chia cho số phòng R
  patience: 30,       // K: số chu kỳ liên tiếp không cải thiện thì dừng
  lambda1: 0.5        // hệ số phạt phương sai tỉ lệ lấp đầy
};
const EPSILON = 1e-9;

const segmentKey = (gender, roomType) => `${gender}::${roomType}`;
const applicationKey = application => segmentKey(application.gender, application.room_type_code);
const bedKey = bed => segmentKey(bed.gender_policy, bed.room_type_code);
const noBedReason = application =>
  `Hết giường trống phòng ${application.room_type_code} cho ${application.gender === 'NAM' ? 'nam' : 'nữ'}`;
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
export function similarity(a, b) {
  let total = 0, weight = 0;
  for (const [, criterion] of CRITERIA_LIST) {
    const value = criterionSimilarity(a, b, criterion.field);
    if (value === null) continue;
    total += criterion.weight * value;
    weight += criterion.weight;
  }
  return weight ? total / weight : 0;
}

// ---------------------------------------------------------------- Bước 1: chọn hồ sơ

/**
 * Chọn hồ sơ theo thứ tự nộp (FIFO), trong giới hạn chỉ tiêu và số giường của từng nhóm.
 * Nhờ bước này, số hồ sơ đưa vào runAllocation luôn vừa số giường.
 * @param {Application[]} applications  Đã sắp theo submitted_at, code
 * @param {Bed[]} beds
 * @param {number} quota  Chỉ tiêu còn lại của đợt
 * @returns {{ selected: Application[], waiting: { application: Application, reason: string }[] }}
 */
export function selectApplications(applications, beds, quota) {
  const freeBeds = new Map([...groupBy(beds, bedKey)].map(([key, items]) => [key, items.length]));
  const selected = [];
  const waiting = [];
  for (const application of applications) {
    const key = applicationKey(application);
    const free = freeBeds.get(key) ?? 0;
    if (selected.length >= quota) {
      waiting.push({ application, reason: 'Đã hết chỉ tiêu của đợt' });
    } else if (!free) {
      // Không chiếm chỉ tiêu: người nộp sau ở nhóm còn giường vẫn được chọn.
      waiting.push({ application, reason: noBedReason(application) });
    } else {
      freeBeds.set(key, free - 1);
      selected.push(application);
    }
  }
  return { selected, waiting };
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
    stale = improved ? 0 : stale + 1;
  }
  return { members: best, gain: bestGain, accepted, attempted };
}

/** Xếp một nhóm (giới tính × loại phòng). Cần: 1 ≤ students.length ≤ beds.length. */
function solveSegment(key, students, beds, residentsByRoom, seed, settings) {
  const rooms = planRooms(beds, students.length);
  const people = [...students];
  const fixed = rooms.map(room => (residentsByRoom.get(room.code) ?? []).map(person => people.push(person) - 1));
  const matrix = people.map(a => people.map(b => similarity(a, b)));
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

  const solvedRooms = rooms.map((room, r) => {
    const group = [...fixed[r], ...members[r]];
    const stats = {
      room_code: room.code, room_type_code: beds[0].room_type_code, capacity: room.capacity,
      occupied_before: room.occupied, assigned_students: room.size,
      empty_beds: room.capacity - room.occupied - room.size, occupancy_rate: occupancies[r],
      room_similarity_score: roomScore(group, matrix)
    };
    for (const [name, { field }] of CRITERIA_LIST) {
      let total = 0, pairs = 0;
      for (let i = 0; i < group.length; i += 1) {
        for (let j = i + 1; j < group.length; j += 1) {
          const value = criterionSimilarity(people[group[i]], people[group[j]], field);
          if (value !== null) { total += value; pairs += 1; }
        }
      }
      stats[`${name}_similarity`] = pairs ? total / pairs : null;
    }
    return stats;
  });
  const assignments = rooms.flatMap((room, r) =>
    // Phân giường: chỉ số tăng theo thứ tự nộp → người nộp trước nhận giường số nhỏ hơn.
    [...members[r]].sort((a, b) => a - b).map((index, position) => {
      const others = [...fixed[r], ...members[r]].filter(other => other !== index);
      return {
        application: students[index],
        bed: room.beds[position],
        compatibilityScore: others.length
          ? others.reduce((sum, other) => sum + matrix[index][other], 0) / others.length : null
      };
    }));
  return { assignments, rooms: solvedRooms, trace };
}

// ---------------------------------------------------------------- Bước 6: tổng hợp

const positiveInteger = (value, fallback) => (Number.isInteger(value) && value > 0 ? value : fallback);

/**
 * Xếp các hồ sơ đã chọn vào giường.
 * @param {Object} input
 * @param {Application[]} input.applications  = selected của selectApplications
 * @param {Bed[]} input.beds
 * @param {Resident[]} [input.residents]      Người đang ở trong các phòng còn giường
 * @param {string} [input.seed]               Cùng dữ liệu + cùng seed → cùng kết quả
 * @param {Object} [input.config]             { starts, iterations }, xem DEFAULTS
 * @returns {{
 *   assignments: { application: Application, bed: Bed, compatibilityScore: number|null }[],
 *   unassigned:  { application: Application, reason: string }[],
 *   score:  { compatScore: number, balanceScore: number, planScore: number },
 *   config: Object,
 *   trace:  Object
 * }}
 *   score: compatScore = SimScore, balanceScore = 1 − Var(tỉ lệ lấp đầy), planScore = F.
 *   trace: { seed, stages, segments, rooms, summary, validation, verified, violations } – được lưu vào
 *   allocation_plans.trace_json và hiển thị ở src/pages/Allocation.jsx.
 */
export function runAllocation({ applications, beds, residents = [], seed = 'KTX-DEMO', config = {} }) {
  const settings = {
    ...DEFAULTS,
    starts: positiveInteger(config.starts, DEFAULTS.starts),
    iterations: positiveInteger(config.iterations, DEFAULTS.iterations)
  };
  const bedGroups = groupBy(beds, bedKey);
  const residentsByRoom = groupBy(residents, person => person.room_code);
  const assignments = [], unassigned = [], segments = [], rooms = [];

  for (const [key, group] of groupBy(applications, applicationKey)) {
    const segmentBeds = bedGroups.get(key) ?? [];
    const students = group.slice(0, segmentBeds.length);
    for (const application of group.slice(segmentBeds.length)) {
      unassigned.push({ application, reason: noBedReason(application) });
    }
    if (!students.length) {
      segments.push({ key, students: group.length, beds: 0, result: 'Không có giường phù hợp' });
      continue;
    }
    const solved = solveSegment(key, students, segmentBeds, residentsByRoom, seed, settings);
    assignments.push(...solved.assignments);
    rooms.push(...solved.rooms);
    segments.push(solved.trace);
  }

  const violations = verifyHardConstraints(assignments);
  if (violations.length) throw new Error(`Phương án vi phạm ràng buộc: ${violations.join('; ')}`);

  const total = evaluate(rooms.map(room => room.room_similarity_score),
    rooms.map(room => room.occupancy_rate), settings.lambda1);
  const average = name => {
    const known = rooms.map(room => room[name]).filter(value => value !== null);
    return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
  };
  const availableRooms = [...groupBy(beds, bed => bed.room_code).values()];
  const summary = {
    total_students: applications.length,
    assigned_students: assignments.length,
    total_rooms: availableRooms.length,
    used_rooms: rooms.length,
    empty_rooms: availableRooms.filter(items => items[0].occupied_beds === 0).length
      - rooms.filter(room => room.occupied_before === 0).length,
    remaining_beds: beds.length - assignments.length,
    objective_score: total.objective,
    ...Object.fromEntries(CRITERIA_LIST.map(([name]) => [`${name}_similarity`, average(`${name}_similarity`)]))
  };
  return {
    assignments,
    unassigned,
    score: { compatScore: total.sim, balanceScore: 1 - total.variance, planScore: total.objective },
    config: { ...settings, weights: Object.fromEntries(CRITERIA_LIST.map(([name, c]) => [name, c.weight])) },
    trace: {
      seed,
      stages: [
        'Chọn hồ sơ theo thứ tự nộp, chỉ tiêu và số giường',
        'Tách nhóm theo giới tính và loại phòng',
        'Chọn phòng, chốt số người mỗi phòng',
        'Tạo phương án đầu bằng Balanced Greedy',
        'Tối ưu bằng Simulated Annealing (hoán đổi sinh viên)',
        'Kiểm tra ràng buộc cứng và phân giường'
      ],
      segments, rooms, summary,
      validation: { unassigned_students: unassigned.length, violations: violations.length, validation_status: 'HOP_LE' },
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
