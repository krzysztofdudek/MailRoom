import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { standInSsh, temporary } from './stand-in.ts';

const mailroom = join(import.meta.dirname, '..', 'bin', 'mailroom');
const all = temporary();
const host = join(all, 'host');
const desk = join(all, 'desk');
const opened = join(all, 'opened');
const running: ReturnType<typeof spawn>[] = [];
after(() => running.forEach((c) => c.kill()));

const opener = join(all, 'opener');
writeFileSync(opener, `#!/bin/sh\nprintf '%s\\n' "$1" >> '${opened}'\n`);
chmodSync(opener, 0o755);
mkdirSync(join(desk, 'config'), { recursive: true });
writeFileSync(
  join(desk, 'config', 'laptop.json'),
  JSON.stringify({ hosts: [{ name: 'Attic', ssh: 'attic', command: `MAILROOM_HOME='${host}' '${mailroom}'` }] }),
);

const env = { ...process.env, MAILROOM_HOME: host };
const onDesk = () => spawnSync(mailroom, ['status'], { env: { ...env, MAILROOM_HOME: desk }, encoding: 'utf8' });
const onHost = (...args: string[]) => spawnSync(mailroom, args, { env, encoding: 'utf8' });
const until = async (done: () => boolean) => {
  for (let i = 0; i < 100 && !done(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(done());
};

test('a request waits for the laptop and goes when it is back', async () => {
  const asked = onHost('open', 'https://example.org/?code=secret');
  assert.equal(asked.status, 0);
  assert.match(asked.stdout, /not connected.*waits[\s\S]*https:\/\/example\.org/);
  const requests = join(host, 'data', 'requests');
  const [file] = readdirSync(requests);
  assert.equal(statSync(join(requests, file)).mode & 0o777, 0o600);
  assert.equal(statSync(requests).mode & 0o777, 0o700);
  assert.match(onHost('status').stdout, /open a page at example\.org/);
  assert.doesNotMatch(onHost('status').stdout, /secret/);

  assert.equal(onHost('status').status, 0);
  assert.equal(onDesk().status, 1);
  assert.match(onDesk().stdout + onDesk().stderr, /not running/);

  running.push(
    spawn(mailroom, ['laptop'], {
      env: { ...process.env, MAILROOM_HOME: desk, MAILROOM_SSH: standInSsh(all), MAILROOM_OPENER: opener },
      stdio: 'ignore',
    }),
  );
  await until(() => existsSync(opened) && !readdirSync(requests).length);
  assert.equal(readFileSync(opened, 'utf8'), 'https://example.org/?code=secret\n');

  const now = onHost('open', 'https://example.org/now');
  assert.equal(now.status, 0);
  assert.match(now.stdout, /Opened in the browser/);
  await until(() => onDesk().status === 0);
});

test('a second listen replaces the first', async () => {
  const start = () => {
    const child = spawn(mailroom, ['listen'], { env: { ...env, MAILROOM_HOME: join(all, 'two') } });
    running.push(child);
    return new Promise<typeof child>((done) => child.stdout.once('data', () => done(child)));
  };
  const first = await start();
  const gone = new Promise((done) => first.once('exit', done));
  const second = await start();
  await gone;
  assert.equal(second.exitCode, null);
});
