/**
 * Mở một kịch bản thử nghiệm trên giao diện web, bằng CSDL riêng (không đụng server/data/ktx.sqlite).
 *   node experiments/view.mjs 500
 *   node experiments/view.mjs 1000
 * Mỗi lần chạy, CSDL được dựng lại từ CSV nên có thể bấm thử thoải mái.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { MANAGER, buildDatabase, readDataset } from './lib.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const name = { 500: 'kb1-500', 1000: 'kb2-1000' }[process.argv[2]];
if (!name) {
  console.log('Cách dùng: node experiments/view.mjs 500   hoặc   node experiments/view.mjs 1000');
  process.exit(1);
}
fs.mkdirSync(path.join(ROOT, 'db'), { recursive: true });
const file = path.join(ROOT, 'db', `${name}.sqlite`);
buildDatabase(file, readDataset(path.join(ROOT, 'data', name))).close();
console.log(`
Kịch bản ${name}. Mở http://localhost:5173
  Cổng:      Cán bộ quản lý
  Email:     ${MANAGER.email}
  Mật khẩu:  ${MANAGER.password}
Vào "Phân phòng" → chọn đợt DOT-TN → mã lần chạy KTX-2026 → "Tạo phương án dự kiến".
Nhấn Ctrl+C để dừng.
`);
const child = spawn(process.execPath, [path.join(ROOT, '../scripts/dev.mjs')], {
  stdio: 'inherit', cwd: path.join(ROOT, '..'), env: { ...process.env, KTX_DATABASE: file, SEED_DEMO: 'false' }
});
process.on('SIGINT', () => child.kill('SIGINT'));
child.on('exit', code => process.exit(code ?? 0));
