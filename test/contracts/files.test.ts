import assert from 'node:assert/strict';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { remove, simulatedFiles, write } from '../../sim/ports/files.ts';
import type { Disk } from '../../sim/ports/files.ts';
import { diskFiles } from '../../src/adapters/files/fs.ts';
import type { Files } from '../../src/ports/files.ts';
import { link, put, take as discard } from '../driver/disk.ts';
import { temporary } from '../driver/temporary.ts';

type Side = { files: Files; folder: string; file(path: string): void; point(path: string, to: string): void; gone(path: string): void };

function contract(side: string, make: () => Side) {
  test(`${side} files: finds what a link points at, under the name the agent used`, async () => {
    const { files, folder, file, point } = make();
    file(`${folder}/real.txt`);
    point(`${folder}/short`, `${folder}/real.txt`);
    const found = await files.find(`${folder}/short`);
    assert.ok(typeof found === 'object');
    assert.equal(found.name, 'short');
    assert.equal(found.source, `${folder}/real.txt`);
    assert.equal(found.isFile, true);
    assert.equal(await files.find(`${folder}/none`), 'missing');
  });
  test(`${side} files: an offer lasts while what it offers is there`, async () => {
    const { files, folder, file, gone } = make();
    file(`${folder}/a`);
    await files.offer('a-00000001', `${folder}/a`);
    assert.equal(await files.offered('a-00000001'), true);
    gone(`${folder}/a`);
    assert.equal(await files.offered('a-00000001'), false);
    await files.withdraw('a-00000001');
    file(`${folder}/a`);
    assert.equal(await files.offered('a-00000001'), false);
  });
}

contract('simulated', () => {
  const disk: Disk = new Map();
  const calendar = makeCalendar(makePace(), 0);
  return {
    files: simulatedFiles(disk, new Map(), calendar.start({ offset: 0, asleep: false }), '/home/dev/.oma/mail-room'),
    folder: '/home/dev/work',
    file: (path) => write(disk, path, 'x'),
    point: (path, to) => write(disk, path, { link: to }),
    gone: (path) => remove(disk, path),
  };
});
contract('real', () => {
  // A Mac's temporary folder lies behind a link, and `find` follows links.
  const all = realpathSync(temporary());
  return {
    files: diskFiles(join(all, 'root')),
    folder: join(all, 'work'),
    file: (path) => void put(path, 'x'),
    point: (path, to) => link(to, path),
    gone: (path) => discard(path),
  };
});
