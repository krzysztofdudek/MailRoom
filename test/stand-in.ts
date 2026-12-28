import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const temporary = () => {
  const path = mkdtempSync(join(tmpdir(), 'mr-'));
  process.on('exit', () => rmSync(path, { recursive: true, force: true }));
  return path;
};

// An ssh that runs the command here. Forwards are accepted and do nothing.
export function standInSsh(folder: string) {
  const path = join(folder, 'ssh');
  writeFileSync(
    path,
    `#!${process.execPath}
const { spawn } = require('node:child_process');
const args = process.argv.slice(2);
let i = 0;
for (; i < args.length && args[i].startsWith('-') && args[i] !== '--'; i++) {
  if (args[i] === '-O') process.exit(0);
  if (['-o', '-L', '-l', '-S'].includes(args[i])) i++;
}
if (args[i] === '--') i++;
const child = spawn('sh', ['-c', args.slice(i + 1).join(' ')], { stdio: 'inherit' });
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => child.kill(signal));
child.on('exit', (code) => process.exit(code ?? 1));
`,
  );
  chmodSync(path, 0o755);
  return path;
}
