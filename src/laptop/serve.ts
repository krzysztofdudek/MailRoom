import { plainPath } from '../domain/names.ts';
import { EXAMPLE, readSettings } from '../domain/settings.ts';
import { BEAT_EVERY } from '../domain/talk.ts';
import { lastWords } from '../domain/words.ts';
import type { Hosts } from '../ports/hosts.ts';
import type { HostState } from '../ports/service.ts';
import type { SettingsFile } from '../ports/settings.ts';
import { requests } from './requests.ts';
import type { DeskPorts, Peer } from './requests.ts';

export type LaptopPorts = DeskPorts & { system: string; home: string; hosts: Hosts; settings: SettingsFile };

const TICK = 5000;
const LOOK_AGAIN = 15_000;
/** A machine that is just stopping may still say that it runs, so after a cut one look is not enough. */
const LOOKS_AFTER_CUT = 2;
const BETWEEN_THEM = 5000;

type Link = Peer & {
  connected: boolean;
  problem: string;
  absent?: string;
  wait: number;
  seen: HostState['seen'];
  /** How many looks in a row have to say that the host runs, and how many just did. */
  needed: number;
  running: number;
  looking: boolean;
  /** Takes back the look or the pause that comes before the next connection. */
  cancel?: () => void;
};

export async function serve(p: LaptopPorts): Promise<{ refused: string } | { names: string[]; stop(): Promise<void> }> {
  const file = await p.settings.read();
  const read = 'raw' in file ? readSettings(file.raw, p.home, p.system) : { refused: 'broken' in file ? file.broken : 'there is no such file' };
  if ('refused' in read) {
    await p.service.failed(lastWords(`cannot use its settings: ${read.refused}`));
    return { refused: `cannot use ${p.settings.path}: ${read.refused}. Write it like this:\n${EXAMPLE}` };
  }
  const unusable = await p.hosts.unusable(read.hosts);
  if (unusable) {
    await p.service.failed(lastWords(unusable));
    return { refused: unusable };
  }
  const running = await p.service.claim();
  if (running !== undefined) return { refused: `"mailroom laptop" already runs here (process ${running}). Stop it first.` };
  await p.box.clean(read.box);

  const desk = requests(p, read.box);
  const links: Link[] = read.hosts.map((host) => ({ host, connected: false, problem: '', wait: 1000, seen: undefined, needed: 1, running: 0, looking: false }));
  let ended = false;
  let reporting: Promise<void> = Promise.resolve();

  const report = () => {
    reporting = reporting
      .then(async () => {
        if (ended) return;
        await p.service.report(
          links.map((link) => ({
            name: link.host.name,
            connected: link.connected,
            problem: link.problem,
            absent: link.absent,
            seen: link.seen,
            ports: desk.ports(link),
            busy: desk.busy(link),
          })),
        );
      })
      .catch(p.service.fault);
  };

  /** The one way to a connection. */
  const reach = (link: Link) => {
    const { host } = link;
    if (!host.look) return connect(link);
    link.looking = true;
    link.cancel = p.hosts.look({ ...host, look: host.look }, (seen) => {
      link.looking = false;
      const before = link.seen;
      if (seen === 'running') {
        link.seen = undefined;
        if (before) report();
        if (++link.running >= link.needed) return connect(link);
        link.cancel = p.clock.after(BETWEEN_THEM, () => reach(link));
        return;
      }
      const words = (one: HostState['seen']) =>
        one && (one === 'stopped' ? 'not running. It is left off, and connected when it runs' : `cannot tell whether it runs: ${one.problem}`);
      if (words(seen) !== words(before)) p.service.log(`${host.name}: ${words(seen)}`);
      link.seen = seen;
      link.running = 0;
      link.problem = '';
      link.absent = undefined;
      link.wait = 1000;
      report();
      link.cancel = p.clock.after(LOOK_AGAIN, () => reach(link));
    });
  };

  const connect = (link: Link) => {
    link.cancel = undefined;
    const connection = p.hosts.open(link.host, {
      message(message) {
        if (link.connection !== connection) return;
        if (message.t === 'ready' && plainPath(message.data)) {
          link.data = message.data;
          link.connected = true;
          link.problem = '';
          link.absent = undefined;
          link.wait = 1000;
          connection.send({ t: 'hello', name: link.host.name });
          p.service.log(`${link.host.name}: connected`);
          void p.box.forAgents(read.box, link.host.name).catch((e) => {
            // The person finds the box as it is; the next take says what is wrong.
            p.service.log(`${link.host.name}: its folder for agents cannot be made (${(e as Error).message})`);
          });
          report();
        } else void desk.take(link, message).then(report);
      },
      gone({ problem, absent }) {
        if (link.connection !== connection) return;
        if (link.connected || link.problem !== problem) p.service.log(`${link.host.name}: not connected: ${problem}`);
        link.connected = false;
        link.problem = problem;
        link.absent = absent ? link.host.command : undefined;
        link.connection = undefined;
        link.data = undefined;
        desk.lost(link);
        if (ended) return;
        report();
        link.needed = LOOKS_AFTER_CUT;
        link.running = 0;
        link.cancel = p.clock.after(link.wait, () => reach(link));
        link.wait = Math.min(link.wait * 2, 15_000);
      },
    });
    link.connection = connection;
  };

  report();
  for (const link of links) reach(link);

  let last = p.clock.now();
  let beaten = 0;
  let retrying = false;
  let forget: () => void;
  const tick = () => {
    const now = p.clock.now();
    // A gap this long means the laptop slept: the old connection is likely dead, so start afresh.
    const slept = now - last > 30_000;
    last = now;
    if (slept) {
      for (const link of links) {
        link.connection?.close();
        // What was seen before the sleep says nothing now.
        link.running = 0;
        if (!link.looking) continue;
        link.cancel?.();
        reach(link);
      }
    } else if (now - beaten >= BEAT_EVERY) {
      beaten = now;
      for (const link of links) if (link.connected) link.connection?.send({ t: 'beat' });
    }
    report();
    if (!retrying) {
      retrying = true;
      void desk
        .again()
        .catch(p.service.fault)
        .finally(() => (retrying = false));
    }
    forget = p.clock.after(TICK, tick);
  };
  forget = p.clock.after(TICK, tick);

  return {
    names: read.hosts.map((h) => h.name),
    async stop() {
      ended = true;
      forget();
      for (const link of links) {
        link.cancel?.();
        link.connection?.close();
      }
      await reporting;
      await p.box.clean(read.box);
      await p.service.end();
    },
  };
}
