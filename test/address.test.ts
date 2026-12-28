import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkAddress, returnPort } from '../src/address.ts';
import { listeningIn } from '../src/ports.ts';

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
    'http://[::ffff:127.0.0.1]:5000/',
    'https://id.example/?redirect_uri=http://localhost:22/',
    'https://id.example/?redirect_uri=http://localhost:70000/',
    `https://id.example/${'a'.repeat(20_000)}`,
  ])
    assert.ok('refused' in checkAddress(address), address);
});

test('reads listening ports, not connections or outside addresses', () => {
  const table = [
    '  sl  local_address rem_address   st',
    '   0: 0100007F:1F90 00000000:0000 0A',
    '   1: 0100007F:1F91 0100007F:0050 01',
    '   2: 0500A8C0:1F92 00000000:0000 0A',
    '   3: 00000000000000000000000001000000:1F93 00000000000000000000000000000000:0000 0A',
  ].join('\n');
  assert.deepEqual([8080, 8081, 8082, 8083].map((p) => listeningIn(table, p)), [true, false, false, true]);
});
