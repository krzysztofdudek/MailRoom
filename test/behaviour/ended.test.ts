import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openWorld } from '../../sim/world.ts';

const asleep = async () => {
  const world = openWorld();
  await world.ready();
  await world.do('desk sleeps');
  await world.do('clock 2m');
  await world.do('file Attic report.pdf');
  return world;
};

test('status lists how a request ended after its command did, as often as it is asked', async () => {
  const world = await asleep();
  await world.do('Attic$ mailroom give report.pdf');
  await world.do('Attic$ mailroom open https://id.example/a?code=secret');
  await world.do('clock 11m');
  await world.do('desk wakes');
  await world.do('clock 30s');
  for (let times = 0; times < 2; times++) {
    const status = await world.do('Attic$ mailroom status');
    assert.match(status, /Ended in the last day:/);
    assert.match(status, /give "report\.pdf", \d+ s ago: Given\. It is on the person's laptop at \/home\/marta\/Box\/Attic\/report\.pdf/);
    assert.match(status, /open a page at id\.example, \d+ (s|min) ago: Not opened\. The laptop was away for longer than 10 minutes\. Start the sign-in again\./);
    assert.doesNotMatch(status, /secret/);
  }
});

test('what a command still heard is not listed, and the list lasts a day', async () => {
  const world = await asleep();
  await world.do('Attic$ mailroom give report.pdf');
  await world.do('desk wakes');
  await world.do('clock 30s');
  await world.do('Attic$ mailroom give report.pdf');
  assert.equal((await world.do('Attic$ mailroom status')).match(/give "report/g)?.length, 1);
  await world.do('desk sleeps');
  await world.do('clock 25h');
  assert.doesNotMatch(await world.do('Attic$ mailroom status'), /Ended/);
});

for (const [command, move] of [
  ['open', 'Attic$ mailroom open https://example.org/'],
  ['give', 'Attic$ mailroom give report.pdf'],
  ['status', 'Attic$ mailroom status'],
])
  test(`an address that has run out leaves the disk with the next ${command}`, async () => {
    const world = await asleep();
    await world.do('Attic$ mailroom open https://id.example/a?code=secret');
    await world.do('clock 11m');
    await world.do(move);
    assert.ok(!world.waiting().some((what) => what.includes('secret')), world.waiting().join());
  });
