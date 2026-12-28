import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { systemClock } from '../../src/adapters/clock/system.ts';
import type { Clock } from '../../src/ports/clock.ts';

type Side = { clock: Clock; pass(ms: number): Promise<void> };

function contract(side: string, make: () => Side) {
  test(`${side} clock: waits for nothing that is so already, and not past its moment`, async () => {
    const { clock } = make();
    assert.equal(await clock.wait(() => true, clock.now() - 1), true);
    assert.equal(await clock.wait(async () => false, clock.now() - 1), false);
  });
  test(`${side} clock: each id is new and looks like one`, () => {
    const { clock } = make();
    const ids = [clock.newId(), clock.newId()];
    assert.notEqual(ids[0], ids[1]);
    for (const id of ids) assert.match(id, /^[a-z0-9]{1,16}-[a-f0-9]{8}$/);
  });
  test(`${side} clock: a pause ends, and the time has gone on by then`, async () => {
    const { clock, pass } = make();
    const began = clock.now();
    const over = clock.pause(1);
    await pass(1);
    await over;
    assert.ok(clock.now() > began);
  });
}

contract('simulated', () => {
  const calendar = makeCalendar(makePace(), 1_000_000);
  return { clock: calendar.clock(calendar.start({ offset: 0, asleep: false })), pass: calendar.advance };
});
contract('real', () => ({ clock: systemClock(), pass: async () => {} }));

test('simulated clock: time stands until it is moved, and a sleeping computer does nothing until it wakes', async () => {
  const calendar = makeCalendar(makePace(), 0);
  const computer = { offset: 5000, asleep: false };
  const clock = calendar.clock(calendar.start(computer));
  const ran: number[] = [];
  clock.after(1000, () => ran.push(1));
  clock.after(2000, () => ran.push(2))();
  assert.equal(clock.now(), 5000);
  computer.asleep = true;
  await calendar.advance(10_000);
  assert.deepEqual(ran, []);
  await calendar.wake(computer);
  assert.deepEqual(ran, [1]);
});
