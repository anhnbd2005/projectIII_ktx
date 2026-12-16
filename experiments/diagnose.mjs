/**
 * So sánh các cách dừng sớm của SA. KHÔNG sửa allocation-engine.js: mỗi cách chạy trên một bản sao tạm.
 *   node experiments/diagnose.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadAllocationInput } from '../server/src/allocation-data.js';
import { ROUND, buildDatabase, readDataset } from './lib.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ktx-cd-'));
const source = fs.readFileSync(path.join(ROOT, '../server/src/allocation-engine.js'), 'utf8');
const COUNT = 'stale = improved || cycle < cycles / 2 ? 0 : stale + 1;';
const replaced = (from, to) => {
  if (source.split(from).length !== 2) throw new Error(`Không tìm thấy đúng một chỗ: ${from}`);
  return source.replace(from, to);
};
const VARIANTS = [
  { name: 'Cách cũ: đếm K từ đầu', code: replaced(COUNT, 'stale = improved ? 0 : stale + 1;') },
  { name: 'Đang dùng: đếm K từ nửa sau', code: source },
  { name: 'Bỏ hẳn dừng sớm', code: replaced('patience: 30,', 'patience: 1e9,') }
];
const SEEDS = Array.from({ length: 20 }, (_, i) => `SEED-${i + 1}`);
const mean = list => list.reduce((a, b) => a + b, 0) / list.length;
const output = [];
for (const name of ['kb1-500', 'kb2-1000']) {
  const db = buildDatabase(path.join(temp, `${name}.sqlite`), readDataset(path.join(ROOT, 'data', name)));
  const input = loadAllocationInput(db, db.prepare('SELECT * FROM registration_rounds WHERE code=?').get(ROUND));
  db.close();
  for (const [i, variant] of VARIANTS.entries()) {
    const file = path.join(temp, `engine-${i}.mjs`);
    fs.writeFileSync(file, variant.code);
    const { runAllocation } = await import(pathToFileURL(file));
    const runs = SEEDS.map(seed => {
      const started = performance.now();
      const r = runAllocation({ applications: input.eligible, beds: input.beds, residents: input.residents, seed, config: { starts: 8, iterations: 2000 } });
      return { F: r.score.planScore, ms: performance.now() - started, segments: r.trace.segments };
    });
    const all = runs.flatMap(r => r.segments.flatMap(s => s.starts ?? []));
    output.push({ scenario: name, variant: variant.name, mean_F: mean(runs.map(r => r.F)), min_F: Math.min(...runs.map(r => r.F)), ms: mean(runs.map(r => r.ms)),
      // Lần chạy SA kết thúc mà không hơn Greedy
      runs_without_gain: all.filter(x => x.score <= x.initial_score + 1e-9).length, runs: all.length,
      NAM_P10_gain: mean(runs.map(r => { const s = r.segments.find(x => x.key === 'NAM::P10'); return s.best_score - s.greedy_score; })) });
  }
}
fs.rmSync(temp, { recursive: true, force: true });
fs.writeFileSync(path.join(ROOT, 'results', 'diagnose.json'), `${JSON.stringify(output, null, 2)}\n`);
console.table(output.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v]))));
