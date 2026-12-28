import { randomBytes } from 'node:crypto';
import type { Clock } from '../../ports/clock.ts';

const LOOK_EVERY = 100;

export function systemClock(): Clock {
  const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
  return {
    now: () => Date.now(),
    pause,
    after(ms, run) {
      const timer = setTimeout(run, ms);
      return () => clearTimeout(timer);
    },
    async wait(condition, until) {
      for (;;) {
        if (await condition()) return true;
        if (Date.now() >= until) return false;
        await pause(Math.min(LOOK_EVERY, until - Date.now()));
      }
    },
    newId: () => `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`,
  };
}
