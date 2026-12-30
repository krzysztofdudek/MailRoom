import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { machineIn, vmIsThere } from '../../domain/orb.ts';
import { LOOK_LASTS } from '../../domain/settings.ts';
import type { Clock } from '../../ports/clock.ts';
import type { Hosts, Seen } from '../../ports/hosts.ts';
import { pathPrograms } from '../programs/path.ts';

/** What a look starts, and the folders where `orbctl` may lie. */
export type Looking = { shell: string; ps: string; folders: string[] };

type Ran = { code: number | null; out: string; complaint: string } | { problem: string };
type Run = (command: string, args: string[], unfinished?: (code: number | null) => boolean) => Promise<Ran>;

/** A shell ends so when it cannot start a program, or has none of that name. */
const CANNOT = [126, 127];

async function byLine(run: Run, shell: string, line: string): Promise<Seen> {
  // A program that the line leaves behind may hold its output open, so only the words of a failure are waited for.
  const ran = await run(shell, ['-c', line], (code) => CANNOT.includes(code!));
  if ('problem' in ran) return ran;
  if (CANNOT.includes(ran.code!)) return { problem: ran.complaint || `it ended with ${ran.code}` };
  return ran.code === 0 ? 'running' : 'stopped';
}

/** `orbctl` may start OrbStack, so nothing calls it before the processes say that OrbStack is there. */
async function byOrb(run: Run, { ps, folders }: Looking, machine: string | null): Promise<Seen> {
  const processes = await run(ps, ['-axww', '-o', 'command=']);
  if ('problem' in processes || processes.code !== 0 || !processes.out.trim()) return { problem: 'the list of processes cannot be read' };
  if (!vmIsThere(processes.out)) return 'stopped';

  let orbctl: string | undefined;
  for (const folder of folders) if (!orbctl && (await pathPrograms(folder).has('orbctl'))) orbctl = join(folder, 'orbctl');
  if (!orbctl) return { problem: 'orbctl: not found' };
  const status = await run(orbctl, ['status']);
  if ('problem' in status) return status;
  if (status.out.trim() !== 'Running') return 'stopped';

  let name = machine;
  if (name === null) {
    const main = await run(orbctl, ['default']);
    name = 'out' in main && main.code === 0 ? main.out.trim() : '';
    if (!/^\S+$/.test(name)) return { problem: 'orbctl names no default machine' };
  }
  const list = await run(orbctl, ['list']);
  if ('problem' in list) return list;
  if (list.code !== 0) return 'stopped';
  return machineIn(list.out, name) ?? { problem: `OrbStack has no machine "${name}"` };
}

export function looks(by: Looking, clock: Clock): Hosts['look'] {
  return ({ look }, seen) => {
    let over = false;
    let child: ChildProcess | undefined;
    const end = (what?: Seen) => {
      if (over) return;
      over = true;
      forget();
      if (child?.pid)
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          // The group is gone already.
        }
      if (what) seen(what);
    };
    const forget = clock.after(LOOK_LASTS, () => end('stopped'));

    const run: Run = (command, args, unfinished = () => true) =>
      new Promise((done) => {
        if (over) return;
        // A group of its own, so that what it starts can be ended with it.
        const mine = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
        child = mine;
        let out = '';
        let complaint = '';
        mine.stdout.setEncoding('utf8').on('data', (text: string) => (out += text));
        mine.stderr.setEncoding('utf8').on('data', (text: string) => (complaint = (complaint + text).slice(-500)));
        const finish = (ran: Ran) => {
          if (child === mine) child = undefined;
          mine.stdout.destroy();
          mine.stderr.destroy();
          done(ran);
        };
        const ended = (code: number | null) => finish({ code, out, complaint: complaint.trim().split('\n').pop()!.slice(0, 200) });
        mine
          .on('error', (e) => finish({ problem: e.message }))
          .on('exit', (code) => {
            if (!unfinished(code)) ended(code);
          })
          .on('close', ended);
      });
    void ('line' in look ? byLine(run, by.shell, look.line) : byOrb(run, by, look.orb)).then(end);
    return () => end();
  };
}
