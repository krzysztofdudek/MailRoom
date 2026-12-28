import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { simulatedBox } from '../../sim/ports/box.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { write } from '../../sim/ports/files.ts';
import type { Disk } from '../../sim/ports/files.ts';
import { folderBox } from '../../src/adapters/box/folder.ts';
import type { Box } from '../../src/ports/box.ts';
import { link, names, put, text } from '../driver/disk.ts';
import { temporary } from '../driver/temporary.ts';

type Side = {
  box: Box;
  root: string;
  /** Puts a file, or a link when `to` is given, as a fetch would. */
  arrive(path: string, content: string, to?: string): void;
  read(path: string): unknown;
  list(path: string): string[];
};

function contract(side: string, make: () => Side) {
  test(`${side} box: stages in a hidden folder inside the box, and a name that is taken gets a number`, async () => {
    const { box, root, arrive, read, list } = make();
    const give = async (content: string) => {
      const staging = await box.stage(root);
      assert.ok(staging.startsWith(`${root}/.`), staging);
      arrive(`${staging}/item`, content);
      const placed = await box.place(root, staging, 'Attic', 'a.txt');
      await box.discard(staging);
      return placed;
    };
    assert.deepEqual(await give('one'), { path: `${root}/Attic/a.txt`, left: 0 });
    assert.deepEqual(await give('two'), { path: `${root}/Attic/a-2.txt`, left: 0 });
    assert.equal(read(`${root}/Attic/a.txt`), 'one');
    assert.deepEqual(list(root), ['Attic']);
  });
  test(`${side} box: no symbolic link stays in what came in`, async () => {
    const { box, root, arrive, list } = make();
    const staging = await box.stage(root);
    arrive(`${staging}/item/in/kept`, 'kept');
    arrive(`${staging}/item/in/link`, '', '/etc');
    const { path, left } = await box.place(root, staging, 'Attic', 'folder');
    assert.equal(left, 1);
    assert.deepEqual(list(`${path}/in`), ['kept']);
  });
  test(`${side} box: cleaning takes away what was staged and nothing else`, async () => {
    const { box, root, arrive, list } = make();
    arrive(`${root}/.mailroom-incoming-old/item`, 'half');
    arrive(`${root}/Attic/mine`, 'mine');
    arrive(`${await box.stage(root)}/item`, 'half');
    await box.clean(root);
    assert.deepEqual(list(root), ['Attic']);
  });
}

contract('simulated', () => {
  const disk: Disk = new Map();
  const calendar = makeCalendar(makePace(), 0);
  const root = '/home/you/Box';
  return {
    box: simulatedBox(disk, calendar.start({ offset: 0, asleep: false })),
    root,
    arrive: (path, content, to) => write(disk, path, to ? { link: to } : content),
    read: (path) => disk.get(path),
    list: (path) => [...new Set([...disk.keys()].filter((p) => p.startsWith(`${path}/`)).map((p) => p.slice(path.length + 1).split('/')[0]))].sort(),
  };
});
contract('real', () => {
  const root = join(temporary(), 'Box');
  return {
    box: folderBox(),
    root,
    arrive: (path, content, to) => {
      if (!to) return void put(path, content);
      put(`${path}.beside`, '');
      link(to, path);
    },
    read: (path) => text(path),
    list: (path) => names(path).filter((n) => !n.endsWith('.beside')),
  };
});
