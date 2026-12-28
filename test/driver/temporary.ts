import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const made: string[] = [];
process.on('exit', () => made.forEach((path) => rmSync(path, { recursive: true, force: true })));

export function temporary() {
  const path = mkdtempSync(join(tmpdir(), 'mr-'));
  made.push(path);
  return path;
}
