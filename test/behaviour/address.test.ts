import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAddress, returnPort } from '../../src/domain/address.ts';
import { plainName } from '../../src/domain/names.ts';
import { readSettings } from '../../src/domain/settings.ts';
import { openWorld } from '../../sim/world.ts';

test('finds the port a sign-in returns to', () => {
  const inner = 'http://localhost:4567/callback';
  let encoded = inner;
  for (let i = 0; i < 3; i++) {
    encoded = encodeURIComponent(encoded);
    assert.equal(returnPort(`https://id.example/a?redirect_uri=${encoded}`), 4567);
  }
  assert.equal(returnPort('https://id.example/a?x=http://127.0.0.1:1111&redirect_uri=http://[::1]:2222/cb'), 2222);
  assert.equal(returnPort('https://id.example/a?next=http%3A%2F%2F127.0.0.1%3A3333'), 3333);
  assert.equal(returnPort('https://id.example/a?bad=%zz'), undefined);
});

test('a local address needs its own port and the return port', () => {
  const given = checkAddress('http://localhost:8000/a?redirect_uri=http://localhost:9000/cb');
  assert.ok('ports' in given);
  assert.deepEqual(given.ports.sort(), [8000, 9000]);
});

test('refuses addresses that must not reach the laptop', () => {
  for (const address of [
    'file:///etc/passwd',
    'javascript:alert(1)',
    '-a Calculator',
    'http://localhost/',
    'http://localhost:80/',
    'http://0.0.0.0:5000/',
    'http://127.0.0.2:5000/',
    'http://0.1.2.3:5000/',
    'http://[::]:5000/',
    'http://[::ffff:127.0.0.1]:5000/',
    'http://[::ffff:0.0.0.0]:5000/',
    'https://id.example/?redirect_uri=http://localhost:22/',
    'https://id.example/?redirect_uri=http://localhost:70000/',
    `https://id.example/${'a'.repeat(20_000)}`,
  ])
    assert.ok('refused' in checkAddress(address), address);
});

test('refuses names that are not one plain name', () => {
  for (const name of ['', '.', '..', '.ssh', 'a/b', '/etc', 'a\nb', 'For agents', 'for AGENTS', 'x'.repeat(201)])
    assert.equal(plainName(name), false, name);
  assert.ok(plainName('report 2.pdf'));
});

test('settings name each host once, with one word for ssh', () => {
  for (const hosts of [[], [{ name: 'Attic', ssh: '-oProxyCommand=x' }], [{ name: 'Attic', ssh: 'a b' }], [{ name: 'a', ssh: 'a' }, { name: 'A', ssh: 'b' }]])
    assert.ok('refused' in readSettings({ hosts }, '/home/you', 'linux'), JSON.stringify(hosts));
  const read = readSettings({ hosts: [{ name: 'Attic', ssh: 'user@Machine@orb' }] }, '/home/you', 'linux');
  assert.ok('box' in read);
  assert.equal(read.box, '/home/you/Box');
});

test('a return address without a port is refused, with what to do, and no page opens', async () => {
  const world = openWorld();
  await world.ready();
  for (const back of ['http://localhost/cb', 'https://127.0.0.1/cb', 'http://[::1]', 'HTTP://LocalHost/cb']) {
    const link = `https://id.example/a?redirect_uri=${encodeURIComponent(back)}&state=1`;
    assert.match(await world.do(`Attic$ mailroom open ${link}`), /without a port[^\n]*port (80|443) [\s\S]*from 1024/, back);
  }
  assert.deepEqual(world.screen.tabs, []);
  assert.ok('ports' in checkAddress('https://id.example/a?redirect_uri=http://localhost.example.com/cb'));
});

test('capital letters in a return address make no difference', () => {
  assert.equal(returnPort('https://id.example/a?redirect_uri=http://LOCALHOST:5000/cb'), 5000);
  assert.equal(returnPort('https://id.example/a?REDIRECT_URI=HTTP%3A%2F%2FLocalhost%3A5001'), 5001);
});
