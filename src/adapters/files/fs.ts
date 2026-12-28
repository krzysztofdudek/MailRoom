import { mkdirSync, realpathSync, rmSync, statSync, symlinkSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import type { Files } from '../../ports/files.ts';
import { folder, there } from './store.ts';

export function diskFiles(root: string): Files {
  const gives = join(root, 'data', 'give');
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
  };
}
