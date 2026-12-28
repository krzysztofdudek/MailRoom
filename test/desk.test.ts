import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { newId } from '../src/common.ts';
import { readConfig } from '../src/config.ts';
import { Desk } from '../src/laptop.ts';
import { temporary } from './stand-in.ts';

const { hosts } = readConfig({ hosts: [{ name: 'Attic', ssh: 'user@Machine@orb' }] });
const [attic] = hosts;
const request = (url: string) => ({ t: 'request', request: { id: newId(), created: Date.now(), kind: 'open', url } });

function desk(taken: number[] = []) {
  const seen: any[] = [];
  const file = join(temporary(), 'done.json');
  const deps = {
    fetch: async () => 'ok' as const,
    free: async (port: number) => !taken.includes(port),
    forward: async (_: unknown, port: number) => !!seen.push(['forward', port]),
    cancel: async (_: unknown, port: number) => void seen.push(['cancel', port]),
    openPage: async (href: string) => !!seen.push(['open', href]),
    send: (_: unknown, message: any) => void seen.push(['send', message.t, message.ok]),
  };
  const box = temporary();
  return { seen, desk: new Desk(deps, file, box), again: () => new Desk(deps, file, box) };
}

test('forwards before it opens, and stops when the port closes', async () => {
  const { desk: d, seen } = desk();
  await d.take(attic, request('https://id.example/?redirect_uri=http://localhost:5000/'));
  await d.take(attic, { t: 'closed', port: 5000 });
  assert.deepEqual(seen.map((s) => s[0]), ['forward', 'send', 'open', 'send', 'cancel']);
});

test('a port that is taken on the laptop is never opened', async () => {
  const { desk: d, seen } = desk([5000]);
  await d.take(attic, request('http://localhost:5000/'));
  assert.deepEqual(seen, [['send', 'answer', false]]);
});

test('a request is done once, also after a restart', async () => {
  const { desk: d, seen, again } = desk();
  const message = request('https://example.org/');
  await d.take(attic, message);
  await again().take(attic, message);
  assert.equal(seen.filter((s) => s[0] === 'open').length, 1);
  assert.equal(seen.filter((s) => s[0] === 'send').length, 2);
});

test('an ssh value cannot be an option', () => {
  assert.throws(() => readConfig({ hosts: [{ name: 'Attic', ssh: '-oProxyCommand=x' }] }));
  assert.throws(() => readConfig({ hosts: [{ name: '../x', ssh: 'attic' }] }));
});
