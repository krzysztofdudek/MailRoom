import { chmodSync, cpSync, linkSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { Lying } from '../../domain/listing.ts';
import { numbered, plainName } from '../../domain/names.ts';
import type { Box } from '../../ports/box.ts';
import { there } from '../files/store.ts';

const STAGING = '.mailroom-incoming-';

// Takes away whatever is neither a file nor a folder, without ever following it.
function strip(path: string): number {
  const kind = there(path);
  if (!kind || kind.isFile()) return 0;
  if (!kind.isDirectory()) {
    // Not rmSync: on a Mac it throws ERR_FS_EISDIR for a link to a folder.
    unlinkSync(path);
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

const forAgentsIn = (box: string, host: string) => join(box, host, 'For agents');

// Counts without following any link.
function count(path: string, into: Lying) {
  const kind = there(path);
  if (!kind) return;
  if (kind.isFile()) into.files++;
  else if (kind.isDirectory()) for (const name of readdirSync(path)) count(join(path, name), into);
  else into.left++;
}

export function folderBox(): Box {
  const discard = (path: string) => {
    strip(path);
    rmSync(path, { recursive: true, force: true });
  };
  return {
    async stage(box) {
      mkdirSync(box, { recursive: true });
      return mkdtempSync(join(box, STAGING));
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
    async forAgents(box, host) {
      const path = forAgentsIn(box, host);
      mkdirSync(path, { recursive: true });
      return path;
    },
    async lies(box, host) {
      const folder = forAgentsIn(box, host);
      // A link in place of either folder could lead out of the box.
      if (!there(join(box, host))?.isDirectory() || !there(folder)?.isDirectory()) return [];
      return readdirSync(folder).flatMap((name) => {
        const path = join(folder, name);
        const kind = there(path);
        if (!plainName(name) || !(kind?.isFile() || kind?.isDirectory())) return [];
        const one: Lying = { name, path, folder: kind.isDirectory(), size: kind.size, files: 0, left: 0 };
        if (one.folder) count(path, one);
        return [one];
      });
    },
    async clean(box) {
      if (!there(box)) return;
      for (const name of readdirSync(box)) if (name.startsWith(STAGING)) discard(join(box, name));
    },
  };
}
