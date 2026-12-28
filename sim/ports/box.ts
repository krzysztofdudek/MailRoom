import { numbered } from '../../src/domain/names.ts';
import type { Box } from '../../src/ports/box.ts';
import type { Program } from './clock.ts';
import { parentOf, remove, under, write } from './files.ts';
import type { Disk } from './files.ts';

const STAGING = '.mailroom-incoming-';

export function simulatedBox(disk: Disk, program: Program): Box {
  let stages = 0;
  return {
    async stage(box) {
      await program.step('box.stage');
      const staging = `${parentOf(box)}/${STAGING}${program.id}-${++stages}`;
      write(disk, staging, null);
      return staging;
    },
    async place(box, staging, host, name) {
      await program.step('box.place');
      const item = `${staging}/item`;
      let left = 0;
      for (const path of under(disk, item)) {
        const entry = disk.get(path);
        if (entry && typeof entry === 'object') {
          disk.delete(path);
          left++;
        }
      }
      const folder = `${box}/${host}`;
      write(disk, folder, null);
      const isFile = typeof disk.get(item) === 'string';
      for (let n = 1; ; n++) {
        const path = `${folder}/${numbered(name, n, isFile)}`;
        if (disk.has(path)) continue;
        for (const one of under(disk, item)) {
          disk.set(`${path}${one.slice(item.length)}`, disk.get(one)!);
          disk.delete(one);
        }
        return { path, left };
      }
    },
    async discard(staging) {
      remove(disk, staging);
    },
    async clean(box) {
      for (const path of [...disk.keys()]) if (path.startsWith(`${parentOf(box)}/${STAGING}`)) disk.delete(path);
    },
  };
}
