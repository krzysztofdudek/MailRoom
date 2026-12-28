import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openWorld } from '../../sim/world.ts';

const started = async () => {
  const world = openWorld();
  await world.ready();
  return world;
};
const BOX = '/home/you/Box';
/** What lies in the box, without the folders for agents that Desk makes. */
const given = (world: ReturnType<typeof openWorld>) => world.onDesk(BOX).filter((path) => !path.endsWith('/For agents') && path !== 'Cellar');

test('a given file lies in the box of its host, and a taken name gets a number', async () => {
  const world = await started();
  await world.do('file Attic report.pdf');
  assert.equal(await world.do('Attic$ mailroom give report.pdf'), `Given. It is on the person's laptop at ${BOX}/Attic/report.pdf`);
  assert.match(await world.do('Attic$ mailroom give report.pdf'), /Attic\/report-2\.pdf$/);
  assert.deepEqual(given(world), ['Attic', 'Attic/report.pdf', 'Attic/report-2.pdf']);
});

test('what a link points at is copied, and no link arrives', async () => {
  const world = await started();
  await world.do('file Attic folder/a.txt');
  await world.do('link Attic folder/link folder/a.txt');
  await world.do('Attic$ mailroom give folder');
  assert.equal(world.read(`${BOX}/Attic/folder/link`), 'Attic:folder/a.txt');
});

test('two hosts give the same name at once, and each lands in its own folder', async () => {
  const world = await started();
  await world.do('file Attic a');
  await world.do('file Cellar a');
  await world.do('hold box.place');
  await world.do('Attic$ mailroom give a');
  await world.reached('box.place');
  await world.do('Cellar$ mailroom give a');
  await world.do('release box.place');
  assert.deepEqual(given(world).filter((p) => p.includes('/')), ['Cellar/a', 'Attic/a']);
});

test('a file that is gone when Desk is back ends the request with that answer', async () => {
  const world = await started();
  await world.do('desk sleeps');
  await world.do('clock 2m');
  await world.do('file Attic a');
  assert.match(await world.do('Attic$ mailroom give a'), /waits without limit/);
  await world.do('remove Attic a');
  await world.do('desk wakes');
  await world.do('clock 30s');
  assert.equal(world.requests(), 0);
  assert.deepEqual(given(world), ['Attic']);
});

test('Mail Room own folder is not given, and neither is a path that is not there', async () => {
  const world = await started();
  await world.do('file Attic .oma/mail-room/data/x');
  assert.match(await world.do('Attic$ mailroom give .oma mine'), /holds Mail Room's own folder/);
  assert.match(await world.do('Attic$ mailroom give nothing'), /does not exist/);
});
