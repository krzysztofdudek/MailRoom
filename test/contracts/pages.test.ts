import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { simulatedPages } from '../../sim/ports/pages.ts';
import { systemClock } from '../../src/adapters/clock/system.ts';
import { httpPages } from '../../src/adapters/pages/http.ts';
import type { Pages } from '../../src/ports/pages.ts';
import { listener, server } from '../driver/disk.ts';

type Side = { pages: Pages; page(): Promise<{ url: string; close(): unknown }>; silent(): Promise<{ url: string; close(): unknown }> };

function contract(side: string, make: () => Side) {
  test(`${side} pages: any answer is one, and nobody or one that stays silent is none`, async () => {
    const { pages, page, silent } = make();
    const shown = await page();
    assert.equal(await pages.answers(shown.url, 5000), true);
    await shown.close();
    assert.equal(await pages.answers(shown.url, 5000), false);
    const quiet = await silent();
    assert.equal(await pages.answers(quiet.url, 5000), false);
    await quiet.close();
  });
}

contract('simulated', () => {
  const answering = new Set<string>();
  const calendar = makeCalendar(makePace(), 0);
  return {
    pages: simulatedPages((url) => (answering.has(url) ? url : undefined), calendar.start({ offset: 0, asleep: false })),
    page: async () => {
      answering.add('http://localhost:5000/');
      return { url: 'http://localhost:5000/', close: () => answering.delete('http://localhost:5000/') };
    },
    silent: async () => ({ url: 'http://localhost:5001/', close: () => {} }),
  };
});
contract('real', () => {
  const clock = systemClock();
  let arrived = () => {};
  return {
    // The time for a silent page is over when its request has arrived, so nothing is waited for.
    pages: httpPages({ ...clock, after: (_, run) => ((arrived = run), () => (arrived = () => {})) }),
    page: () => server((_, response) => response.writeHead(404).end()),
    silent: () => server(() => arrived()),
  };
});
