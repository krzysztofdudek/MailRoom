import type { SettingsFile } from '../../ports/settings.ts';
import { readText } from '../files/store.ts';

export const jsonSettings = (path: string): SettingsFile => ({
  path,
  async read() {
    try {
      const text = readText(path);
      return text === undefined ? { none: true } : { raw: JSON.parse(text) };
    } catch (e) {
      // A damaged settings file is said aloud, never read as none.
      return { broken: (e as Error).message };
    }
  },
});
