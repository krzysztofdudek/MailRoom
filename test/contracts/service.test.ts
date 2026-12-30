import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { simulatedService } from '../../sim/ports/service.ts';
import { systemClock } from '../../src/adapters/clock/system.ts';
import { fileService } from '../../src/adapters/service/file.ts';
import type { Service } from '../../src/ports/service.ts';
import { temporary } from '../driver/temporary.ts';

const hosts = [
  { name: 'Attic', connected: true, problem: '', ports: [5000], busy: 0 },
  { name: 'Cellar', connected: false, problem: '', seen: 'stopped' as const, ports: [], busy: 0 },
];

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

function words(side: string, make: () => Service) {
  test(`${side} service: keeps the last words of an end until a good start or a stop`, async () => {
    const service = make();
    assert.equal(await service.failure(), undefined);
    await service.failed('it has no "hosts" list');
    const kept = await service.failure();
    assert.equal(kept?.words, 'it has no "hosts" list');
    assert.equal(typeof kept?.at, 'number');
    await service.claim();
    assert.equal(await service.failure(), undefined);
    await service.failed('x');
    await service.end();
    assert.equal(await service.failure(), undefined);
  });
}

const simulated = () => {
  const calendar = makeCalendar(makePace(), 0);
  return simulatedService({ lines: [], faults: [] }, calendar.start({ offset: 0, asleep: false }), calendar.now);
};
const real = () => fileService(temporary(), systemClock(), () => {});
contract('simulated', simulated);
contract('real', real);
words('simulated', simulated);
words('real', real);
