import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { simulatedFinished } from '../../sim/ports/finished.ts';
import { fileFinished } from '../../src/adapters/finished/file.ts';
import type { Finished } from '../../src/ports/finished.ts';
import { put } from '../driver/disk.ts';
import { temporary } from '../driver/temporary.ts';

const done = { 'Attic/a-00000001': { ok: true, text: 'done', at: 1 } };

function contract(side: string, make: () => Finished) {
  test(`${side} finished: empty at first, then what was written`, async () => {
    const finished = make();
    assert.deepEqual(await finished.read(), {});
    await finished.write(done);
    assert.deepEqual(await finished.read(), done);
  });
}

contract('simulated', () => {
  const calendar = makeCalendar(makePace(), 0);
  return simulatedFinished({ done: {} }, calendar.start({ offset: 0, asleep: false }));
});
contract('real', () => fileFinished(join(temporary(), 'data', 'done.json')));

test('real finished: a damaged file is a fault, never read as an empty one', async () => {
  await assert.rejects(fileFinished(put(join(temporary(), 'done.json'), '{')).read());
});
