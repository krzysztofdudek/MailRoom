import { execFileSync, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { link, put, text } from './disk.ts';
import { temporary } from './temporary.ts';

const root = join(import.meta.dirname, '..', '..');
const TOOLS = ['sh', 'uname', 'sed', 'grep', 'cat', 'cp', 'mv', 'rm', 'mkdir', 'chmod', 'dirname', 'readlink', 'id', 'mktemp', 'sleep', 'rsync'];

let found: string[][] | undefined;
const where = () =>
  (found ??= TOOLS.map((tool) => [tool, spawnSync('/bin/sh', ['-c', `command -v ${tool}`], { encoding: 'utf8' }).stdout.trim()]));

/** A made-up computer: a home of its own, only the tools the scripts need, and stand-ins for what starts services. */
export function computer(system = 'Linux') {
  const home = temporary();
  const tools = temporary();
  for (const [tool, path] of where()) if (path) link(path, join(tools, tool));
  link(process.execPath, join(tools, 'node'));
  const called = join(home, 'called');
  const standIn = (name: string, body: string) => put(join(home, 'stand-ins', name), `#!/bin/sh\n${body}\n`, 0o755);
  standIn('uname', `echo ${system}`);
  for (const name of ['systemctl', 'launchctl']) standIn(name, `echo "${name} $*" >>'${called}'`);
  const env = { HOME: home, PATH: `${join(home, 'stand-ins')}:${tools}`, MAILROOM_WAIT: '0' };
  return {
    home,
    standIn,
    without: (tool: string) => rmSync(join(tools, tool)),
    called: () => text(called) ?? '',
    run(script: string, args: string[], more: Record<string, string> = {}) {
      const done = spawnSync('sh', [join(root, script), ...args], { env: { ...env, ...more }, encoding: 'utf8' });
      return { code: done.status, out: done.stdout, err: done.stderr };
    },
    command: (path: string, args: string[]) => execFileSync(join(home, path), args, { env, encoding: 'utf8' }),
  };
}
