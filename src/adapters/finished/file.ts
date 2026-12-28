import { dirname } from 'node:path';
import type { Finished } from '../../ports/finished.ts';
import { folder, readJson, writeJson } from '../files/store.ts';

export const fileFinished = (path: string): Finished => ({
  read: async () => readJson(path) ?? {},
  async write(done) {
    folder(dirname(path));
    writeJson(path, done);
  },
});
