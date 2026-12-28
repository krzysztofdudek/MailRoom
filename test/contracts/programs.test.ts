import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { simulatedPrograms } from '../../sim/ports/programs.ts';
import { pathPrograms } from '../../src/adapters/programs/path.ts';
import type { Programs } from '../../src/ports/programs.ts';
import { put } from '../driver/disk.ts';
import { temporary } from '../driver/temporary.ts';

function contract(side: string, make: () => Programs) {
  test(`${side} programs: knows what is installed`, async () => {
    const programs = make();
    assert.deepEqual([await programs.has('rsync'), await programs.has('nothing-such')], [true, false]);
  });
}

contract('simulated', () => simulatedPrograms(new Set(['rsync'])));
contract('real', () => {
  const folder = temporary();
  put(join(folder, 'rsync'), '#!/bin/sh\n', 0o755);
  return pathPrograms(folder);
});
