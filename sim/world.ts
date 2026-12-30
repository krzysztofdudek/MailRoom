/**
 * Desk, Attic and Cellar in one process, with nothing real behind them. The code of Mail Room in it is the real one.
 * Every move is a line of text, so a test, a person and an agent move the world the same way, and the journal is
 * the list of those lines.
 */
import { command, makeHost, makeLaptop } from '../src/app.ts';
import { OPEN_LASTS, what } from '../src/domain/talk.ts';
import { makePace, settled } from './pace.ts';
import { simulatedBox } from './ports/box.ts';
import { simulatedBrowser } from './ports/browser.ts';
import type { Screen } from './ports/browser.ts';
import { makeCalendar } from './ports/clock.ts';
import type { Computer, Program } from './ports/clock.ts';
import { follow, remove, simulatedFiles, under, write } from './ports/files.ts';
import type { Disk } from './ports/files.ts';
import { simulatedFinished } from './ports/finished.ts';
import { simulatedHosts } from './ports/hosts.ts';
import type { Wire } from './ports/hosts.ts';
import { simulatedListeners } from './ports/listeners.ts';
import type { Ports } from './ports/listeners.ts';
import { emptyMail, simulatedMailbox } from './ports/mailbox.ts';
import { simulatedPrograms } from './ports/programs.ts';
import { simulatedNetwork } from './ports/network.ts';
import type { Tailscale } from './ports/network.ts';
import { simulatedPages } from './ports/pages.ts';
import { simulatedService } from './ports/service.ts';
import type { Kept } from './ports/service.ts';
import { simulatedSettings } from './ports/settings.ts';

export const MOVES = `Attic$ mailroom <arguments>      an agent types a command (also Cellar$ and Desk$)
Attic$ mailroom-open <url>       a tool opens a page, as through BROWSER or xdg-open
tool Attic 5000                  a tool there starts a sign-in that returns to port 5000
program Attic 8080               a program there listens on a port       stop Attic 8080
file Attic report.pdf            a file appears in the agent's folder    remove Attic report.pdf
link Attic short report.pdf      a symbolic link there
marta signs-in                   Marta signs in on the newest page of her browser
container Attic 172.17.0.2:8080  a page answers at another address that Attic can reach
tailscale Attic on|refuses|down|off   Attic has Tailscale, may not use it, cannot ask it, or has none
tailscale Attic serves 8080 <to> somebody else shares a port there        tailscale Attic shows
marta opens <link>               Marta opens a link in her browser
marta puts Attic a.txt [bytes]   Marta puts a file into the folder for agents of Attic      marta links Attic <name> <path>
ls Attic                         what the agent's folder there holds          interrupt Attic  its commands are stopped
look                             Marta's box and browser, and who is signed in
desk sleeps | wakes              desk takes 5000 | frees 5000            desk browser breaks | works | desk damages record
cut Attic | allow Attic          the connection breaks, and may be made again
restart Attic | restart service | stop service | end service
machine Attic                    Attic is a machine that a connection would start, and Desk has a look for it
stop Attic | start Attic         Marta stops a host, and starts it again
stopping Attic                   it is about to stop: its connection is gone, and a look still says that it runs
looking Attic works | hangs | misses   what the look for it does; misses: its program is not there
uninstall Attic | install Attic  Mail Room there                          rsync Attic goes | comes
clock 10m                        time passes (s, m, h)
hold <operation> | release <operation>
  operations: mailbox.post files.offer mailbox.answer hosts.forward browser.open box.stage hosts.look hosts.fetch box.place finished.read finished.write box.lies mailbox.show pages.answers network.shared network.share hosts.deliver files.land`;

const HOME = '/home/dev';
const ROOT = `${HOME}/.oma/mail-room`;
const BOX = '/home/you/Box';
const START = Date.UTC(2030, 0, 7, 9);
const SETTINGS = JSON.stringify({ hosts: [{ name: 'Attic', ssh: 'attic' }, { name: 'Cellar', ssh: 'cellar' }], box: '~/Box' });

export type Run = { line: string; done: boolean; code?: number; text?: string; told: boolean };
type Tool = { host: string; port: number; url: string; signedIn: boolean };

function machine(name: string, computer: Computer) {
  return {
    name,
    computer,
    disk: new Map() as Disk,
    ports: new Map() as Ports,
    mail: emptyMail(),
    offers: new Map<string, string>(),
    installed: new Set(['rsync']),
    mailroom: true,
    cut: false,
    power: 'on' as 'on' | 'stopping' | 'off',
    /** Whether a connection would start it. */
    startable: false,
    looking: 'works' as 'works' | 'hangs' | 'misses',
    programs: new Set<Program & { listens?: boolean }>(),
    others: new Set<string>(),
    landings: new Map<string, Program>(),
    tailscale: { state: 'off', name: `${name.toLowerCase()}.example.ts.net`, serves: new Map() } as Tailscale,
  };
}

export function openWorld() {
  const pace = makePace();
  const calendar = makeCalendar(pace, START);
  const desk = machine('Desk', { offset: 0, asleep: false });
  // The clocks of the three need not agree.
  const attic = machine('Attic', { offset: 3 * 60_000, asleep: false });
  const cellar = machine('Cellar', { offset: -2 * 3600_000, asleep: false });
  const hosts = [attic, cellar];
  const screen: Screen = { tabs: [] };
  const kept: Kept = { lines: [], faults: [] };
  const finished = { done: {}, damaged: false };
  const settings = { text: SETTINGS as string | undefined };
  const wire: Wire = {
    remote: (ssh) => {
      const host = hosts.find((h) => h.name.toLowerCase() === ssh);
      return host && {
        disk: host.disk,
        offers: host.offers,
        down() {
          if (host.power !== 'on') {
            if (!host.startable) return { problem: 'Operation timed out', absent: false };
            host.power = 'on';
            startedByMailRoom.push(host.name);
          }
          return host.cut ? { problem: 'Connection refused', absent: false }
          : host.mailroom ? undefined
          : { problem: 'No such file or directory', absent: true };
        },
        listen(line) {
          const program = Object.assign(start(host), { listens: true });
          void makeHost(hostPorts(host, program)).listen(line).catch(fault);
          return () => {};
        },
      };
    },
    disk: desk.disk,
    ports: desk.ports,
    open: new Map(),
    look(ssh) {
      const host = hosts.find((h) => h.name.toLowerCase() === ssh);
      if (host?.looking === 'hangs') return 'hangs';
      if (host?.looking === 'misses') return { problem: 'is-running: not found' };
      return host && host.power !== 'off' ? 'running' : 'stopped';
    },
    reaching: new Map(),
    stir: calendar.stir,
    heard: (host, from, message) => void said.push({ host, from, message }),
  };
  /** Every line that crossed, for tests. */
  const said: { host: string; from: string; message: any }[] = [];
  const runs: Run[] = [];
  const tools: Tool[] = [];
  const journal: string[] = [];
  const asked = new Map<string, number>();
  const forwardedAt = new Map<number, number>();
  const seen = new Map<string, unknown>();
  const startedByMailRoom: string[] = [];
  let serviceStops = 0;
  let service: Program;
  let stopService: (() => Promise<void>) | undefined;
  let openedAt = START;

  const fault = (error: unknown) => void kept.faults.push(String((error as Error)?.stack ?? error));

  function start(on: ReturnType<typeof machine>) {
    const program = calendar.start(on.computer);
    on.programs.add(program);
    return program;
  }

  function hostPorts(on: ReturnType<typeof machine>, program: Program) {
    return {
      system: 'linux',
      clock: calendar.clock(program),
      mailbox: simulatedMailbox(on.mail, program, calendar.stir, ROOT),
      files: simulatedFiles(on.disk, on.offers, program, ROOT, on.landings),
      listeners: simulatedListeners(on.ports),
      programs: simulatedPrograms(on.installed),
      pages: simulatedPages((url) => answering(on, url), program),
      network: simulatedNetwork(on.tailscale, program),
      settings: simulatedSettings(on === desk ? settings : {}),
    };
  }

  /** What a request from `on` to this address reaches. */
  function answering(on: ReturnType<typeof machine>, address: string): string | undefined {
    const url = new URL(address);
    const port = Number(url.port);
    if (url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]')
      return on.ports.has(port) ? `port ${port}` : undefined;
    if (url.hostname === on.tailscale.name) {
      const to = on.tailscale.serves.get(port);
      return to === undefined ? undefined : answering(on, to);
    }
    return on.others.has(url.host) ? url.host : undefined;
  }

  /** Marta's browser: `*.localhost` is Desk itself, and what answers on a port there is what is forwarded to it. */
  function visit(address: string): string {
    const url = URL.parse(address);
    if (!url) return 'That is no link.';
    const tailnet = hosts.find((h) => h.tailscale.name === url.hostname);
    const forward = url.hostname.endsWith('.localhost') ? desk.ports.get(Number(url.port)) : undefined;
    const host = tailnet ?? hosts.find((h) => h.name.toLowerCase() === forward?.forwardOf);
    const reached = host && answering(host, tailnet ? address : `http://${forward!.to}`);
    return reached ? `The page of ${host!.name}, from ${reached}.` : `The browser cannot reach ${address}`;
  }

  function laptopPorts(program: Program) {
    const clock = calendar.clock(program);
    return {
      system: 'linux',
      home: '/home/you',
      clock,
      settings: simulatedSettings(settings),
      hosts: simulatedHosts(wire, program, clock),
      browser: simulatedBrowser(screen, program),
      box: simulatedBox(desk.disk, program),
      finished: simulatedFinished(finished, program),
      listeners: simulatedListeners(desk.ports),
      service: simulatedService(kept, program, clock.now),
      programs: simulatedPrograms(desk.installed),
    };
  }

  function startService() {
    service = start(desk);
    stopService = undefined;
    void makeLaptop(laptopPorts(service))
      .serve()
      .then((running) => {
        if ('stop' in running) stopService = running.stop;
      })
      .catch(fault);
  }

  function kill(on: ReturnType<typeof machine>, program: Program) {
    calendar.kill(program);
    on.programs.delete(program);
  }

  /** As when it is killed: it has no time for a word. */
  function endService() {
    serviceStops++;
    kill(desk, service);
    for (const gone of [...wire.open.values()]) gone({ problem: 'the service ended', absent: false });
    wire.reaching!.clear();
  }

  function restartService() {
    endService();
    startService();
  }

  /** All that runs on it ends, and its connection. */
  function halt(host: ReturnType<typeof machine>) {
    for (const program of host.programs) kill(host, program);
    wire.open.get(host.name.toLowerCase())?.({ problem: 'Connection reset by peer', absent: false });
    host.ports.clear();
    for (const run of runs) if (!run.done && run.line.startsWith(`${host.name}$`)) Object.assign(run, { done: true, told: true, text: 'killed' });
  }

  function type(host: ReturnType<typeof machine>, args: string[], line: string): Run {
    const run: Run = { line, done: false, told: false };
    runs.push(run);
    const program = start(host);
    if ((args[0] === 'open' || args[0] === 'open-for-tool') && args[1]) {
      asked.set(args[1], (asked.get(args[1]) ?? 0) + 1);
      openedAt = calendar.now();
    }
    command(hostPorts(host, program), laptopPorts(program), args).then(({ code, text }) => Object.assign(run, { done: true, code, text }), fault);
    return run;
  }

  function signIn(): string {
    const href = screen.tabs.findLast((tab) => tab.includes('redirect_uri'));
    if (!href) return 'No sign-in page is open.';
    const url = new URL(href);
    const back = URL.parse(url.searchParams.get('redirect_uri') ?? '');
    const port = Number(back?.port);
    const forward = desk.ports.get(port);
    const host = hosts.find((h) => h.name.toLowerCase() === forward?.forwardOf);
    if (!host?.ports.has(port)) return `The browser cannot reach localhost:${port}: nothing answers there.`;
    const tool = tools.find((t) => t.host === host.name && t.port === port && !t.signedIn);
    if (!tool) return `localhost:${port} answers, and no tool waits for this sign-in.`;
    tool.signedIn = true;
    host.ports.delete(port);
    calendar.stir();
    return `Signed in. The tool on ${host.name} has what it waited for.`;
  }

  const listing = () =>
    [...desk.disk.keys()].filter((path) => path.startsWith(`${BOX}/`) && !path.startsWith(`${BOX}/.`) && typeof desk.disk.get(path) === 'string').sort();

  function look() {
    return [
      `box: ${listing().map((p) => p.slice(BOX.length + 1)).join(', ') || 'empty'}`,
      `browser: ${screen.tabs.join(' | ') || 'no page'}`,
      `forwarded: ${[...desk.ports].filter(([, p]) => p.forwardOf).map(([port, p]) => `${port} from ${p.forwardOf}`).join(', ') || 'nothing'}`,
      ...tools.map((t) => `tool on ${t.host}, port ${t.port}: ${t.signedIn ? 'signed in' : 'waits'}`),
    ].join('\n');
  }

  async function move(line: string): Promise<string> {
    const words = [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
    const [verb, one, two, three] = words;
    const host = (name = '') => {
      const found = [desk, ...hosts].find((m) => m.name.toLowerCase() === name.toLowerCase());
      if (!found) throw new Error(`there is no computer "${name}"`);
      return found;
    };
    if (verb?.endsWith('$') && (one === 'mailroom' || one === 'mailroom-open')) {
      if (host(verb.slice(0, -1)).power !== 'on') throw new Error(`${verb.slice(0, -1)} does not run`);
      const args = one === 'mailroom' ? words.slice(2) : ['open-for-tool', ...words.slice(2)];
      const run = type(host(verb.slice(0, -1)), args, line);
      await settled();
      if (!run.done) return 'still running';
      run.told = true;
      return run.text!;
    }
    switch (verb) {
      case 'tool': {
        const port = Number(two);
        const url = `https://id.example/authorize?redirect_uri=${encodeURIComponent(`http://localhost:${port}/back`)}&state=${tools.length + 1}`;
        host(one).ports.set(port, { by: 'tool' });
        tools.push({ host: host(one).name, port, url, signedIn: false });
        calendar.stir();
        return move(`${host(one).name}$ mailroom open ${url}`);
      }
      case 'program':
        host(one).ports.set(Number(two), { by: 'program' });
        break;
      case 'end':
        endService();
        break;
      case 'stop':
        if (one === 'service') {
          await stopService?.();
          if (calendar.timersOf(service)) kept.faults.push('the service has stopped and left a timer');
          endService();
          break;
        }
        if (two === undefined) {
          halt(host(one));
          host(one).power = 'off';
          break;
        }
        host(one).ports.delete(Number(two));
        break;
      case 'stopping':
        halt(host(one));
        host(one).power = 'stopping';
        break;
      case 'start':
        host(one).power = 'on';
        break;
      case 'machine': {
        const raw = JSON.parse(settings.text!);
        const ssh = host(one).name.toLowerCase();
        raw.hosts.find((h: any) => h.ssh === ssh).look = `is-running ${ssh}`;
        settings.text = JSON.stringify(raw);
        host(one).startable = true;
        restartService();
        break;
      }
      case 'looking':
        if (two !== 'works' && two !== 'hangs' && two !== 'misses') throw new Error(`a look cannot "${two}"`);
        host(one).looking = two;
        break;
      case 'file':
        write(host(one).disk, `${HOME}/${two}`, `${host(one).name}:${two}`);
        break;
      case 'link':
        write(host(one).disk, `${HOME}/${two}`, { link: `${HOME}/${three}` });
        break;
      case 'remove':
        remove(host(one).disk, `${HOME}/${two}`);
        break;
      case 'ls':
        return under(host(one).disk, HOME)
          .filter((path) => typeof host(one).disk.get(path) === 'string')
          .map((path) => path.slice(HOME.length + 1))
          .sort()
          .join('\n');
      case 'interrupt':
        for (const program of host(one).programs) if (!program.listens) kill(host(one), program);
        for (const run of runs) if (!run.done && run.line.startsWith(`${host(one).name}$`)) Object.assign(run, { done: true, told: true, text: 'killed' });
        break;
      case 'container':
        host(one).others.add(two);
        break;
      case 'tailscale': {
        const tailscale = host(one).tailscale;
        if (two === 'shows') return [...tailscale.serves].map(([port, to]) => `${port} -> ${to}`).join(', ') || 'nothing';
        if (two === 'serves') tailscale.serves.set(Number(three), words[4]);
        else if (two === 'on' || two === 'refuses' || two === 'down' || two === 'off') tailscale.state = two;
        else throw new Error(`Tailscale cannot "${two}"`);
        break;
      }
      case 'marta':
        if (one === 'opens') return visit(two);
        if (one === 'puts' || one === 'links') {
          const path = `${BOX}/${host(two).name}/For agents/${three}`;
          const content = `marta:${host(two).name}:${three}`;
          write(desk.disk, path, one === 'links' ? { link: words[4] } : words[4] ? content.padEnd(Number(words[4]), '.') : content);
          break;
        }
        if (one === 'signs-in') {
          const result = signIn();
          await settled();
          return result;
        }
        throw new Error(`Marta cannot "${one}"`);
      case 'look':
        return look();
      case 'desk':
        if (one === 'sleeps') desk.computer.asleep = true;
        else if (one === 'wakes') await calendar.wake(desk.computer);
        else if (one === 'takes') desk.ports.set(Number(two), { by: 'program' });
        else if (one === 'frees') desk.ports.delete(Number(two));
        else if (one === 'browser') screen.broken = two === 'breaks';
        else if (one === 'damages' && two === 'record') finished.damaged = true;
        else throw new Error(`Desk cannot "${one}"`);
        break;
      case 'cut':
        host(one).cut = true;
        wire.open.get(one.toLowerCase())?.({ problem: 'Connection refused', absent: false });
        break;
      case 'allow':
        host(one).cut = false;
        break;
      case 'restart':
        if (one === 'service') restartService();
        else {
          halt(host(one));
          host(one).power = 'on';
        }
        break;
      case 'uninstall':
        host(one).mailroom = false;
        wire.open.get(one.toLowerCase())?.({ problem: 'the connection ended', absent: false });
        break;
      case 'install':
        host(one).mailroom = true;
        break;
      case 'rsync':
        if (two === 'goes') host(one).installed.delete('rsync');
        else host(one).installed.add('rsync');
        break;
      case 'clock': {
        const units = { s: 1000, m: 60_000, h: 3600_000 };
        const amount = /^(\d+)([smh])$/.exec(one ?? '');
        if (!amount) throw new Error('clock takes a time such as 30s, 10m or 2h');
        await calendar.advance(Number(amount[1]) * units[amount[2] as keyof typeof units]);
        break;
      }
      case 'hold':
        pace.hold(one);
        break;
      case 'release':
        pace.release(one);
        break;
      default:
        throw new Error(`no move "${line}". The moves:\n${MOVES}`);
    }
    calendar.stir();
    await settled();
    return '';
  }

  /** What must hold after every move. It never asks the code it judges. */
  function broken(): string[] {
    const out = [...kept.faults];
    for (const name of startedByMailRoom) out.push(`${name} was stopped, and Mail Room started it`);
    for (const [ssh, count] of wire.reaching!) if (count > 1) out.push(`${ssh} has ${count} looks and connections at once`);
    for (const [url, times] of asked) {
      const opened = screen.tabs.filter((tab) => tab === new URL(url, 'http://invalid.invalid').href).length;
      if (opened > times + serviceStops) out.push(`opened ${opened} times for ${times} requests: ${url}`);
    }
    for (const [port, entry] of desk.ports) {
      if (!entry.forwardOf) continue;
      if (!forwardedAt.has(port)) forwardedAt.set(port, calendar.now());
      if (desk.computer.asleep) continue;
      const host = hosts.find((h) => h.name.toLowerCase() === entry.forwardOf)!;
      // Between an end of a show and the laptop hearing of it, the forward may still stand.
      const held = ['mailbox.post', 'hosts.forward'].some((operation) => pace.stands(operation));
      const shown = host.mail.shown.has(port);
      if (!wire.open.has(entry.forwardOf)) out.push(`port ${port} is forwarded without a connection`);
      else if (!shown && !held && !pace.stands('browser.open') && !host.ports.has(port)) out.push(`port ${port} stays forwarded though nothing listens on ${host.name}`);
      if (shown) forwardedAt.set(port, calendar.now());
      else if (!held && calendar.now() - Math.max(openedAt, forwardedAt.get(port)!) > OPEN_LASTS + 5000) out.push(`port ${port} is forwarded longer than 10 minutes`);
    }
    for (const port of forwardedAt.keys()) if (!desk.ports.get(port)?.forwardOf) forwardedAt.delete(port);
    for (const path of listing()) {
      const [owner, inside] = path.slice(BOX.length + 1).split('/');
      const from = inside === 'For agents' ? `marta:${owner}:` : `${owner}:`;
      if (!String(desk.disk.get(path)).startsWith(from)) out.push(`${path} did not come from ${owner}`);
    }
    for (const [path, content] of seen) if (desk.disk.get(path) !== content) out.push(`${path} of Marta's is gone or written over`);
    for (const path of listing()) seen.set(path, desk.disk.get(path));
    for (const host of hosts)
      for (const [path, content] of host.disk)
        if (typeof content === 'string' && content.startsWith('marta:') && !content.startsWith(`marta:${host.name}:`))
          out.push(`${host.name} holds ${path}, which lay for another host`);
    for (const host of hosts)
      for (const id of host.mail.posted)
        if (!host.mail.requests.has(id) && !host.mail.answers.has(id) && !host.mail.taken.has(id)) out.push(`the request ${id} of ${host.name} is lost`);
    return out;
  }

  async function act(line: string): Promise<string> {
    journal.push(line);
    const own = await move(line);
    const later = runs.filter((run) => run.done && !run.told).map((run) => ((run.told = true), `${run.line} finished:\n${run.text}`));
    const wrong = broken();
    if (wrong.length) throw new Error(`after "${line}": ${wrong.join('; ')}\njournal:\n${journal.join('\n')}`);
    return [own, ...later].filter(Boolean).join('\n');
  }

  startService();

  return {
    do: act,
    async play(moves: string[]) {
      const out: string[] = [];
      for (const line of moves) out.push(await act(line));
      return out;
    },
    ready: settled,
    reached: async (operation: string) => {
      await pace.reached(operation);
      await settled();
    },
    journal,
    said,
    runs,
    tools,
    screen,
    log: kept.lines,
    settings,
    /** The names of what lies under a folder of Desk, hidden ones too. */
    onDesk: (folder: string) => under(desk.disk, folder).filter((path) => path !== folder).map((path) => path.slice(folder.length + 1)),
    read: (path: string) => desk.disk.get(path),
    readOn: (name: 'Attic', path: string) => hosts[0].disk.get(follow(hosts[0].disk, `${HOME}/${path}`) ?? ''),
    waiting: () =>
      hosts.flatMap((h) =>
        [...h.mail.requests.values()].map((r) => (r === 'damaged' ? r : r.kind === 'open' ? r.url : 'name' in r && r.name !== undefined ? r.name : what(r))),
      ),
    requests: () => hosts.map((h) => h.mail.requests.size).reduce((a, b) => a + b, 0),
  };
}

export type World = ReturnType<typeof openWorld>;
