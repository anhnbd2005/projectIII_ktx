// Chạy các kịch bản kiểm thử thuật toán phân phòng và ghi docs/KICH-BAN-TEST.md
//   npm run test:scenarios            chạy tất cả
//   npm run test:scenarios -- B       chạy nhóm B (không ghi file)
//   npm run test:scenarios -- B2 G7   chạy vài kịch bản (không ghi file)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GROUPS, SCENARIOS } from '../tests/scenarios/definitions.mjs';

const filter = process.argv.slice(2).map(x => x.toUpperCase());
const chosen = SCENARIOS.filter(s => !filter.length || filter.includes(s.id) || filter.includes(s.id[0]));
if (!chosen.length) { console.log('Không có kịch bản nào khớp. Nhóm có sẵn:', Object.keys(GROUPS).join(', ')); process.exit(1); }

const results = [];
let group = '';
for (const s of chosen) {
  if (s.id[0] !== group) { group = s.id[0]; console.log(`\n${group}. ${GROUPS[group]}`); }
  let passed = true, actual;
  try { actual = await s.run(); } catch (error) { passed = false; actual = error.message.split('\n')[0]; }
  results.push({ ...s, passed, actual });
  console.log(`  ${passed ? '✔' : '✖'} ${s.id} ${s.title}\n      Mong đợi: ${s.expected}\n      Thực tế:  ${actual}`);
}
const failed = results.filter(r => !r.passed);
console.log(`\nĐạt ${results.length - failed.length}/${results.length}${failed.length ? `. Không đạt: ${failed.map(r => r.id).join(', ')}` : ''}`);

if (!filter.length) {
  const cell = text => String(text).replaceAll('|', '\\|');
  let out = `# Kịch bản kiểm thử thuật toán phân phòng\n\nĐạt **${results.length - failed.length}/${results.length}** kịch bản`
    + `${failed.length ? `. Không đạt: ${failed.map(r => `**${r.id}**`).join(', ')}` : ''}.\n\n`
    + 'File này do `npm run test:scenarios` ghi ra. Cột "Mong đợi" viết sẵn trong `tests/scenarios/definitions.mjs`; cột "Thực tế" lấy từ lần chạy gần nhất.\n\n'
    + 'Ký hiệu: P6, P8, P10 là phòng 6, 8, 10 giường. Phòng có mã `M-` ở tòa nam, `F-` ở tòa nữ.\n';
  for (const [key, name] of Object.entries(GROUPS)) {
    out += `\n## ${key}. ${name}\n\n| Mã | Kịch bản | Dữ liệu vào | Mong đợi | Thực tế | Kết quả |\n| --- | --- | --- | --- | --- | --- |\n`;
    for (const r of results.filter(x => x.id[0] === key)) {
      out += `| ${[r.id, r.title, r.input, r.expected, r.actual, r.passed ? 'Đạt' : '**Không đạt**'].map(cell).join(' | ')} |\n`;
    }
  }
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../docs/KICH-BAN-TEST.md');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, out);
  console.log('Đã ghi docs/KICH-BAN-TEST.md');
}
process.exitCode = failed.length ? 1 : 0;
