import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { simulatedService } from '../../sim/ports/service.ts';
import { systemClock } from '../../src/adapters/clock/system.ts';
import { fileService } from '../../src/adapters/service/file.ts';
import type { Service } from '../../src/ports/service.ts';
import { temporary } from '../driver/temporary.ts';

const hosts = [{ name: 'Attic', connected: true, problem: '', ports: [5000], busy: 0 }];

function contract(side: string, make: () => Service) {
  test(`${side} service: keeps the state it was told, until it ends`, async () => {
    const service = make();
    assert.equal(await service.read(), undefined);
    assert.equal(await service.claim(), undefined);
    await service.report(hosts);
    const read = await service.read();
    assert.equal(read?.alive, true);
    assert.deepEqual(read?.hosts, hosts);
    await service.end();
    assert.equal(await service.read(), undefined);
  });
}

contract('simulated', () => {
  const calendar = makeCalendar(makePace(), 0);
  return simulatedService({ lines: [], faults: [] }, calendar.start({ offset: 0, asleep: false }), calendar.now);
});
contract('real', () => fileService(temporary(), systemClock(), () => {}));
