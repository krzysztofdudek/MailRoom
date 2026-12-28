import { namedAs } from '../../src/domain/names.ts';
import type { Files } from '../../src/ports/files.ts';
import type { Program } from './clock.ts';

/** A folder is null, a file its content, a symbolic link where it points. */
export type Entry = string | null | { link: string };
export type Disk = Map<string, Entry>;

export const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/';
export const baseOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

export function write(disk: Disk, path: string, entry: Entry) {
  for (let folder = parentOf(path); folder !== '/' && !disk.has(folder); folder = parentOf(folder)) disk.set(folder, null);
  disk.set(path, entry);
}

/** Where a path leads, all links followed. */
export function follow(disk: Disk, path: string): string | undefined {
  let at = '';
  for (const part of path.split('/').filter(Boolean)) {
    at += `/${part}`;
    for (let n = 0; typeof disk.get(at) === 'object' && disk.get(at) !== null; n++) {
      if (n > 20) return;
      at = (disk.get(at) as { link: string }).link;
    }
    if (!disk.has(at)) return;
  }
  return at || '/';
}

export const under = (disk: Disk, path: string) => [...disk.keys()].filter((one) => one === path || one.startsWith(`${path}/`));

export function remove(disk: Disk, path: string) {
  for (const one of under(disk, path)) disk.delete(one);
}

/** `offers` lives on the disk of the host, and Desk's connection reads it. */
export function simulatedFiles(
  disk: Disk,
  offers: Map<string, string>,
  program: Program,
  root: string,
  landings: Map<string, Program> = new Map(),
): Files {
  const gives = `${root}/data/give`;
  const takes = `${root}/data/take`;
  const full = (name: string) => `/home/dev/${name}`;
  return {
    async find(path) {
      const full = path.startsWith('/') ? path : `/home/dev/${path}`;
      const source = follow(disk, full);
      if (!source) return 'missing';
      const entry = disk.get(source);
      return { source, name: baseOf(full), isFile: typeof entry === 'string', own: root, gives };
    },
    async offer(id, source) {
      await program.step('files.offer');
      offers.set(id, source);
    },
    offered: async (id) => offers.has(id) && !!follow(disk, offers.get(id)!),
    async withdraw(id) {
      offers.delete(id);
    },
    holds: async (name) => disk.has(full(name)),
    async landing(id) {
      write(disk, `${takes}/${id}`, null);
      landings.set(id, program);
    },
    waited: async (id) => !!landings.get(id)?.alive,
    async land(id, name) {
      await program.step('files.land');
      const got = `${takes}/${id}/got`;
      const item = namedAs([...disk.keys()].filter((path) => parentOf(path) === got), `${got}/${name}`, (path) => path);
      if (!item) return 'missing';
      if (disk.has(full(name))) return 'there';
      for (const one of under(disk, item)) write(disk, `${full(name)}${one.slice(item.length)}`, disk.get(one)!);
      remove(disk, item);
      return { path: full(name) };
    },
    async drop(id) {
      remove(disk, `${takes}/${id}`);
      landings.delete(id);
    },
    abandoned: async () => [...landings].filter(([, by]) => !by.alive).map(([id]) => id),
  };
}
