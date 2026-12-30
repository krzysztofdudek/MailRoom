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
/** What `orbctl status` says of an OrbStack that does not run. */
const NOT_RUNNING = ['Stopped', 'Stopping', 'Starting'];

async function byLine(run: Run, shell: string, line: string): Promise<Seen> {
  // A program that left the group may hold the output open, so only the words of a failure are waited for.
  const ran = await run(shell, ['-c', line], (code) => CANNOT.includes(code!));
  if ('problem' in ran) return ran;
  if (CANNOT.includes(ran.code!)) return { problem: ran.complaint || `it ended with ${ran.code}` };
  return ran.code === 0 ? 'running' : 'stopped';
}

/** Whether OrbStack's virtual machine is among the person's own processes. */
async function vmSeen(run: Run, ps: string): Promise<Seen> {
  const processes = await run(ps, ['-xww', '-o', 'command=']);
  if ('problem' in processes || processes.code !== 0 || !processes.out.trim()) return { problem: 'the list of processes cannot be read' };
  return vmIsThere(processes.out) ? 'running' : 'stopped';
}

/** Any call of `orbctl` may start OrbStack, so right before each one the processes have to say that it is there. */
export async function byOrb(run: Run, { ps, folders }: Looking, machine: string | null): Promise<Seen> {
  const first = await vmSeen(run, ps);
  if (first !== 'running') return first;
  let orbctl: string | undefined;
  for (const folder of folders) if (!orbctl && (await pathPrograms(folder).has('orbctl'))) orbctl = join(folder, 'orbctl');
  if (!orbctl) return { problem: 'orbctl: not found' };

  /** An OrbStack that quit meanwhile explains any failure. */
  const failed = async (problem: string): Promise<Seen> => ((await vmSeen(run, ps)) === 'stopped' ? 'stopped' : { problem });
  const wordsOf = (command: string, ran: Ran) => {
    if ('problem' in ran) return ran.problem;
    if (ran.complaint) return ran.complaint;
    if (ran.code === null) return `orbctl ${command} was ended by a signal`;
    const said = ran.out.trim().split('\n').pop()!.slice(0, 200);
    if (said) return `orbctl ${command} said "${said}"`;
    return ran.code ? `orbctl ${command} ended with ${ran.code}` : `orbctl ${command} gave no answer`;
  };

  const status = await run(orbctl, ['status']);
  const state = 'problem' in status || status.code === null ? '' : status.out.trim();
  if (NOT_RUNNING.includes(state)) return 'stopped';
  if (state !== 'Running') return failed(wordsOf('status', status));

  let name = machine;
  if (name === null) {
    const still = await vmSeen(run, ps);
    if (still !== 'running') return still;
    const main = await run(orbctl, ['default']);
    if ('problem' in main || main.code !== 0 || !/^\S+$/.test(main.out.trim())) return failed(wordsOf('default', main));
    name = main.out.trim();
  }
  const still = await vmSeen(run, ps);
  if (still !== 'running') return still;
  const list = await run(orbctl, ['list']);
  if ('problem' in list || list.code !== 0) return failed(wordsOf('list', list));
  return machineIn(list.out, name) ?? failed(`OrbStack has no machine "${name}"`);
}

/** Ends a program that leads a group of its own, and all it started. */
function endGroup(leader: ChildProcess) {
  if (!leader.pid) return;
  try {
    process.kill(-leader.pid, 'SIGKILL');
  } catch {
    // Nothing of the group is left.
  }
}

export function looks(by: Looking, clock: Clock): Hosts['look'] {
  return ({ look }, seen) => {
    let over = false;
    let child: ChildProcess | undefined;
    const end = (what?: Seen) => {
      if (over) return;
      over = true;
      forget();
      if (child) endGroup(child);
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
            endGroup(mine);
            if (!unfinished(code)) ended(code);
          })
          .on('close', ended);
      });
    void ('line' in look ? byLine(run, by.shell, look.line) : byOrb(run, by, look.orb)).then(end);
    return () => end();
  };
}
