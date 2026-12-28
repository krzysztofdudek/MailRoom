import type { Done } from '../../src/domain/talk.ts';
import type { Finished } from '../../src/ports/finished.ts';
import type { Program } from './clock.ts';

export const simulatedFinished = (saved: { done: Done; damaged: boolean }, program: Program): Finished => ({
  async read() {
    await program.step('finished.read');
    if (!saved.damaged) return { done: structuredClone(saved.done) };
    saved.damaged = false;
    saved.done = {};
    return { done: {}, aside: 'done.json.damaged' };
  },
  async write(done) {
    await program.step('finished.write');
    saved.done = structuredClone(done);
  },
});
