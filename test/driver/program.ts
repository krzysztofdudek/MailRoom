import { spawn, spawnSync } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { put, text } from './disk.ts';
import { temporary } from './temporary.ts';

const mailroom = join(import.meta.dirname, '..', '..', 'bin', 'mailroom');

/** An `ssh` that runs the command here and records how it was called. Forwards are accepted and do nothing. */
const SSH = `#!/bin/sh
echo "$*" >> "$(dirname "$0")/ssh-calls"
while [ $# -gt 0 ]; do
  case $1 in
    -O) exit 0 ;;
    -o | -F | -L | -l | -S) shift 2 ;;
    --) shift; break ;;
    -*) shift ;;
    *) break ;;
  esac
done
shift
exec sh -c "$*"
`;

/** A host and a laptop side of the shipped program, both on this computer. */
export function installation() {
  const all = temporary();
  const host = join(all, 'host');
  const desk = join(all, 'desk');
  const running: ChildProcess[] = [];
  const ssh = put(join(all, 'ssh'), SSH, 0o755);
  const opener = put(join(all, 'opener'), `#!/bin/sh\nprintf '%s\\n' "$1" >> '${join(all, 'opened')}'\n`, 0o755);
  put(
    join(desk, 'config', 'laptop.json'),
    JSON.stringify({ box: join(all, 'box'), hosts: [{ name: 'Attic', ssh: 'attic', command: `MAILROOM_HOME='${host}' '${mailroom}'` }] }),
  );
  const run = (home: string, args: string[]) => {
    const done = spawnSync(mailroom, args, { env: { ...process.env, MAILROOM_HOME: home }, encoding: 'utf8' });
    return { code: done.status, text: `${done.stdout}${done.stderr}` };
  };
  return {
    all,
    host,
    onHost: (...args: string[]) => run(host, args),
    onDesk: (...args: string[]) => run(desk, args),
    startLaptop() {
      running.push(
        spawn(mailroom, ['laptop'], { env: { ...process.env, MAILROOM_HOME: desk, MAILROOM_SSH: ssh, MAILROOM_OPENER: opener }, stdio: 'ignore' }),
      );
    },
    /** A laptop of its own with a file where its box should be: how its service ended, and what status says then. */
    async faulted() {
      const own = join(all, 'faulted');
      const taken = put(join(all, 'taken'), '');
      put(join(own, 'config', 'laptop.json'), JSON.stringify({ box: taken, hosts: [{ name: 'Attic', ssh: 'attic' }] }));
      const child = spawn(mailroom, ['laptop'], { env: { ...process.env, MAILROOM_HOME: own, MAILROOM_SSH: ssh }, stdio: 'ignore' });
      running.push(child);
      const code = await new Promise<number | null>((done) => child.once('exit', done));
      return { code, status: run(own, ['status']).text };
    },
    opened: () => text(join(all, 'opened')),
    sshCalls: () => text(join(all, 'ssh-calls')) ?? '',
    /** Starts `listen` and resolves when it has said its first line. */
    async listen(home: string) {
      const child = spawn(mailroom, ['listen'], { env: { ...process.env, MAILROOM_HOME: home } });
      running.push(child);
      await new Promise((done) => child.stdout.once('data', done));
      return { ended: new Promise<number | null>((done) => child.once('exit', done)), code: () => child.exitCode };
    },
    async end() {
      await Promise.all(running.filter((c) => c.exitCode === null).map((c) => new Promise((done) => (c.once('exit', done), c.kill()))));
    },
  };
}

/** Looks until it is so: nothing announces what another program has done to a file. */
export async function until(what: string, done: () => boolean) {
  for (let looks = 0; looks < 2000; looks++) {
    if (done()) return;
    await new Promise((next) => setTimeout(next, 10));
  }
  throw new Error(`still not so after 20 s: ${what}`);
}
