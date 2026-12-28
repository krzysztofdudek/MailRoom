import assert from 'node:assert/strict';
import { test } from 'node:test';
import { simulatedListeners } from '../../sim/ports/listeners.ts';
import type { Ports } from '../../sim/ports/listeners.ts';
import { listeningIn, procListeners } from '../../src/adapters/listeners/proc.ts';
import type { Listeners } from '../../src/ports/listeners.ts';
import { listener } from '../driver/disk.ts';
import { temporary } from '../driver/temporary.ts';

type Side = { listeners: Listeners; program(): Promise<{ port: number; close(): unknown }> };

function contract(side: string, make: () => Side) {
  test(`${side} listeners: a port is not free while a program has it`, async () => {
    const { listeners, program } = make();
    const { port, close } = await program();
    assert.equal(await listeners.free(port), false);
    await close();
    assert.equal(await listeners.free(port), true);
  });
  // Only a host asks who listens, and the hosts are Linux.
  const skip = side === 'real' && process.platform !== 'linux' && 'who listens is promised on Linux alone';
  test(`${side} listeners: a port is listened on while a program has it`, { skip }, async () => {
    const { listeners, program } = make();
    const { port, close } = await program();
    assert.equal(await listeners.listening(port), true);
    await close();
    assert.equal(await listeners.listening(port), false);
  });
}

contract('simulated', () => {
  const ports: Ports = new Map();
  return {
    listeners: simulatedListeners(ports),
    program: async () => {
      ports.set(5000, { by: 'tool' });
      return { port: 5000, close: () => ports.delete(5000) };
    },
  };
});
contract('real', () => ({ listeners: procListeners(), program: listener }));

test('real listeners: reads listening ports of this computer, not connections or outside addresses', () => {
  const table = [
    '  sl  local_address rem_address   st',
    '   0: 0100007F:1F90 00000000:0000 0A',
    '   1: 0100007F:1F91 0100007F:0050 01',
    '   2: 0500A8C0:1F92 00000000:0000 0A',
    '   3: 00000000000000000000000001000000:1F93 00000000000000000000000000000000:0000 0A',
  ].join('\n');
  assert.deepEqual([8080, 8081, 8082, 8083].map((p) => listeningIn(table, p)), [true, false, false, true]);
});

test('real listeners: without the table of Linux it says why it cannot tell, and does not answer no', async () => {
  const none = temporary();
  await assert.rejects(procListeners([`${none}/tcp`, `${none}/tcp6`]).listening(5000), /cannot tell.*only Linux/);
});
