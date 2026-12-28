import { request as http } from 'node:http';
import { request as https } from 'node:https';
import type { Clock } from '../../ports/clock.ts';
import type { Pages } from '../../ports/pages.ts';

export function httpPages(clock: Clock): Pages {
  return {
    answers: (url, ms) =>
      new Promise((done) => {
        // Only whether something answers is asked: a container may hold a certificate of its own.
        const asked = (url.startsWith('https:') ? https : http)(url, { agent: false, rejectUnauthorized: false }, () => end(true));
        const still = clock.after(ms, () => end(false));
        const end = (yes: boolean) => {
          still();
          done(yes);
          asked.destroy();
        };
        asked.on('error', () => end(false)).end();
      }),
  };
}
