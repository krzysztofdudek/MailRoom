import { spawn } from 'node:child_process';
import type { Browser } from '../../ports/browser.ts';
import type { Clock } from '../../ports/clock.ts';

export function commandBrowser(command: string, clock: Clock): Browser {
  return {
    open: (href) =>
      new Promise((done) => {
        const child = spawn(command, [href], { stdio: 'ignore', detached: true });
        // Some openers stay as long as the browser they started.
        const still = clock.after(5000, () => done(true));
        const end = (yes: boolean) => {
          still();
          done(yes);
        };
        child.on('error', () => end(false));
        child.on('exit', (code) => end(code === 0));
        child.unref();
      }),
  };
}
