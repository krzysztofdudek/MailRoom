import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openWorld } from '../../sim/world.ts';

const started = async (...moves: string[]) => {
  const world = openWorld();
  await world.ready();
  await world.play(moves);
  return world;
};
const FOR_AGENTS = '/home/you/Box/Attic/For agents';

test('the folder for agents is there once Attic has connected, and an empty one says where it is', async () => {
  const world = await started();
  assert.ok(world.onDesk('/home/you/Box').includes('Attic/For agents'));
  assert.equal(
    await world.do('Attic$ mailroom take'),
    `Nothing lies there for agents. The person can put a file or a folder into ${FOR_AGENTS}`,
  );
});

test('what Marta put there is listed, folders first, and taken into the folder of the agent', async () => {
  const world = await started('marta puts Attic photos/a.jpg', 'marta puts Attic photos/b.jpg', 'marta puts Attic Contract.pdf 1200000', 'marta puts Attic .DS_Store');
  assert.equal(
    await world.do('Attic$ mailroom take'),
    'photos/          2 files\nContract.pdf     1.2 MB\nTake one into this folder with: mailroom take <name>',
  );
  assert.equal(await world.do('Attic$ mailroom take Contract.pdf'), "Taken: /home/dev/Contract.pdf. The person's copy stays where it was.");
  assert.match(await world.do('Attic$ mailroom take photos/'), /^Taken: \/home\/dev\/photos\./);
  assert.match(await world.do('ls Attic'), /Contract\.pdf[\s\S]*photos\/a\.jpg/);
  assert.match(await world.do('look'), /Attic\/For agents\/Contract\.pdf/);
  assert.equal(world.requests(), 0);
  assert.doesNotMatch(await world.do('ls Attic'), /mail-room\/data\/take\//);
});

test('a long list shows its first 200 names and says how many there are', async () => {
  const world = await started(...Array.from({ length: 201 }, (_, i) => `marta puts Attic f${String(i).padStart(3, '0')}`));
  const out = (await world.do('Attic$ mailroom take')).split('\n');
  assert.equal(out.length, 202);
  assert.equal(out[200], 'The first 200 of 201 names are shown.');
});

test('a name that is in the folder of the agent already is refused, and nothing is written over', async () => {
  const world = await started('marta puts Attic a', 'file Attic a');
  assert.match(await world.do('Attic$ mailroom take a'), /^Not taken: a is there already.*nothing is written over/);
  assert.equal(world.readOn('Attic', 'a'), 'Attic:a');
});

test('a name that came to the folder of the agent while it was copied is not written over', async () => {
  const world = await started('marta puts Attic a', 'hold hosts.deliver', 'Attic$ mailroom take a');
  await world.reached('hosts.deliver');
  await world.do('file Attic a');
  assert.match(await world.do('release hosts.deliver'), /Not taken: a is there already/);
  assert.equal(world.readOn('Attic', 'a'), 'Attic:a');
});

test('what is not there is refused, and so is a path that leads elsewhere', async () => {
  const world = await started('marta puts Attic a', 'marta puts Cellar secret');
  assert.match(await world.do('Attic$ mailroom take secret'), /^Not taken: there is no "secret" in .*Attic\/For agents/);
  assert.match(await world.do('Attic$ mailroom take "../../Cellar/For agents/secret"'), /^Not taken/);
  assert.equal(world.readOn('Attic', 'secret'), undefined);
});

test('no link of Desk is followed', async () => {
  const world = await started('marta puts Attic folder/a', 'marta links Attic short /home/you/secret', 'marta links Attic folder/short /home/you/secret');
  assert.doesNotMatch(await world.do('Attic$ mailroom take'), /short/);
  assert.match(await world.do('Attic$ mailroom take short'), /^Not taken: there is no "short"/);
  assert.match(await world.do('Attic$ mailroom take folder'), /1 symbolic link\(s\) or special files were left out/);
  assert.equal(world.readOn('Attic', 'folder/short'), undefined);
});

test('while Desk is away nothing waits', async () => {
  const world = await started('marta puts Attic a', 'desk sleeps', 'clock 2m');
  assert.match(await world.do('Attic$ mailroom take a'), /^Not taken: the person's laptop is not connected.*when the laptop is back/);
  assert.equal(world.runs.at(-1)!.code, 1);
  assert.equal(world.requests(), 0);
});

test('while Desk is there, take waits as long as the copying takes', async () => {
  const world = await started('marta puts Attic a', 'hold hosts.deliver', 'Attic$ mailroom take a');
  assert.equal(await world.do('clock 20m'), '');
  assert.match(await world.do('release hosts.deliver'), /Taken: \/home\/dev\/a\./);
});

for (const [name, moves] of [
  ['the connection breaks', ['cut Attic']],
  ['the connection breaks and is back at once', ['cut Attic', 'allow Attic', 'clock 2s']],
  ['Desk falls asleep', ['desk sleeps', 'clock 1m']],
  ['the service restarts', ['restart service']],
] as const)
  test(`when ${name} during a take, the request goes and so does what had arrived`, async () => {
    const world = await started('marta puts Attic folder/a', 'marta puts Attic folder/b', 'hold hosts.deliver', 'Attic$ mailroom take folder');
    await world.reached('hosts.deliver');
    const out = await world.play([...moves, 'clock 30s']);
    assert.match(out.join('\n'), /Not taken: .*Run this again/);
    assert.equal(world.requests(), 0);
    assert.doesNotMatch(await world.do('ls Attic'), /folder/);
  });

test('a take that the agent stops goes, and so does what had arrived', async () => {
  const world = await started('marta puts Attic folder/a', 'marta puts Attic folder/b', 'hold hosts.deliver', 'Attic$ mailroom take folder');
  await world.reached('hosts.deliver');
  await world.do('interrupt Attic');
  await world.do('clock 20s');
  assert.equal(world.requests(), 0);
  assert.doesNotMatch(await world.do('ls Attic'), /folder/);
  await world.do('release hosts.deliver');
  assert.doesNotMatch(await world.do('ls Attic'), /folder/);
  assert.match(await world.do('Attic$ mailroom take folder'), /^Taken/);
});

test('a take that the agent stops ends the sending on the laptop, which answers nothing', async () => {
  const world = await started('marta puts Attic folder/a', 'marta puts Attic folder/b', 'hold hosts.deliver', 'Attic$ mailroom take folder');
  await world.reached('hosts.deliver');
  await world.play(['interrupt Attic', 'clock 20s']);
  assert.match(await world.do('Desk$ mailroom status'), /^Attic: connected$/m);
  const crossed = world.said.map(({ from, message }) => `${from} ${message.t}`);
  assert.equal(crossed.filter((line) => line === 'host dropped').length, 1);
  assert.ok(!crossed.includes('laptop answer'));
});

test('a take that is stopped before the laptop began to send is not sent', async () => {
  const world = await started('marta puts Attic a', 'hold box.lies', 'hold hosts.deliver', 'Attic$ mailroom take a');
  await world.reached('box.lies');
  await world.play(['interrupt Attic', 'clock 20s', 'release box.lies']);
  assert.match(await world.do('Desk$ mailroom status'), /^Attic: connected$/m);
});

test('a take that ends by itself is not called dropped', async () => {
  const world = await started('marta puts Attic a', 'Attic$ mailroom take a', 'clock 1m');
  assert.ok(!world.said.some(({ message }) => message.t === 'dropped'));
});

test('a take that was stopped while Desk slept is not copied when Desk is back', async () => {
  const world = await started('marta puts Attic a', 'hold mailbox.post', 'Attic$ mailroom take a');
  await world.reached('mailbox.post');
  await world.play(['desk sleeps', 'clock 2m', 'release mailbox.post', 'desk wakes', 'clock 30s']);
  assert.equal(world.requests(), 0);
  assert.doesNotMatch(await world.do('ls Attic'), /^a$/m);
});

test('two takes at once: each gets its own', async () => {
  const world = await started('marta puts Attic a', 'marta puts Cellar a', 'hold hosts.deliver', 'Attic$ mailroom take a');
  await world.reached('hosts.deliver');
  assert.match(await world.do('Cellar$ mailroom take a'), /^Taken/);
  assert.match(await world.do('release hosts.deliver'), /Taken/);
});

// The same name to a person: with its accents as one character each, and as letter and accent apart, as a Mac may keep it.
const composed = 'Zażółć.pdf'.normalize('NFC');
const decomposed = composed.normalize('NFD');

for (const [laid, typed] of [
  [decomposed, composed],
  [composed, decomposed],
])
  test(`a name laid ${laid === composed ? 'composed' : 'decomposed'} is taken when typed the other way, and arrives composed`, async () => {
    const world = await started(`marta puts Attic ${laid}`);
    assert.ok((await world.do(`Attic$ mailroom take ${typed}`)).includes(`/${composed}. The person's copy`));
    assert.equal(world.readOn('Attic', composed), `marta:Attic:${laid}`);
    assert.equal(world.readOn('Attic', decomposed), undefined);
  });

test('of two names that differ only in their form, the one typed exactly is taken', async () => {
  for (const typed of [composed, decomposed]) {
    const world = await started(`marta puts Attic ${composed}`, `marta puts Attic ${decomposed}`);
    await world.do(`Attic$ mailroom take ${typed}`);
    assert.equal(world.readOn('Attic', composed), `marta:Attic:${typed}`);
  }
});

test('a name that is there composed is refused also when it is typed decomposed', async () => {
  const world = await started(`marta puts Attic ${decomposed}`, `file Attic ${composed}`);
  assert.match(await world.do(`Attic$ mailroom take ${decomposed}`), /is there already/);
  assert.equal(world.readOn('Attic', composed), `Attic:${composed}`);
});

test('on the laptop take refuses', async () => {
  const world = await started();
  assert.match(await world.do('Desk$ mailroom take'), /^Not taken: this is the person's laptop/);
});

test('a name with spaces typed without quotes is answered with how to type it', async () => {
  const world = await started();
  assert.equal(await world.do('Attic$ mailroom take My Notes.txt'), 'Not taken: put a name with spaces in quotes: mailroom take "My Notes.txt"');
});
