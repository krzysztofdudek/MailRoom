import type { SettingsFile } from '../../src/ports/settings.ts';

/** The content of laptop.json, or nothing when there is no file. */
export const simulatedSettings = (file: { text?: string }): SettingsFile => ({
  path: '/home/you/.oma/mail-room/config/laptop.json',
  async read() {
    if (file.text === undefined) return { none: true };
    try {
      return { raw: JSON.parse(file.text) };
    } catch (e) {
      // A damaged settings file is said aloud, never read as none.
      return { broken: (e as Error).message };
    }
  },
});
