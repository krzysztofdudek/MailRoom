import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openWorld } from '../../sim/world.ts';
import { lastWords } from '../../src/domain/words.ts';

const NOT_RUNNING = /"mailroom laptop" is not running/;

const broken = async () => {
  const world = openWorld();
  await world.ready();
  const good = world.settings.text;
  world.settings.text = '{"hosts": []}';
  await world.do('restart service');
  return { world, mend: () => (world.settings.text = good) };
};

test('status says the last words of a service that refused to start, with the time', async () => {
  const { world, mend } = await broken();
  mend();
  await world.do('clock 90s');
  assert.match(
    await world.do('Desk$ mailroom status'),
    /\nNo host is connected because "mailroom laptop" is not running \(it last said, 90 s ago: cannot use its settings: it has no "hosts" list\): start it\.$/,
  );
});

test('a good start clears the last words, and a stop that was asked for leaves none', async () => {
  const { world, mend } = await broken();
  mend();
  await world.play(['restart service', 'end service']);
  const ended = await world.do('Desk$ mailroom status');
  assert.match(ended, NOT_RUNNING);
  assert.doesNotMatch(ended, /last said/);
  await world.play(['restart service', 'stop service']);
  const stopped = await world.do('Desk$ mailroom status');
  assert.match(stopped, NOT_RUNNING);
  assert.doesNotMatch(stopped, /last said/);
});

test('no address of a page and no name of a file stays in the last words', () => {
  for (const [said, kept] of [
    ["ENOTDIR: not a directory, scandir '/home/you/My Box/a.pdf'", 'ENOTDIR: not a directory, scandir …'],
    ['could not open https://id.example/a?code=secret here', 'could not open … here'],
    ['the path /home/you/My Things/mail room/cache/a.sock is too long for SSH', 'the path … is too long for SSH'],
    ['report.pdf is gone\n    at /home/you/x.ts:1', '… is gone'],
    ['"box" has to be a full path or start with "~/"', '"box" has to be a full path or start with "~/"'],
  ])
    assert.equal(lastWords(said), kept);
});
