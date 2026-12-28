import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openWorld } from '../../sim/world.ts';

const started = async () => {
  const world = openWorld();
  await world.ready();
  return world;
};

test('a sign-in opens on Desk, returns through a forward, and the forward ends with it', async () => {
  const world = await started();
  assert.match(await world.do('tool Attic 5000'), /^Opened in the browser.*Port 5000[\s\S]*Address: https:\/\/id\.example/);
  assert.match(await world.do('look'), /forwarded: 5000 from attic[\s\S]*port 5000: waits/);
  assert.match(await world.do('marta signs-in'), /^Signed in/);
  assert.match(await world.do('look'), /forwarded: nothing[\s\S]*signed in/);
});

test('a sign-in whose port nobody listens on is refused after 5 seconds', async () => {
  const world = await started();
  assert.equal(await world.do('Attic$ mailroom open http://localhost:5000/'), 'still running');
  assert.match(await world.do('clock 5s'), /nothing on this computer listens on port 5000/);
});

test('a port that a program on Desk has is refused, and nothing is forwarded or opened', async () => {
  const world = await started();
  await world.do('desk takes 5000');
  assert.match(await world.do('tool Attic 5000'), /^Not opened on the person's laptop: port 5000 is already in use/);
  assert.match(await world.do('look'), /browser: no page\nforwarded: nothing/);
});

test('a forward ends after 10 minutes', async () => {
  const world = await started();
  await world.do('tool Attic 5000');
  await world.do('clock 9m');
  assert.match(await world.do('look'), /forwarded: 5000/);
  await world.do('clock 1m');
  assert.match(await world.do('look'), /forwarded: nothing/);
});

test('when the browser cannot start, nothing stays forwarded', async () => {
  const world = await started();
  await world.do('desk browser breaks');
  assert.match(await world.do('tool Attic 5000'), /could not start a browser/);
  assert.match(await world.do('look'), /forwarded: nothing/);
});

test('a request waits while Desk sleeps and goes when it is back', async () => {
  const world = await started();
  await world.do('desk sleeps');
  await world.do('clock 2m');
  assert.match(await world.do('Attic$ mailroom open https://example.org/?code=secret'), /not connected[\s\S]*waits/);
  const status = await world.do('Attic$ mailroom status');
  assert.match(status, /open a page at example\.org/);
  assert.doesNotMatch(status, /secret/);
  await world.do('desk wakes');
  await world.do('clock 30s');
  assert.deepEqual(world.screen.tabs, ['https://example.org/?code=secret']);
});

test('a page whose tool has given up is not opened', async () => {
  const world = await started();
  await world.do('desk sleeps');
  await world.do('clock 2m');
  await world.do('tool Attic 5000');
  await world.do('stop Attic 5000');
  await world.do('desk wakes');
  await world.do('clock 30s');
  assert.deepEqual(world.screen.tabs, []);
});

test('two tools on two hosts want one port: the first has it, the second is told', async () => {
  const world = await started();
  await world.do('hold browser.open');
  assert.equal(await world.do('tool Attic 5000'), 'still running');
  await world.reached('browser.open');
  assert.equal(await world.do('tool Cellar 5000'), 'still running');
  const out = await world.do('release browser.open');
  assert.match(out, /Attic\$[^\n]*\nOpened/);
  assert.match(out, /Cellar\$[^\n]*\nNot opened[^\n]*port 5000 is already in use/);
  assert.match(await world.do('marta signs-in'), /tool on Attic/);
});

test('a finished request that is asked again is only answered again, also after a restart', async () => {
  const world = await started();
  await world.do('hold mailbox.answer');
  await world.do('Attic$ mailroom open https://example.org/once');
  await world.reached('mailbox.answer');
  await world.do('restart service');
  await world.do('clock 30s');
  await world.do('release mailbox.answer');
  assert.deepEqual(world.screen.tabs, ['https://example.org/once']);
});

test('a broken connection takes its forwards, and Mail Room connects again', async () => {
  const world = await started();
  await world.do('tool Attic 5000');
  await world.do('cut Attic');
  assert.match(await world.do('look'), /forwarded: nothing/);
  assert.match(await world.do('Desk$ mailroom status'), /Attic: not connected\n[\s\S]*Cannot reach Attic \(Connection refused\)/);
  await world.do('allow Attic');
  await world.do('clock 30s');
  assert.match(await world.do('Desk$ mailroom status'), /Attic: connected/);
});

test('a host sees nothing of the other', async () => {
  const world = await started();
  await world.do('desk sleeps');
  await world.do('clock 2m');
  await world.do('Cellar$ mailroom open https://cellar.example/x');
  assert.doesNotMatch(await world.do('Attic$ mailroom status'), /cellar/i);
});

test('how old a request is, the clock of its host alone decides', async () => {
  const world = await started();
  assert.match(await world.do('tool Cellar 5000'), /^Opened/);
});

const BROKEN = ['cut Attic', 'allow Attic', 'clock 20s'];

for (const [operation, moment] of [
  ['browser.open', 'while the page opens'],
  ['hosts.forward', 'while the port is being forwarded'],
])
  test(`a connection that breaks ${moment} leaves a sign-in that works, on one page`, async () => {
    const world = await started();
    await world.do(`hold ${operation}`);
    await world.do('tool Attic 5000');
    await world.reached(operation);
    await world.play(BROKEN);
    await world.do(`release ${operation}`);
    assert.match(await world.do('Attic$ mailroom status'), /Opened in the browser[^\n]*Port 5000/);
    assert.equal(world.screen.tabs.length, 1);
    assert.match(await world.do('marta signs-in'), /^Signed in/);
  });

test('a service restarted before the host has the answer forwards again, without a second page', async () => {
  const world = await started();
  await world.do('hold mailbox.answer');
  await world.do('tool Attic 5000');
  await world.reached('mailbox.answer');
  await world.play(['restart service', 'clock 30s', 'release mailbox.answer']);
  assert.equal(world.screen.tabs.length, 1);
  assert.match(await world.do('look'), /forwarded: 5000 from attic/);
  assert.match(await world.do('marta signs-in'), /^Signed in/);
});

test('a port that Desk lost to a program while the connection was broken is said, not reported as forwarded', async () => {
  const world = await started();
  await world.do('hold browser.open');
  await world.do('tool Attic 5000');
  await world.reached('browser.open');
  await world.play(['cut Attic', 'desk takes 5000', 'allow Attic', 'clock 20s']);
  await world.do('release browser.open');
  assert.match(await world.do('Attic$ mailroom status'), /was opened[^\n]*port 5000 is already in use/);
});

test('listening for a laptop that is silent, the host rests also when a watched port has stopped', async () => {
  const world = await started();
  await world.do('tool Attic 5000');
  await world.do('desk sleeps');
  await world.do('clock 50s');
  await world.do('stop Attic 5000');
  await world.do('clock 10s');
  await world.do('desk wakes');
  await world.do('clock 30s');
  assert.match(await world.do('look'), /forwarded: nothing/);
});

test('mailroom-open ends with 0 only when the page is open, so that its caller does not say that a browser is open', async () => {
  const world = await started();
  const ended = async (command: string) => [await world.do(`Attic$ ${command}`), world.runs.at(-1)!.code] as const;
  assert.equal((await ended('mailroom-open https://example.org/a'))[1], 0);
  assert.equal((await ended('mailroom-open ftp://example.org/'))[1], 1);
  await world.do('desk sleeps');
  await world.do('clock 2m');
  assert.equal((await ended('mailroom open https://example.org/b'))[1], 0);
  const [said, code] = await ended('mailroom-open https://example.org/c');
  assert.match(said, /not connected[\s\S]*waits/);
  assert.equal(code, 4);
});

test('mailroom-open ends with 4 while Desk is there and has not opened the page yet', async () => {
  const world = await started();
  await world.do('hold browser.open');
  await world.do('Attic$ mailroom-open https://example.org/');
  assert.match(await world.do('clock 21s'), /still runs/);
  assert.equal(world.runs.at(-1)!.code, 4);
});
