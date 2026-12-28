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

for (const [operation, restart] of [
  ['mailbox.post', 'restart Attic'],
  ['hosts.deliver', 'restart Attic'],
  ['hosts.deliver', 'restart service'],
  ['files.land', 'restart Attic'],
  ['mailbox.answer', 'restart Attic'],
] as const)
  test(`a ${restart} at ${operation} of a take leaves nothing behind, and the same take works again`, async () => {
    const world = openWorld();
    await world.ready();
    await world.play(['marta puts Attic a', `hold ${operation}`, 'Attic$ mailroom take a']);
    await world.reached(operation);
    await world.play([restart, 'clock 1m']);
    if (restart === 'restart service') await world.do('clock 1m');
    assert.match(await world.do('Attic$ mailroom take a'), /^Taken/);
    assert.equal(world.requests(), 0);
    assert.doesNotMatch(await world.do('ls Attic'), /data\/take\//);
  });

for (const [operation, move] of [
  ['mailbox.show', 'restart Attic'],
  ['pages.answers', 'restart Attic'],
  ['network.share', 'restart Attic'],
  ['hosts.forward', 'restart service'],
  ['mailbox.post', 'restart Attic'],
] as const)
  test(`a ${move} at ${operation} of a show leaves a port that can be shown and taken back`, async () => {
    const world = openWorld();
    await world.ready();
    await world.play(['program Attic 8080', operation === 'network.share' ? 'tailscale Attic on' : 'look', `hold ${operation}`, 'Attic$ mailroom show 8080']);
    await world.reached(operation);
    await world.play([move, 'program Attic 8080', 'clock 1m']);
    assert.match(await world.do('Attic$ mailroom show 8080'), /:8080\/\nIt answers/);
    await world.do('Attic$ mailroom show --off 8080');
    assert.match(await world.do('look'), /forwarded: nothing/);
    assert.equal(await world.do('tailscale Attic shows'), 'nothing');
  });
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
    if (!signIn) for (const path of box.filter((p) => p.includes('/') && !p.includes('For agents'))) assert.equal(world.read(`${BOX}/${path}`), 'Attic:a');
  });
