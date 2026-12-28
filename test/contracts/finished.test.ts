import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { simulatedFinished } from '../../sim/ports/finished.ts';
import { fileFinished } from '../../src/adapters/finished/file.ts';
import type { Finished } from '../../src/ports/finished.ts';
import { put, text } from '../driver/disk.ts';
import { temporary } from '../driver/temporary.ts';

const done = { 'Attic/a-00000001': { ok: true, text: 'done', at: 1 } };

function contract(side: string, make: (damaged?: boolean) => Finished) {
  test(`${side} finished: empty at first, then what was written`, async () => {
    const finished = make();
    assert.deepEqual(await finished.read(), { done: {} });
    await finished.write(done);
    assert.deepEqual(await finished.read(), { done });
  });
  test(`${side} finished: what cannot be read is put aside, once, and the record begins empty`, async () => {
    const finished = make(true);
    const first = await finished.read();
    assert.deepEqual(first.done, {});
    assert.match(first.aside!, /done\.json\.damaged$/);
    assert.deepEqual(await finished.read(), { done: {} });
    await finished.write(done);
    assert.deepEqual(await finished.read(), { done });
  });
}

contract('simulated', (damaged = false) => {
  const calendar = makeCalendar(makePace(), 0);
  return simulatedFinished({ done: {}, damaged }, calendar.start({ offset: 0, asleep: false }));
});
contract('real', (damaged) => {
  const path = join(temporary(), 'data', 'done.json');
  if (damaged) put(path, '{');
  return fileFinished(path);
});

test('real finished: what is JSON but no record is put aside too, and kept', async () => {
  for (const kept of ['[1]', '{"Attic/a-00000001":null}']) {
    const path = put(join(temporary(), 'done.json'), kept);
    assert.deepEqual((await fileFinished(path).read()).done, {});
    assert.equal(text(`${path}.damaged`), kept);
  }
});
