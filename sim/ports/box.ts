import type { Lying } from '../../src/domain/listing.ts';
import { numbered, plainName } from '../../src/domain/names.ts';
import type { Box } from '../../src/ports/box.ts';
import type { Program } from './clock.ts';
import { remove, under, write } from './files.ts';
import type { Disk } from './files.ts';

const STAGING = '.mailroom-incoming-';

export function simulatedBox(disk: Disk, program: Program): Box {
  let stages = 0;
  return {
    async stage(box) {
      await program.step('box.stage');
      const staging = `${box}/${STAGING}${program.id}-${++stages}`;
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
    async forAgents(box, host) {
      const path = `${box}/${host}/For agents`;
      if (!disk.has(path)) write(disk, path, null);
      return path;
    },
    async lies(box, host) {
      await program.step('box.lies');
      const folder = `${box}/${host}/For agents`;
      if (disk.get(`${box}/${host}`) !== null || disk.get(folder) !== null) return [];
      const names = under(disk, folder).filter((path) => path !== folder).map((path) => path.slice(folder.length + 1)).filter((rest) => !rest.includes('/'));
      return names.flatMap((name) => {
        const path = `${folder}/${name}`;
        const entry = disk.get(path);
        if (!plainName(name) || (entry !== null && typeof entry !== 'string')) return [];
        const inside = under(disk, path).map((one) => disk.get(one));
        const one: Lying = {
          name,
          path,
          folder: entry === null,
          size: entry?.length ?? 0,
          files: inside.filter((e) => typeof e === 'string').length,
          left: inside.filter((e) => e && typeof e === 'object').length,
        };
        return [one];
      });
    },
    async discard(staging) {
      remove(disk, staging);
    },
    async clean(box) {
      for (const path of [...disk.keys()]) if (path.startsWith(`${box}/${STAGING}`)) disk.delete(path);
    },
  };
}
