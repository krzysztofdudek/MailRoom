import type { Pages } from '../../src/ports/pages.ts';
import type { Program } from './clock.ts';

/** `answering`: what a request to this address would reach, when anything. */
export const simulatedPages = (answering: (url: string) => string | undefined, program: Program): Pages => ({
  async answers(url) {
    await program.step('pages.answers');
    return answering(url) !== undefined;
  },
});
