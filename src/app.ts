import { agentHears } from './domain/agents.ts';
import { isLaptop } from './domain/laptop.ts';
import type { Line } from './ports/line.ts';
import { give } from './host/give.ts';
import { listen } from './host/listen.ts';
import { open } from './host/open.ts';
import { hostStatus } from './host/status.ts';
import { onLaptop, refuse } from './host/common.ts';
import type { HostPorts, Said } from './host/common.ts';
import { serve } from './laptop/serve.ts';
import type { LaptopPorts } from './laptop/serve.ts';
import { laptopStatus } from './laptop/status.ts';

export const USAGE = `Mail Room: a bridge from this computer to the person's laptop.
  mailroom open <url>           open a web page, or finish a sign-in, in the browser on the laptop
  mailroom give <path> [name]   put a file or a folder into the box on the laptop
  mailroom status               who is connected and what waits
  mailroom laptop               (on the laptop) keep the connection to the hosts
  mailroom listen               (on a host) started by the laptop over SSH`;

export const makeHost = (ports: HostPorts) => ({
  open: (address: string) => open(ports, address),
  give: (path: string, name?: string) => give(ports, path, name),
  listen: (line: Line) => listen(ports, line),
});

export const makeLaptop = (ports: LaptopPorts) => ({ serve: () => serve(ports) });

async function status(host: HostPorts, laptop: LaptopPorts): Promise<Said> {
  const said: string[] = [];
  const laptopSide = isLaptop(host.system, await host.settings.read());
  const problems: string[] = [];
  if (laptopSide) problems.push(...(await laptopStatus(laptop, said)));
  if (!laptopSide || (await host.mailbox.claimed())) {
    const problem = await hostStatus(host, said);
    if (problem) problems.push(problem);
  }
  if (!(await host.programs.has('rsync'))) problems.push('rsync is missing here, and "mailroom give" needs it. Install it.');
  return { code: problems.length ? 1 : 0, text: [...said, ...problems].join('\n') };
}

async function hook(host: HostPorts, program: string, event: string): Promise<Said> {
  const words = agentHears(program, event);
  if (!words) return refuse(`Mail Room knows no agent program "${program}".`);
  return { code: 0, text: (await onLaptop(host)) ? '' : words };
}

/** A command that answers and ends. `laptop` and `listen` run on, and are started by name. */
export async function command(host: HostPorts, laptop: LaptopPorts, [name, ...args]: string[]): Promise<Said> {
  if (!name || name === 'help' || [name, ...args].some((word) => word === '--help' || word === '-h')) return { code: 0, text: USAGE };
  if (name === 'open' && args.length === 1) return open(host, args[0]);
  if (name === 'give' && (args.length === 1 || args.length === 2)) return give(host, args[0], args[1]);
  if (name === 'hook' && args.length === 2) return hook(host, args[0], args[1]);
  if (name === 'status' && !args.length) return status(host, laptop);
  return { code: 1, text: `There is no "mailroom ${[name, ...args].join(' ')}".\n${USAGE}` };
}
