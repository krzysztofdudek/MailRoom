import { chmodSync, cpSync, linkSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { extname, join } from 'node:path';

const there = (path: string) => lstatSync(path, { throwIfNoEntry: false });

// Takes away whatever is neither a file nor a folder, without ever following it.
export function strip(path: string): number {
  const kind = there(path);
  if (!kind) return 0;
  if (kind.isFile()) return 0;
  if (!kind.isDirectory()) {
    rmSync(path, { force: true });
    return 1;
  }
  chmodSync(path, kind.mode | 0o700);
  return readdirSync(path).reduce((n, name) => n + strip(join(path, name)), 0);
}

function move(item: string, target: string) {
  const folder = lstatSync(item).isDirectory();
  try {
    // Unlike a rename, a link never replaces what is there.
    if (!folder) return linkSync(item, target);
    return renameSync(item, target);
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException;
    if (code === 'EEXIST' || code === 'ENOTEMPTY') throw e;
    if (there(target)) throw e;
    if (code === 'EXDEV') return cpSync(item, target, { recursive: true, force: false, errorOnExist: true });
    renameSync(item, target);
  }
}

export function place(item: string, folder: string, name: string): string {
  mkdirSync(folder, { recursive: true });
  const ending = lstatSync(item).isFile() ? extname(name) : '';
  const stem = name.slice(0, name.length - ending.length);
  for (let n = 1; ; n++) {
    const target = join(folder, n === 1 ? name : `${stem}-${n}${ending}`);
    if (there(target)) continue;
    try {
      move(item, target);
      return target;
    } catch (e) {
      if (!there(target)) throw e;
    }
  }
}
