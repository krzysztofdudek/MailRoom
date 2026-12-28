import { chmodSync, cpSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { numbered } from '../../domain/names.ts';
import type { Box } from '../../ports/box.ts';
import { there } from '../files/store.ts';

const STAGING = '.mailroom-incoming-';

// Takes away whatever is neither a file nor a folder, without ever following it.
function strip(path: string): number {
  const kind = there(path);
  if (!kind || kind.isFile()) return 0;
  if (!kind.isDirectory()) {
    rmSync(path, { force: true });
    return 1;
  }
  chmodSync(path, kind.mode | 0o700);
  return readdirSync(path).reduce((n, name) => n + strip(join(path, name)), 0);
}

function move(item: string, target: string) {
  const isFolder = lstatSync(item).isDirectory();
  try {
    // Unlike a rename, a link never replaces what is there.
    if (!isFolder) return linkSync(item, target);
    return renameSync(item, target);
  } catch (e) {
    const { code } = e as NodeJS.ErrnoException;
    if (code === 'EEXIST' || code === 'ENOTEMPTY') throw e;
    if (there(target)) throw e;
    if (code === 'EXDEV') return cpSync(item, target, { recursive: true, force: false, errorOnExist: true });
    renameSync(item, target);
  }
}

export function folderBox(): Box {
  const open = new Set<string>();
  const discard = (path: string) => {
    strip(path);
    rmSync(path, { recursive: true, force: true });
    open.delete(path);
  };
  return {
    async stage(box) {
      mkdirSync(box, { recursive: true });
      const staging = mkdtempSync(join(dirname(realpathSync(box)), STAGING));
      open.add(staging);
      return staging;
    },
    async place(box, staging, host, name) {
      const item = join(staging, 'item');
      const left = strip(item);
      const folder = join(box, host);
      mkdirSync(folder, { recursive: true });
      const isFile = lstatSync(item).isFile();
      for (let n = 1; ; n++) {
        const path = join(folder, numbered(name, n, isFile));
        if (there(path)) continue;
        try {
          move(item, path);
          return { path, left };
        } catch (e) {
          if (!there(path)) throw e;
        }
      }
    },
    discard: async (staging) => discard(staging),
    async clean(box) {
      if (!there(box)) return;
      const beside = dirname(realpathSync(box));
      for (const name of readdirSync(beside)) if (name.startsWith(STAGING) && !open.has(join(beside, name))) discard(join(beside, name));
    },
  };
}
