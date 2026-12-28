import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { place, strip } from '../src/box.ts';
import { plainName } from '../src/common.ts';
import { temporary } from './stand-in.ts';

test('refuses names that are not one plain name', () => {
  for (const name of ['', '.', '..', '.ssh', 'a/b', '/etc', 'a\nb', 'For agents', 'for AGENTS', 'x'.repeat(201)])
    assert.equal(plainName(name), false, name);
  assert.ok(plainName('report 2.pdf'));
});

test('a name that is taken gets a number, and nothing is written over', () => {
  const all = temporary();
  const box = join(all, 'box');
  const give = (text: string) => {
    writeFileSync(join(all, 'item'), text);
    return place(join(all, 'item'), box, 'a.txt');
  };
  assert.equal(give('one'), join(box, 'a.txt'));
  writeFileSync(join(all, 'item2'), 'two');
  assert.equal(place(join(all, 'item2'), box, 'a.txt'), join(box, 'a-2.txt'));
  assert.equal(readFileSync(join(box, 'a.txt'), 'utf8'), 'one');

  mkdirSync(join(box, 'empty'));
  mkdirSync(join(all, 'folder'));
  assert.equal(place(join(all, 'folder'), box, 'empty'), join(box, 'empty-2'));
});

test('no symbolic link stays in what came in, and none is followed', () => {
  const all = temporary();
  const folder = join(all, 'folder');
  mkdirSync(join(folder, 'in'), { recursive: true });
  writeFileSync(join(all, 'outside'), 'kept');
  symlinkSync(join(all, 'outside'), join(folder, 'in', 'file'));
  symlinkSync(all, join(folder, 'up'));
  assert.equal(strip(folder), 2);
  assert.deepEqual(readdirSync(folder, { recursive: true }), ['in']);
  assert.ok(lstatSync(join(all, 'outside')));
});
