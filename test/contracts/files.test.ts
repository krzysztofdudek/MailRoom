import assert from 'node:assert/strict';
import { readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { remove, simulatedFiles, write } from '../../sim/ports/files.ts';
import type { Disk } from '../../sim/ports/files.ts';
import { diskFiles } from '../../src/adapters/files/fs.ts';
import type { Files } from '../../src/ports/files.ts';
import { link, put, take as discard, text } from '../driver/disk.ts';
import { temporary } from '../driver/temporary.ts';

type Side = {
  files: Files;
  folder: string;
  file(path: string): void;
  point(path: string, to: string): void;
  gone(path: string): void;
  /** Where something for this request arrives, and the folder an agent is in. */
  got(id: string): string;
  cwd: string;
  read(path: string): unknown;
};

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

function ofTaking(side: string, make: () => Side) {
  test(`${side} files: what arrived moves into the agent's folder, and never over anything`, async () => {
    const { files, file, got, cwd, read } = make();
    const name = (n: string) => `mr-taken-${process.pid}-${side}-${n}`;
    try {
      await files.landing('a-00000001');
      assert.equal(await files.waited('a-00000001'), true);
      assert.equal(await files.land('a-00000001', name('a')), 'missing');
      file(`${got('a-00000001')}/${name('a')}`);
      file(`${got('a-00000001')}/${name('folder')}/in`);
      assert.equal(await files.holds(name('a')), false);
      assert.deepEqual(await files.land('a-00000001', name('a')), { path: `${cwd}/${name('a')}` });
      assert.deepEqual(await files.land('a-00000001', name('folder')), { path: `${cwd}/${name('folder')}` });
      assert.equal(await files.holds(name('a')), true);
      assert.equal(read(`${cwd}/${name('folder')}/in`), 'x');
      for (const taken of ['a', 'folder']) {
        file(`${got('a-00000001')}/${name(taken)}`);
        assert.equal(await files.land('a-00000001', name(taken)), 'there');
      }
      await files.drop('a-00000001');
      assert.equal(await files.waited('a-00000001'), false);
      assert.deepEqual(await files.abandoned(), []);
    } finally {
      for (const taken of ['a', 'folder']) make().gone(`${cwd}/${name(taken)}`);
    }
  });
  test(`${side} files: what arrived under a name in another form of Unicode lands under the composed one`, async () => {
    const { files, file, got, cwd, read, gone } = make();
    const composed = `mr-taken-${process.pid}-${side}-zó`.normalize('NFC');
    try {
      await files.landing('a-00000001');
      file(`${got('a-00000001')}/${composed.normalize('NFD')}`);
      assert.deepEqual(await files.land('a-00000001', composed), { path: `${cwd}/${composed}` });
      assert.equal(read(`${cwd}/${composed}`), 'x');
    } finally {
      gone(`${cwd}/${composed}`);
    }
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
    got: (id) => `/home/dev/.oma/mail-room/data/take/${id}/got`,
    cwd: '/home/dev',
    read: (path) => disk.get(path),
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
    got: (id) => join(all, 'root', 'data', 'take', id, 'got'),
    // The names are relative to where the tests run.
    cwd: process.cwd(),
    read: (path) => text(path),
  };
});
ofTaking('simulated', () => {
  const disk: Disk = new Map();
  const calendar = makeCalendar(makePace(), 0);
  return {
    files: simulatedFiles(disk, new Map(), calendar.start({ offset: 0, asleep: false }), '/home/dev/.oma/mail-room'),
    folder: '/home/dev/work',
    file: (path) => write(disk, path, 'x'),
    point: (path, to) => write(disk, path, { link: to }),
    gone: (path) => remove(disk, path),
    got: (id) => `/home/dev/.oma/mail-room/data/take/${id}/got`,
    cwd: '/home/dev',
    read: (path) => disk.get(path),
  };
});
ofTaking('real', () => {
  // A Mac's temporary folder lies behind a link, and `find` follows links.
  const all = realpathSync(temporary());
  return {
    files: diskFiles(join(all, 'root')),
    folder: join(all, 'work'),
    file: (path) => void put(path, 'x'),
    point: (path, to) => link(to, path),
    gone: (path) => discard(path),
    got: (id) => join(all, 'root', 'data', 'take', id, 'got'),
    // The names are relative to where the tests run.
    cwd: process.cwd(),
    read: (path) => text(path),
  };
});
test('real files: a copy from another disk that fails leaves nothing in the agent\'s folder', async () => {
  const all = realpathSync(temporary());
  const files = diskFiles(join(all, 'root'), {
    rename() {
      throw Object.assign(new Error('another disk'), { code: 'EXDEV' });
    },
    copy(_from, to) {
      put(join(to, 'half'), 'x');
      throw new Error('the disk is full');
    },
  });
  const name = `mr-taken-${process.pid}-full`;
  await files.landing('a-00000001');
  put(join(all, 'root', 'data', 'take', 'a-00000001', 'got', name, 'in'), 'x');
  try {
    const said = await files.land('a-00000001', name);
    assert.match(typeof said === 'object' && 'problem' in said ? said.problem : '', /the disk is full/);
    assert.deepEqual(readdirSync(process.cwd()).filter((one) => one.startsWith('.mailroom-taking-')), []);
  } finally {
    discard(join(process.cwd(), '.mailroom-taking-a-00000001'));
  }
});
