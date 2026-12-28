import type { Done } from '../../src/domain/talk.ts';
import type { Finished } from '../../src/ports/finished.ts';
import type { Program } from './clock.ts';

export const simulatedFinished = (saved: { done: Done }, program: Program): Finished => ({
  read: async () => structuredClone(saved.done),
  async write(done) {
    await program.step('finished.write');
    saved.done = structuredClone(done);
  },
});
