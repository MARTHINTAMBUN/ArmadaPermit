import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const server = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
  stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
});
const children = [
  server,
  spawn(
    process.execPath,
    [
      fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url)),
      '--host',
      '127.0.0.1',
      '--strictPort',
    ],
    { stdio: 'inherit' },
  ),
];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  // On Windows, SIGTERM force-kills children before the server can release its data lock.
  for (const child of children) {
    if (child === server && child.connected) child.send('shutdown');
    else child.kill('SIGTERM');
  }
  process.exitCode = code;
}
for (const child of children) {
  child.on('error', (error) => {
    console.error(error.message);
    stop(1);
  });
  child.on('exit', (code) => stop(code ?? 1));
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
