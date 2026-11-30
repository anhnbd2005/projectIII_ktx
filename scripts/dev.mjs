import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viteCli = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');

if (!existsSync(viteCli)) {
  console.error('Vite is not installed. Run npm install first.');
  process.exit(1);
}

const children = [];
let stopping = false;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) {
    if (child.pid && !child.killed) child.kill();
  }
}

function start(label, scriptArgs) {
  const child = spawn(process.execPath, scriptArgs, {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
    windowsHide: true
  });
  children.push(child);
  child.on('error', (error) => {
    console.error(`${label} failed to start: ${error.message}`);
    stop(1);
  });
  child.on('exit', (code, signal) => {
    if (!stopping) {
      console.error(`${label} exited (code: ${code}, signal: ${signal ?? 'none'}).`);
      stop(code === 0 ? 0 : (code ?? 1));
    }
  });
}

// Use node.exe directly for both processes. Spawning npm.cmd without a shell
// can fail with EINVAL on Windows (notably with newer Node.js versions).
start('API', [path.join(root, 'server', 'src', 'index.js')]);
start('Vite', [viteCli, '--host', '0.0.0.0']);

process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(0));
