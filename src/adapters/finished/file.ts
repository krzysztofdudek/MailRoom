import { renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { isDone } from '../../domain/talk.ts';
import type { Finished } from '../../ports/finished.ts';
import { folder, readJson, writeJson } from '../files/store.ts';

export const fileFinished = (path: string): Finished => ({
  async read() {
    let kept: unknown;
    try {
      kept = readJson(path) ?? {};
    } catch (e) {
      // Only what is no JSON is damaged. A file that may not be read is a fault.
      if (!(e instanceof SyntaxError)) throw e;
    }
    if (isDone(kept)) return { done: kept };
    const aside = `${path}.damaged`;
    renameSync(path, aside);
    return { done: {}, aside };
  },
  async write(done) {
    folder(dirname(path));
    writeJson(path, done);
  },
});
