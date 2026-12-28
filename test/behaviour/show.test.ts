import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openWorld } from '../../sim/world.ts';

const started = async (...moves: string[]) => {
  const world = openWorld();
  await world.ready();
  await world.play(moves);
  return world;
};
const LINK = 'http://attic.localhost:8080/';

test('a port that runs on Attic is shown with one link that works on Desk, until it is taken back', async () => {
  const world = await started('program Attic 8080');
  assert.equal(
    await world.do('Attic$ mailroom show 8080'),
    `${LINK}\nIt answers. The link works on the person's laptop, until "mailroom show --off 8080".`,
  );
  assert.match(await world.do(`marta opens ${LINK}`), /^The page of Attic/);
  assert.match(await world.do('Attic$ mailroom status'), /Shown: 8080 {2}http:\/\/attic\.localhost:8080\//);
  assert.match(await world.do('Desk$ mailroom status'), /Attic: connected, forwarding port 8080/);
  assert.equal(await world.do('Attic$ mailroom show --off 8080'), 'Port 8080 is not shown any more.');
  assert.match(await world.do(`marta opens ${LINK}`), /^The browser cannot reach/);
  assert.match(await world.do('Attic$ mailroom show'), /^Nothing is shown/);
});

test('a page that does not answer is not shown', async () => {
  const world = await started();
  const out = await world.do('Attic$ mailroom show 8080');
  assert.equal(out, 'Not shown: nothing answers at http://localhost:8080/. Start the program first.');
  assert.equal(world.runs.at(-1)!.code, 1);
  assert.match(await world.do('look'), /forwarded: nothing/);
});

test('what answers elsewhere, such as in a container, is shown under the port', async () => {
  const world = await started('container Attic 172.17.0.2:8080');
  assert.match(await world.do('Attic$ mailroom show 8080 http://172.17.0.2:8080'), /^http:\/\/attic\.localhost:8080\/\nIt answers/);
  assert.match(await world.do(`marta opens ${LINK}`), /172\.17\.0\.2:8080/);
  assert.match(await world.do('Attic$ mailroom show'), /8080 {2}http:\/\/attic\.localhost:8080\/ {2}from http:\/\/172\.17\.0\.2:8080/);
});

for (const [to, why] of [
  ['http://172.17.0.2:8080/admin', /with nothing after it/],
  ['ftp://172.17.0.2:8080', /http/],
  ['172.17.0.2:8080', /http/],
  ['https://172.17.0.2:8080', /https.*Tailscale/],
] as const)
  test(`${to} is not shown on the laptop`, async () => {
    const world = await started('container Attic 172.17.0.2:8080');
    assert.match(await world.do(`Attic$ mailroom show 8080 ${to}`), why);
    assert.match(await world.do('look'), /forwarded: nothing/);
  });

test('a port below 1024, and a port that is taken on Desk, are refused with the advice to pick another one', async () => {
  const world = await started('program Attic 8080', 'desk takes 8080');
  assert.match(await world.do('Attic$ mailroom show 80'), /^Not shown: .*1024 to 65535/);
  assert.match(await world.do('Attic$ mailroom show 8080'), /^Not shown: port 8080 is already in use on the laptop\. Pick another port\./);
  assert.match(await world.do('Attic$ mailroom show'), /^Nothing is shown/);
});

test('two hosts show the same port: the first has it, and each may take back only its own', async () => {
  const world = await started('program Attic 8080', 'program Cellar 8080', 'Attic$ mailroom show 8080');
  assert.match(await world.do('Cellar$ mailroom show 8080'), /^Not shown: port 8080 is already in use on the laptop/);
  assert.match(await world.do('Cellar$ mailroom show --off 8080'), /is not shown/);
  assert.match(await world.do(`marta opens ${LINK}`), /^The page of Attic/);
});

test('a port that is shown from somewhere already is not shown from elsewhere', async () => {
  const world = await started('program Attic 8080', 'container Attic 172.17.0.2:8080', 'Attic$ mailroom show 8080');
  assert.match(await world.do('Attic$ mailroom show 8080 http://172.17.0.2:8080'), /^Not shown: port 8080 already shows.*--off 8080/);
  assert.match(await world.do('Attic$ mailroom show 8080'), /^http:\/\/attic\.localhost:8080\//);
});

for (const [name, moves] of [
  ['a cut', ['cut Attic', 'allow Attic', 'clock 30s']],
  ['a sleep', ['desk sleeps', 'clock 5m', 'desk wakes', 'clock 30s']],
  ['a restart of the service', ['restart service', 'clock 30s']],
  ['a restart of the host and its program', ['restart Attic', 'program Attic 8080', 'clock 30s']],
] as const)
  test(`what is shown stays so over ${name}`, async () => {
    const world = await started('program Attic 8080', 'Attic$ mailroom show 8080');
    await world.play([...moves]);
    assert.match(await world.do(`marta opens ${LINK}`), /^The page of Attic/);
  });

test('while Desk is away the link is given, and it works when Desk is back', async () => {
  const world = await started('program Attic 8080', 'desk sleeps', 'clock 2m');
  const out = await world.do('Attic$ mailroom show 8080');
  assert.match(out, /^http:\/\/attic\.localhost:8080\/\n[\s\S]*works when the laptop is back/);
  await world.play(['desk wakes', 'clock 30s']);
  assert.match(await world.do(`marta opens ${LINK}`), /^The page of Attic/);
});

test('a host that Desk never greeted gives no link yet, and has it once greeted', async () => {
  const world = openWorld();
  await world.do('cut Attic');
  await world.ready();
  await world.do('program Attic 8080');
  const out = await world.do('Attic$ mailroom show 8080');
  assert.match(out, /does not know yet what the laptop calls it.*no link yet/);
  assert.doesNotMatch(out, /localhost:8080\/\n/);
  await world.play(['allow Attic', 'clock 30s']);
  assert.match(await world.do('Attic$ mailroom show'), /8080 {2}http:\/\/attic\.localhost:8080\//);
});

test('a port that a program on Desk took since is said beside it, and forwarded once it is free', async () => {
  const world = await started('program Attic 8080', 'Attic$ mailroom show 8080', 'cut Attic', 'desk takes 8080', 'allow Attic', 'clock 30s');
  assert.match(await world.do('Attic$ mailroom show'), /8080[^\n]*\n {4}.*in use on the laptop/);
  await world.play(['desk frees 8080', 'clock 10s']);
  assert.doesNotMatch(await world.do('Attic$ mailroom show'), /in use/);
  assert.match(await world.do(`marta opens ${LINK}`), /^The page of Attic/);
});

test('the list says when nothing answers any more', async () => {
  const world = await started('program Attic 8080', 'Attic$ mailroom show 8080', 'stop Attic 8080');
  assert.match(await world.do('Attic$ mailroom show'), /nothing answers at http:\/\/localhost:8080\//);
});

test('a sign-in uses the forward of a shown port, and neither times nor ends it', async () => {
  const world = await started('program Attic 5000', 'Attic$ mailroom show 5000');
  assert.match(await world.do('tool Attic 5000'), /^Opened/);
  assert.match(await world.do('marta signs-in'), /^Signed in/);
  await world.play(['program Attic 5000', 'clock 11m']);
  assert.match(await world.do('look'), /forwarded: 5000 from attic/);
});

test('a port is shown while a sign-in uses it, and taking it back leaves the sign-in its forward', async () => {
  const world = await started('tool Attic 5000', 'Attic$ mailroom show 5000');
  await world.do('Attic$ mailroom show --off 5000');
  assert.match(await world.do('marta signs-in'), /^Signed in/);
  assert.match(await world.do('look'), /forwarded: nothing/);
});

test('a sign-in on a port that shows something elsewhere is refused, with the advice to end that first', async () => {
  const world = await started('container Attic 172.17.0.2:5000', 'Attic$ mailroom show 5000 http://172.17.0.2:5000');
  assert.match(await world.do('tool Attic 5000'), /^Not opened.*shows .*172\.17\.0\.2.*mailroom show --off 5000/);
});

test('a port that was taken back while the request for it waited is not forwarded', async () => {
  const world = await started('program Attic 8080', 'hold hosts.forward', 'Attic$ mailroom show 8080');
  await world.reached('hosts.forward');
  await world.do('Attic$ mailroom show --off 8080');
  await world.do('release hosts.forward');
  assert.match(await world.do('look'), /forwarded: nothing/);
  assert.match(await world.do('Attic$ mailroom show'), /^Nothing is shown/);
});

test('a connection that breaks while the port is being forwarded leaves it shown', async () => {
  const world = await started('program Attic 8080', 'hold hosts.forward', 'Attic$ mailroom show 8080');
  await world.reached('hosts.forward');
  await world.play(['cut Attic', 'allow Attic', 'clock 20s', 'release hosts.forward']);
  assert.match(await world.do(`marta opens ${LINK}`), /^The page of Attic/);
});

test('while Desk is there but slow, show gives the link and says that the laptop has not answered', async () => {
  const world = await started('program Attic 8080', 'hold hosts.forward', 'Attic$ mailroom show 8080');
  assert.match(await world.do('clock 21s'), /attic\.localhost:8080\/\n.*has not answered yet/);
});

test('a slow refusal takes the port off the list', async () => {
  const world = await started('program Attic 8080', 'desk takes 8080', 'hold finished.read', 'Cellar$ mailroom open https://example.org/');
  await world.play(['cut Attic', 'clock 1s']);
  await world.do('release finished.read');
  assert.match(await world.do('Attic$ mailroom show 8080'), /works when the laptop is back/);
  await world.play(['allow Attic', 'clock 30s']);
  assert.match(await world.do('Attic$ mailroom show'), /in use on the laptop/);
});

test('with Tailscale the link is one for the private network, and no forward is made', async () => {
  const world = await started('program Attic 8080', 'tailscale Attic on');
  assert.equal(
    await world.do('Attic$ mailroom show 8080'),
    `https://attic.example.ts.net:8080/\nIt answers. The link works on each device in the person's private network, until "mailroom show --off 8080".`,
  );
  assert.match(await world.do('look'), /forwarded: nothing/);
  assert.match(await world.do('tailscale Attic shows'), /8080 -> http:\/\/localhost:8080/);
  await world.do('Attic$ mailroom show --off 8080');
  assert.equal(await world.do('tailscale Attic shows'), 'nothing');
});

test('a Tailscale that may not be used gives the link for the laptop, and says so', async () => {
  const world = await started('program Attic 8080', 'tailscale Attic refuses');
  assert.match(await world.do('Attic$ mailroom show 8080'), /^http:\/\/attic\.localhost:8080\/\n[\s\S]*Tailscale .*refused/);
  assert.match(await world.do(`marta opens ${LINK}`), /^The page of Attic/);
});

test('a port that Tailscale shares for something else is refused, and stays as it is', async () => {
  const world = await started('program Attic 8080', 'tailscale Attic on', 'tailscale Attic serves 8080 http://localhost:9000');
  assert.match(await world.do('Attic$ mailroom show 8080'), /^Not shown: port 8080 is shared for something else.*another port/);
  await world.do('Attic$ mailroom show --off 8080');
  assert.match(await world.do('tailscale Attic shows'), /9000/);
});

test('taking back never ends a share that somebody else made since', async () => {
  const world = await started('program Attic 8080', 'tailscale Attic on', 'Attic$ mailroom show 8080', 'tailscale Attic serves 8080 http://localhost:9000');
  assert.match(await world.do('Attic$ mailroom show'), /no longer/);
  await world.do('Attic$ mailroom show --off 8080');
  assert.match(await world.do('tailscale Attic shows'), /9000/);
});

test('a share that was taken back while it was being made does not stay', async () => {
  const world = await started('program Attic 8080', 'tailscale Attic on', 'hold network.share', 'Attic$ mailroom show 8080');
  await world.reached('network.share');
  await world.do('Attic$ mailroom show --off 8080');
  await world.do('release network.share');
  assert.equal(await world.do('tailscale Attic shows'), 'nothing');
});

test('on the laptop show refuses', async () => {
  const world = await started();
  assert.match(await world.do('Desk$ mailroom show 8080'), /^Not shown: this is the person's laptop/);
});

test('a share that somebody else made to the same address gives its link, and is never taken for Mail Room\'s', async () => {
  const world = await started('program Attic 8080', 'tailscale Attic on', 'tailscale Attic serves 8080 http://127.0.0.1:8080');
  const out = await world.do('Attic$ mailroom show 8080');
  assert.match(out, /^https:\/\/attic\.example\.ts\.net:8080\/\nIt answers\. .*not Mail Room's.*"mailroom show --off 8080" leaves it as it is/);
  assert.match(await world.do('Attic$ mailroom show'), /^Nothing is shown/);
  assert.doesNotMatch(await world.do('Attic$ mailroom status'), /Shown:/);
  assert.match(await world.do('Attic$ mailroom show --off 8080'), /not Mail Room's.*stays as it is/);
  assert.equal(await world.do('tailscale Attic shows'), '8080 -> http://127.0.0.1:8080');
});

test('a share made by hand after Mail Room was stopped before it made its own stays', async () => {
  const world = await started('program Attic 8080', 'tailscale Attic on', 'hold network.share', 'Attic$ mailroom show 8080');
  await world.reached('network.share');
  await world.play(['restart Attic', 'program Attic 8080', 'tailscale Attic serves 8080 http://localhost:8080']);
  assert.match(await world.do('Attic$ mailroom show'), /not Mail Room's/);
  assert.match(await world.do('Attic$ mailroom show 8080'), /not Mail Room's/);
  assert.match(await world.do('Attic$ mailroom show --off 8080'), /not Mail Room's.*stays as it is/);
  assert.match(await world.do('tailscale Attic shows'), /8080 -> /);
});

test('the world names a waiting request that has no name by what it is and its port', async () => {
  const world = await started('program Attic 8080', 'hold mailbox.answer', 'Attic$ mailroom show 8080');
  await world.reached('mailbox.answer');
  assert.deepEqual(world.waiting(), ['show port 8080']);
});

for (const [state, then, said] of [
  ['off', 'there is no Tailscale on this computer any more', /^Port 8080 is not shown any more\. There is no Tailscale on this computer any more, so its share is gone with it\.$/],
  ['down', 'Tailscale cannot be asked', /^Port 8080 is not shown any more\. Tailscale here cannot be asked, so its share of the port may still exist: end it with "sudo tailscale serve --https=8080 off"\.$/],
] as const)
  test(`what was shared is taken off the list when ${then}`, async () => {
    const world = await started('program Attic 8080', 'tailscale Attic on', 'Attic$ mailroom show 8080', `tailscale Attic ${state}`);
    assert.match(await world.do('Attic$ mailroom show --off 8080'), said);
    assert.equal(world.runs.at(-1)!.code, 0);
    assert.match(await world.do('Attic$ mailroom show'), /^Nothing is shown/);
  });

test('a port whose Tailscale is gone is shown on the laptop instead', async () => {
  const world = await started('program Attic 8080', 'tailscale Attic on', 'Attic$ mailroom show 8080', 'tailscale Attic off');
  assert.match(await world.do('Attic$ mailroom show 8080'), /^http:\/\/attic\.localhost:8080\/\nThere is no Tailscale here any more\. It answers\./);
  assert.match(await world.do(`marta opens ${LINK}`), /^The page of Attic/);
});

test('of two shows of one port at once, neither takes the share of the other for somebody else\'s', async () => {
  const world = await started('program Attic 8080', 'tailscale Attic on', 'hold network.share', 'Attic$ mailroom show 8080');
  await world.reached('network.share');
  await world.play(['hold network.shared', 'Attic$ mailroom show 8080']);
  await world.reached('network.shared');
  await world.play(['release network.share', 'release network.shared']);
  for (const run of world.runs) assert.match(run.text!, /^https:\/\/attic\.example\.ts\.net:8080\/\nIt answers\. The link works on each device/);
});

test('--off all ends all that Mail Room shows, one line for each port, and leaves what is not its own', async () => {
  const world = await started(
    'program Attic 8080',
    'program Attic 9090',
    'program Attic 7000',
    'program Cellar 6000',
    'tailscale Attic serves 7000 http://localhost:7000',
    'Attic$ mailroom show 8080',
    'tailscale Attic on',
    'Attic$ mailroom show 9090',
    'Cellar$ mailroom show 6000',
  );
  assert.equal(await world.do('Attic$ mailroom show --off all'), 'Port 8080 is not shown any more.\nPort 9090 is not shown any more.');
  assert.equal(world.runs.at(-1)!.code, 0);
  assert.match(await world.do('Attic$ mailroom show'), /^Nothing is shown/);
  assert.equal(await world.do('tailscale Attic shows'), '7000 -> http://localhost:7000');
  assert.match(await world.do('look'), /forwarded: 6000 from cellar/);
});

test('--off all says so when nothing is shown', async () => {
  const world = await started();
  assert.equal(await world.do('Attic$ mailroom show --off all'), 'Nothing is shown.');
  assert.equal(world.runs.at(-1)!.code, 0);
});

test('--off all goes on past a port that cannot be ended, and ends with 1', async () => {
  const world = await started('program Attic 8080', 'program Attic 9090', 'tailscale Attic on', 'Attic$ mailroom show 8080', 'tailscale Attic off', 'Attic$ mailroom show 9090', 'tailscale Attic refuses');
  const out = await world.do('Attic$ mailroom show --off all');
  assert.match(out, /^Still shown: .*--https=8080 off.*\nPort 9090 is not shown any more\.$/);
  assert.equal(world.runs.at(-1)!.code, 1);
});
