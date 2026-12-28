import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openWorld } from '../../sim/world.ts';

/** Each write and each slow operation, and what restarts the program that does it. */
const STOPS = [
  ['files.offer', 'restart Attic'],
  ['mailbox.post', 'restart Attic'],
  ['mailbox.answer', 'restart Attic'],
  ['box.stage', 'restart service'],
  ['hosts.fetch', 'restart service'],
  ['box.place', 'restart service'],
  ['finished.write', 'restart service'],
  ['hosts.forward', 'restart service'],
  ['browser.open', 'restart service'],
] as const;
const OF_A_SIGN_IN = ['hosts.forward', 'browser.open'];
const BOX = '/home/you/Box';

for (const [operation, restart] of STOPS)
  test(`a stop at ${operation} loses nothing, and the same request works again`, async () => {
    const world = openWorld();
    await world.ready();
    const signIn = OF_A_SIGN_IN.includes(operation);
    await world.do('file Attic a');
    await world.do(`hold ${operation}`);
    await world.do(signIn ? 'tool Attic 5000' : 'Attic$ mailroom give a');
    await world.reached(operation);
    await world.do(restart);
    await world.do('clock 1m');
    const again = await world.do(signIn ? 'tool Attic 5001' : 'Attic$ mailroom give a');
    assert.match(again, signIn ? /Opened in the browser/ : /Given/);
    await world.do('clock 1m');
    assert.equal(world.requests(), 0);
    const box = world.onDesk(BOX);
    assert.ok(!box.some((path) => path.startsWith('.')), box.join());
    if (!signIn) for (const path of box.filter((p) => p.includes('/'))) assert.equal(world.read(`${BOX}/${path}`), 'Attic:a');
  });
