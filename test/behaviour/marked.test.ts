import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openWorld } from '../../sim/world.ts';
import { isLaptop } from '../../src/domain/laptop.ts';

const started = async () => {
  const world = openWorld();
  await world.ready();
  return world;
};

test('on the laptop open and give refuse, and every Mac is a laptop', async () => {
  const world = await started();
  assert.match(await world.do('Desk$ mailroom open https://example.org/'), /^Not opened: this is the person's laptop/);
  assert.match(await world.do('Desk$ mailroom give a'), /^Not given: this is the person's laptop/);
  assert.equal(isLaptop('darwin', { none: true }), true);
  assert.equal(isLaptop('linux', { none: true }), false);
});

test('a redirect_uri that leads elsewhere is not overruled by another address in the link', async () => {
  const world = await started();
  const out = await world.do('Attic$ mailroom open "https://id.example/a?redirect_uri=https://app.example/back&hint=http://localhost:5000/"');
  assert.match(out, /^Opened in the browser on the person's laptop\.\n/);
});

test('what is being fetched lies in a hidden folder inside the box', async () => {
  const world = await started();
  await world.do('file Attic a');
  await world.do('hold box.place');
  await world.do('Attic$ mailroom give a');
  await world.reached('box.place');
  assert.ok(world.onDesk('/home/you/Box').some((path) => /^\.mailroom-incoming-[^/]*$/.test(path)));
});

test('a name without an ending gets the one of the file', async () => {
  const world = await started();
  await world.do('file Attic report.pdf');
  await world.do('file Attic folder.d/a');
  for (const [asked, got] of [['Report for Marta', 'Report for Marta.pdf'], ['Report v1.2', 'Report v1.2.pdf'], ['notes.txt', 'notes.txt']])
    assert.ok((await world.do(`Attic$ mailroom give report.pdf "${asked}"`)).endsWith(`/Attic/${got}`), asked);
  assert.match(await world.do('Attic$ mailroom give folder.d plain'), /Attic\/plain$/);
});

test('Desk says to each host what it is called', async () => {
  const world = await started();
  assert.deepEqual(world.said.filter((line) => line.message.t === 'hello').map((line) => line.message.name), ['Attic', 'Cellar']);
});

test('status says when rsync is missing, on both sides', async () => {
  const world = await started();
  await world.do('rsync Attic goes');
  assert.match(await world.do('Attic$ mailroom status'), /\nrsync is missing here, and "mailroom give" needs it\. Install it\.$/);
});

test('status on Desk tells a host without Mail Room from one that SSH cannot reach', async () => {
  const world = await started();
  await world.do('uninstall Attic');
  await world.do('clock 30s');
  const status = await world.do('Desk$ mailroom status');
  assert.match(status, /Attic has no Mail Room at ~\/\.oma\/mail-room\/program\/bin\/mailroom\. Install it there\./);
  assert.doesNotMatch(status, /Cannot reach/);
});
