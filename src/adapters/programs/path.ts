import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import type { Programs } from '../../ports/programs.ts';

export const pathPrograms = (path: string): Programs => ({
  async has(name) {
    return path.split(delimiter).filter(Boolean).some((folder) => {
      try {
        accessSync(join(folder, name), constants.X_OK);
        return statSync(join(folder, name)).isFile();
      } catch {
        // Not in this folder.
        return false;
      }
    });
  },
});
