import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openWorld } from '../../sim/world.ts';
import type { World } from '../../sim/world.ts';
import { orbMachine, readSettings } from '../../src/domain/settings.ts';

const OFF = 'Attic: not running. Mail Room leaves it off, and connects by itself when it runs.';

const machine = async (...moves: string[]) => {
  const world = openWorld();
  await world.ready();
  await world.play([...moves, 'machine Attic', 'clock 5s']);
  return world;
};
const status = async (world: World) => {
  const text = await world.do('Desk$ mailroom status');
  return { text, code: world.runs.at(-1)!.code };
};
const connected = async (world: World) => assert.match((await status(world)).text, /\nAttic: connected/);
const off = async (world: World) => {
  const { text, code } = await status(world);
  assert.ok(text.includes(`\n${OFF}`), text);
  assert.doesNotMatch(text, /Cannot/);
  assert.equal(code, 0);
};
const connections = (world: World, name = 'Attic') => world.log.filter((line) => line === `${name}: connected`).length;

test('a machine that is stopped while connected stays stopped, with one line in the log', async () => {
  const world = await machine();
  await connected(world);
  await world.do('stop Attic');
  await world.do('clock 1m');
  await off(world);
  const lines = world.log.length;
  await world.do('clock 1h');
  await off(world);
  assert.equal(world.log.length, lines);
  assert.equal(world.log.filter((line) => line.startsWith('Attic: not running')).length, 1);
});

test('a machine that says once more after the cut that it runs is not started', async () => {
  const world = await machine();
  await world.play(['stopping Attic', 'clock 2s']);
  assert.match((await status(world)).text, /\nAttic: not connected/);
  await world.play(['stop Attic', 'clock 1h']);
  await off(world);
});

test('after a cut two looks in a row, 5 seconds apart, have to say that it runs', async () => {
  const world = await machine();
  const before = connections(world);
  await world.play(['stop Attic', 'start Attic', 'clock 5s']);
  assert.equal(connections(world), before);
  await world.do('clock 2s');
  assert.equal(connections(world), before + 1);
});

test('a machine that is started again gets all that waited, and what is shown', async () => {
  const world = await machine('file Attic report.pdf', 'program Attic 8080');
  await world.do('Attic$ mailroom show 8080');
  await world.play(['desk sleeps', 'clock 2m', 'Attic$ mailroom give report.pdf', 'stop Attic', 'desk wakes', 'clock 1h']);
  await off(world);
  assert.match(await world.do('look'), /box: empty\n[\s\S]*forwarded: nothing/);
  await world.play(['start Attic', 'program Attic 8080', 'clock 30s']);
  await connected(world);
  assert.match(await world.do('look'), /box: Attic\/report\.pdf\n[\s\S]*forwarded: 8080 from attic/);
  assert.equal(world.requests(), 0);
});

test('a machine that is stopped while Desk sleeps is left off when it wakes, and one that runs is connected again', async () => {
  const world = await machine();
  await world.play(['desk sleeps', 'stop Attic', 'clock 8h', 'desk wakes', 'clock 1h']);
  await off(world);
  await world.play(['desk sleeps', 'clock 1h', 'start Attic', 'desk wakes', 'clock 30s']);
  await connected(world);
  const before = connections(world);
  await world.play(['desk sleeps', 'clock 1h', 'desk wakes', 'clock 30s']);
  await connected(world);
  assert.equal(connections(world), before + 1);
});

test('a look from before a sleep opens nothing after it', async () => {
  const world = await machine();
  await world.play(['hold hosts.look', 'restart service']);
  await world.reached('hosts.look');
  await world.play(['desk sleeps', 'stop Attic', 'clock 1h', 'desk wakes', 'release hosts.look', 'clock 1h']);
  await off(world);
});

test('a service that starts while the machine is stopped leaves it off, and connects once it runs', async () => {
  const world = await machine('stop Attic');
  await off(world);
  await world.play(['restart service', 'clock 1h']);
  await off(world);
  await world.play(['start Attic', 'clock 16s']);
  await connected(world);
});

test('a look that hangs says after 10 seconds that the machine does not run', async () => {
  const world = await machine('looking Attic hangs');
  assert.match((await status(world)).text, /\nCannot reach Attic \(still connecting\)/);
  await world.do('clock 6s');
  await off(world);
  await world.do('clock 1h');
  await off(world);
  await world.play(['looking Attic works', 'clock 30s']);
  await connected(world);
});

test('a look that cannot be done connects to nothing and ends status with 1, until it can', async () => {
  const world = await machine('looking Attic misses');
  await world.do('clock 1h');
  const { text, code } = await status(world);
  assert.equal(code, 1);
  assert.equal(
    text,
    'This is the laptop side.\nAttic: not connected\nCellar: connected\n' +
      'Cannot tell whether Attic runs, so Mail Room does not connect to it (is-running: not found): mend its "look" in the settings.',
  );
  assert.equal(world.log.filter((line) => line.startsWith('Attic: cannot tell')).length, 1);
  await world.play(['looking Attic works', 'clock 16s']);
  await connected(world);
});

test('a host beside a stopped machine is not disturbed', async () => {
  const world = await machine('file Cellar a');
  const before = connections(world, 'Cellar');
  await world.play(['stop Attic', 'clock 1h']);
  assert.match(await world.do('Cellar$ mailroom give a'), /^Given/);
  await world.play(['looking Attic hangs', 'clock 1h']);
  assert.equal(connections(world, 'Cellar'), before);
});

test('a host without a look is tried again as before, and is only away', async () => {
  const world = openWorld();
  await world.ready();
  await world.play(['stop Attic', 'clock 1m']);
  const { text, code } = await status(world);
  assert.match(text, /\nCannot reach Attic \(Operation timed out\)/);
  assert.equal(code, 3);
  await world.play(['start Attic', 'clock 16s']);
  await connected(world);
  await world.play(['restart Attic', 'clock 1s']);
  await connected(world);
});

test('a service that is stopped ends a look and a pause between two, and opens nothing', async () => {
  const world = await machine('hold hosts.look');
  const before = connections(world);
  await world.reached('hosts.look');
  await world.play(['stop service', 'release hosts.look', 'clock 1h']);
  assert.equal(connections(world), before);
  await world.play(['restart service', 'clock 1s', 'stopping Attic', 'clock 2s', 'stop service', 'clock 1h']);
  await world.play(['stop Attic', 'restart service', 'clock 20s', 'stop service', 'clock 1h']);
});

test('the machine of OrbStack is known by the form of the destination, and only on a Mac', () => {
  for (const [ssh, name] of [['orb', null], ['attic@orb', 'attic'], ['marta@attic@orb', 'attic'], ['attic', undefined], ['orb@attic', undefined], ['attic@orbit', undefined], ['@orb', undefined]] as const)
    assert.equal(orbMachine(ssh), name, ssh);
  const look = (host: object, system: string) => {
    const read = readSettings({ hosts: [{ name: 'Attic', ssh: 'attic@orb', ...host }] }, '/home/you', system);
    return 'refused' in read ? read.refused : read.hosts[0].look;
  };
  assert.deepEqual(look({}, 'darwin'), { orb: 'attic' });
  assert.deepEqual(look({ ssh: 'orb' }, 'darwin'), { orb: null });
  assert.equal(look({}, 'linux'), undefined);
  assert.equal(look({ ssh: 'attic' }, 'darwin'), undefined);
  assert.deepEqual(look({ look: 'is-running attic' }, 'darwin'), { line: 'is-running attic' });
  for (const wrong of ['', ' ', 'a\nb', 5, null]) assert.equal(look({ look: wrong }, 'linux'), 'the "look" of host Attic has to be one line of text');
});
