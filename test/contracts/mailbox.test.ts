import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { emptyMail, simulatedMailbox } from '../../sim/ports/mailbox.ts';
import { folderMailbox } from '../../src/adapters/mailbox/folder.ts';
import type { Mailbox } from '../../src/ports/mailbox.ts';
import { modeOf, names } from '../driver/disk.ts';
import { temporary } from '../driver/temporary.ts';

const request = (id: string) => ({ id, created: 1, kind: 'open' as const, url: 'https://example.org/' });
const ended = { ok: true, text: 'done', what: 'open a page at example.org', at: 2 };

function contract(side: string, make: () => Mailbox) {
  test(`${side} mailbox: a request waits until it is answered, and the answer until it is taken`, async () => {
    const mailbox = make();
    assert.ok('data' in (await mailbox.prepare()));
    await mailbox.post(request('b-00000002'));
    await mailbox.post(request('a-00000001'));
    assert.deepEqual((await mailbox.waiting()).map((w) => w.id), ['a-00000001', 'b-00000002']);
    await mailbox.answer('a-00000001', ended);
    assert.deepEqual((await mailbox.waiting()).map((w) => w.request), [request('b-00000002')]);
    assert.deepEqual(await mailbox.ended(), [{ ...ended, id: 'a-00000001' }]);
    assert.deepEqual(await mailbox.takeAnswer('a-00000001'), { ok: true, text: 'done' });
    assert.equal(await mailbox.takeAnswer('a-00000001'), undefined);
    await mailbox.answer('b-00000002', ended);
    await mailbox.forget('b-00000002');
    assert.deepEqual(await mailbox.ended(), []);
  });
  test(`${side} mailbox: keeps the last beat, and the newest claim wins`, async () => {
    const mailbox = make();
    assert.equal(await mailbox.heard(), undefined);
    assert.equal(await mailbox.claimed(), false);
    await mailbox.beat(5);
    assert.deepEqual(await mailbox.heard(), { at: 5, alive: true });
    await mailbox.silence();
    assert.equal(await mailbox.heard(), undefined);
    const first = await mailbox.claim();
    const second = await mailbox.claim();
    assert.deepEqual([await first(), await second(), await mailbox.claimed()], [false, true, true]);
  });
}

function ofShown(side: string, make: () => Mailbox) {
  test(`${side} mailbox: of two that show a port one wins, and what is shown is kept by port`, async () => {
    const mailbox = make();
    await mailbox.prepare();
    const entry = (port: number, id: string) => ({ id, port, to: `http://localhost:${port}`, way: 'laptop' as const });
    assert.equal(await mailbox.show(entry(9000, 'a-00000001')), true);
    assert.deepEqual(await Promise.all([mailbox.show(entry(8080, 'a-00000002')), mailbox.show(entry(8080, 'a-00000003'))]), [true, false]);
    assert.deepEqual(await mailbox.shown(), [entry(8080, 'a-00000002'), entry(9000, 'a-00000001')]);
    await mailbox.made(8080, 'a-00000009');
    await mailbox.made(9000, 'a-00000001');
    assert.deepEqual((await mailbox.shown()).map((s) => !!s.made), [false, true]);
    await mailbox.hide(8080);
    await mailbox.hide(8080);
    await mailbox.made(8080, 'a-00000002');
    assert.deepEqual(await mailbox.shown(), [{ ...entry(9000, 'a-00000001'), made: true }]);
  });
  test(`${side} mailbox: keeps what the laptop calls this computer, and what it last could not forward`, async () => {
    const mailbox = make();
    assert.equal(await mailbox.name(), undefined);
    assert.deepEqual(await mailbox.refusals(), []);
    await mailbox.named('Attic');
    await mailbox.refused([{ port: 8080, text: 'in use' }]);
    assert.equal(await mailbox.name(), 'Attic');
    assert.deepEqual(await mailbox.refusals(), [{ port: 8080, text: 'in use' }]);
  });
}

contract('simulated', () => {
  const calendar = makeCalendar(makePace(), 0);
  return simulatedMailbox(emptyMail(), calendar.start({ offset: 0, asleep: false }), calendar.stir, '/home/dev/.oma/mail-room');
});
contract('real', () => folderMailbox(temporary()));
ofShown('simulated', () => {
  const calendar = makeCalendar(makePace(), 0);
  return simulatedMailbox(emptyMail(), calendar.start({ offset: 0, asleep: false }), calendar.stir, '/home/dev/.oma/mail-room');
});
ofShown('real', () => folderMailbox(temporary()));

test('real mailbox: only its owner can read what waits', async () => {
  const root = temporary();
  await folderMailbox(root).post(request('a-00000001'));
  const requests = join(root, 'data', 'requests');
  assert.equal(modeOf(requests), 0o700);
  assert.equal(modeOf(join(requests, names(requests)[0])), 0o600);
});
