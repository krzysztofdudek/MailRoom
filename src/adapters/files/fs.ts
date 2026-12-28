import {
  chmodSync, cpSync, linkSync, mkdirSync, mkdtempSync, readdirSync, realpathSync,
  renameSync, rmSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { isId, namedAs } from '../../domain/names.ts';
import type { Files } from '../../ports/files.ts';
import { alive, folder, readText, there } from './store.ts';

// A folder that came without the right to write in it could not be emptied.
function remove(path: string) {
  const open = (one: string) => {
    const kind = there(one);
    if (!kind?.isDirectory()) return;
    chmodSync(one, kind.mode | 0o700);
    for (const name of readdirSync(one)) open(join(one, name));
  };
  open(path);
  // Something may still be writing into it, such as a copy that nobody waits for any more.
  rmSync(path, { recursive: true, force: true, maxRetries: 5 });
}

/** How what arrived is brought over: handed in, because only two disks and a failing one show what happens then. */
type Move = { rename(from: string, to: string): void; copy(from: string, to: string): void };

/** Puts `item` under the name `target`, which must be free. It is brought beside it first, so no half of it has the name. */
function place(item: string, target: string, beside: string, { rename, copy }: Move) {
  try {
    try {
      rename(item, beside);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EXDEV') throw e;
      copy(item, beside);
    }
    if (there(beside)!.isDirectory()) {
      // Claims the name; a rename replaces only an empty folder, and this one is ours.
      mkdirSync(target);
      renameSync(beside, target);
    } else
      try {
        // Unlike a rename, a link never replaces what is there.
        linkSync(beside, target);
      } catch (e) {
        // Some shared folders have no links.
        if ((e as NodeJS.ErrnoException).code === 'EEXIST' || there(target)) throw e;
        renameSync(beside, target);
      }
  } finally {
    remove(beside);
  }
  // Copied from another disk, it is still where it arrived.
  remove(item);
}

export function diskFiles(root: string, move: Move = { rename: renameSync, copy: (from, to) => cpSync(from, to, { recursive: true }) }): Files {
  const gives = join(root, 'data', 'give');
  const takes = join(root, 'data', 'take');
  const waited = (id: string) => alive(Number(readText(join(takes, id, 'owner'))));
  return {
    async find(path) {
      try {
        const source = realpathSync(path);
        const kind = statSync(source);
        if (!kind.isFile() && !kind.isDirectory()) return 'neither';
        folder(gives);
        return { source, name: basename(resolve(path)), isFile: kind.isFile(), own: realpathSync(root), gives: realpathSync(gives) };
      } catch {
        // Whatever keeps it from being read, the agent is told to look at the path.
        return 'missing';
      }
    },
    async offer(id, source) {
      folder(gives);
      mkdirSync(join(gives, id), { mode: 0o700 });
      symlinkSync(source, join(gives, id, 'item'));
    },
    // Through the link: what was moved or deleted is no longer offered.
    offered: async (id) => !!there(join(gives, id, 'item')) && !!statSync(join(gives, id, 'item'), { throwIfNoEntry: false }),
    async withdraw(id) {
      rmSync(join(gives, id), { recursive: true, force: true });
    },
    holds: async (name) => !!there(resolve(name)),
    async landing(id) {
      folder(takes);
      // Appears under its id with its owner already in it, so that nobody takes it for abandoned.
      const fresh = mkdtempSync(join(takes, '.new-'));
      writeFileSync(join(fresh, 'owner'), String(process.pid));
      renameSync(fresh, join(takes, id));
    },
    waited: async (id) => waited(id),
    async land(id, name) {
      const got = join(takes, id, 'got');
      const arrived = there(got) && namedAs(readdirSync(got), name, (one) => one);
      if (!arrived) return 'missing';
      const item = join(got, arrived);
      const target = resolve(name);
      if (there(target)) return 'there';
      try {
        place(item, target, resolve(`.mailroom-taking-${id}`), move);
        return { path: target };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'EEXIST' || there(target)) return 'there';
        // A folder that may not be written, or a full disk, is for the agent to hear.
        return { problem: `it cannot be written into this folder (${(e as Error).message}).` };
      }
    },
    drop: async (id) => remove(join(takes, id)),
    abandoned: async () => (there(takes) ? readdirSync(takes).filter((id) => isId(id) && !waited(id)) : []),
  };
}
