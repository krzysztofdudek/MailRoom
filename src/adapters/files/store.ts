import { chmodSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export const there = (path: string) => lstatSync(path, { throwIfNoEntry: false });

export function folder(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  chmodSync(path, 0o700);
}

let written = 0;

export function writeText(path: string, text: string) {
  const beside = `${path}.${process.pid}.${++written}.tmp`;
  writeFileSync(beside, text, { mode: 0o600 });
  renameSync(beside, path);
}

export const writeJson = (path: string, value: unknown) => writeText(path, JSON.stringify(value));

export function readText(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
}

export const readJson = (path: string): any => {
  const text = readText(path);
  return text === undefined ? undefined : JSON.parse(text);
};

export function alive(pid: unknown) {
  if (!Number.isInteger(pid) || (pid as number) <= 0) return false;
  try {
    process.kill(pid as number, 0);
    return true;
  } catch {
    // No such process, or not ours: in either case it is not the one that wrote the file.
    return false;
  }
}
