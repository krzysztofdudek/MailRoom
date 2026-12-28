import assert from 'node:assert/strict';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { link, names, put, text } from '../driver/disk.ts';
import { installation, until } from '../driver/program.ts';

const made = installation();
after(() => made.end());

// The host's half runs here, and every Mac counts as the laptop.
const skip = process.platform !== 'linux' && 'the whole run needs a host, and only Linux can be one';
test('the shipped program: a request waits for the laptop, goes when it starts, and a folder arrives', { skip }, async () => {
  const asked = made.onHost('open', 'https://example.org/?code=secret');
  assert.equal(asked.code, 0, asked.text);
  assert.match(asked.text, /not connected.*waits[\s\S]*https:\/\/example\.org/);
  assert.match(made.onDesk('status').text, /not running/);

  made.startLaptop();
  await until('the page is opened', () => !!made.opened() && !names(join(made.host, 'data', 'requests')).length);
  assert.equal(made.opened(), 'https://example.org/?code=secret\n');

  const folder = join(made.all, 'report of today');
  put(join(folder, 'a b.txt'), 'hello');
  link(join(folder, 'a b.txt'), join(folder, 'link'));
  const given = made.onHost('give', folder);
  assert.equal(given.code, 0, given.text);
  assert.match(given.text, /Given/);
  assert.equal(text(join(made.all, 'box', 'Attic', 'report of today', 'link')), 'hello');
  assert.deepEqual(names(join(made.all, 'box')), ['Attic']);
  assert.match(made.sshCalls(), /^-F none .* mailroom rsync --server/m);
  const status = made.onDesk('status');
  assert.equal(status.code, 0, status.text);
});

test('the shipped program: a second listen replaces the first', async () => {
  const home = join(made.all, 'two');
  const first = await made.listen(home);
  const second = await made.listen(home);
  await first.ended;
  assert.equal(second.code(), null);
});

test('the shipped program: what ends the service by a fault is found by status, without a name of a file', { skip }, async () => {
  const { code, status } = await made.faulted();
  assert.equal(code, 1);
  assert.match(status, /is not running \(it last said, \d+ s ago: it ended by a fault: ENOTDIR[^/]*\): start it\./);
});
