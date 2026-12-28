import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openWorld } from '../../sim/world.ts';

const started = async () => {
  const world = openWorld();
  await world.ready();
  return world;
};

test('an address without http:// is answered with the one to give', async () => {
  const world = await started();
  assert.match(await world.do('Attic$ mailroom open localhost:5000'), /^Not opened\. This is not a web address\. Give a full one: http:\/\/localhost:5000\n/);
  assert.match(await world.do('Attic$ mailroom open example.org/a'), /Give a full one: https:\/\/example\.org\/a\n/);
});

test('--help after a command explains, and is never taken as a path or an address', async () => {
  const world = await started();
  for (const line of ['give --help', 'open -h', 'status --help']) assert.match(await world.do(`Attic$ mailroom ${line}`), /^Mail Room: a bridge/, line);
  assert.equal(world.requests(), 0);
});

test('a command that does not exist is named', async () => {
  const world = await started();
  assert.match(await world.do('Attic$ mailroom send a'), /^There is no "mailroom send a"\.\nMail Room: a bridge/);
});

test('an empty name is refused as it was typed', async () => {
  const world = await started();
  await world.do('file Attic a.txt');
  assert.match(await world.do('Attic$ mailroom give a.txt ""'), /^Not given: "" cannot be the name/);
});

test('while Desk is there but slow, give says that the request still runs', async () => {
  const world = await started();
  await world.do('file Attic a');
  await world.do('hold hosts.fetch');
  await world.do('Attic$ mailroom give a');
  assert.match(await world.do('clock 91s'), /is connected and has not finished yet.*The request still runs/);
});

test('a damaged record on Desk is put aside, said once in the log, and every request is answered', async () => {
  const world = openWorld();
  await world.ready();
  await world.do('desk damages record');
  await world.do('file Attic a');
  await world.do('hold finished.read');
  await world.do('Attic$ mailroom give a');
  await world.reached('finished.read');
  await world.do('Cellar$ mailroom open https://example.org/');
  const out = await world.do('release finished.read');
  assert.match(out, /\nGiven\./);
  assert.match(out, /\nOpened/);
  assert.equal(world.requests(), 0);
  assert.equal(world.log.filter((line) => line.includes('done.json.damaged')).length, 1);
});

test('status on Desk ends with 3 when the only thing wrong is a host that cannot be reached now', async () => {
  const world = openWorld();
  const code = async () => {
    await world.do('Desk$ mailroom status');
    return world.runs.at(-1)!.code;
  };
  await world.ready();
  assert.equal(await code(), 0);
  await world.do('cut Attic');
  assert.equal(await code(), 3);
  assert.match(world.runs.at(-1)!.text!, /\nCannot reach Attic[^\n]*keeps trying by itself\.$/);
  await world.do('uninstall Cellar');
  await world.do('clock 30s');
  assert.equal(await code(), 1);
  await world.do('install Cellar');
  await world.do('clock 30s');
  assert.equal(await code(), 3);
  await world.do('rsync Desk goes');
  assert.equal(await code(), 1);
  await world.do('rsync Desk comes');
  world.settings.text = '{';
  assert.equal(await code(), 1);
});
