import { spawn } from 'node:child_process';

const windows = process.platform === 'win32';
const children = ['backend', 'frontend'].map(workspace =>
  spawn(windows ? 'npm.cmd' : 'npm', ['run', 'dev', '-w', workspace], {
    stdio: 'inherit',
    detached: !windows,
    shell: windows
  })
);

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) {
    if (!child.pid) continue;
    try {
      if (windows) child.kill();
      else process.kill(-child.pid, 'SIGTERM');
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
}

process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(143));
for (const child of children) {
  child.on('error', () => stop(1));
  child.on('exit', (code, signal) => stop(code ?? (signal ? 1 : 0)));
}
