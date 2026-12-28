import type { Browser } from '../../src/ports/browser.ts';
import type { Program } from './clock.ts';

export type Screen = { tabs: string[]; broken?: boolean };

export const simulatedBrowser = (screen: Screen, program: Program): Browser => ({
  async open(href) {
    await program.step('browser.open');
    if (screen.broken) return false;
    screen.tabs.push(href);
    return true;
  },
});
