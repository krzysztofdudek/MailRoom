import { spawn, execFile } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { checkAddress } from './address.ts';
import { BEAT_EVERY, OPEN_LASTS, alive, folder, isId, isPort, lines, paths, readJson, writeJson } from './common.ts';
import type { Answer } from './common.ts';
import { readConfig } from './config.ts';
import type { Config, Host } from './config.ts';
import { free } from './ports.ts';
import { laptopStatusFile } from './status.ts';

export type Deps = {
  free: (port: number) => Promise<boolean>;
  forward: (host: Host, port: number) => Promise<boolean>;
  cancel: (host: Host, port: number) => Promise<void>;
  openPage: (href: string) => Promise<boolean>;
  send: (host: Host, message: object) => void;
};

export class Desk {
  deps: Deps;
  doneFile: string;
  done: Record<string, Answer & { at: number }>;
  jobs = new Map<string, Promise<void>>();
  forwards = new Map<number, { host: Host; timer: NodeJS.Timeout }>();
  opening: Promise<unknown> = Promise.resolve();

  constructor(deps: Deps, doneFile: string) {
    this.deps = deps;
    this.doneFile = doneFile;
    this.done = readJson(doneFile) ?? {};
  }

  take(host: Host, message: any): Promise<void> {
    if (message.t === 'closed' && isPort(message.port) && this.forwards.get(message.port)?.host === host)
      return this.unforward(message.port);
    const request = message.t === 'request' ? message.request : undefined;
    if (!request || !isId(request.id) || request.kind !== 'open') return Promise.resolve();
    const key = `${host.name}/${request.id}`;
    const job = (this.jobs.get(key) ?? Promise.resolve())
      .then(async () => {
        let given: Answer | undefined = this.done[key];
        if (!given) {
          given = await this.open(host, request);
          if (!given) return;
          this.remember(key, given);
        }
        this.deps.send(host, { t: 'answer', id: request.id, ok: given.ok, text: given.text });
      })
      .catch((e) => console.error(`mailroom: ${host.name}: ${e.message}`))
      .finally(() => {
        if (this.jobs.get(key) === job) this.jobs.delete(key);
      });
    this.jobs.set(key, job);
    return job;
  }

  remember(key: string, given: Answer) {
    const old = Date.now() - 30 * 24 * 3600_000;
    this.done[key] = { ok: given.ok, text: given.text, at: Date.now() };
    for (const [k, v] of Object.entries(this.done)) if (v.at < old) delete this.done[k];
    writeJson(this.doneFile, this.done);
  }

  open(host: Host, request: any): Promise<Answer> {
    // One page at a time, so that two requests cannot both find the same port free.
    const turn = this.opening.then(() => this.openNow(host, request));
    this.opening = turn.catch(() => {});
    return turn;
  }

  async openNow(host: Host, request: any): Promise<Answer> {
    const no = (text: string): Answer => ({ ok: false, text: `Not opened on the person's laptop: ${text}` });
    const address = checkAddress(request.url);
    if ('refused' in address) return no(address.refused);
    if (Date.now() - request.created > OPEN_LASTS) return no('the request is older than 10 minutes. Start the sign-in again.');

    const added: number[] = [];
    const undo = async () => {
      for (const port of added) await this.unforward(port);
    };
    for (const port of address.ports) {
      const held = this.forwards.get(port);
      if (held?.host === host) {
        held.timer.refresh();
        continue;
      }
      const problem =
        held || !(await this.deps.free(port))
          ? `port ${port} is already in use on the laptop. Start the program or the sign-in again on another port.`
          : (await this.deps.forward(host, port))
            ? undefined
            : `port ${port} could not be forwarded to the laptop. Run this again.`;
      if (problem) {
        await undo();
        return no(problem);
      }
      const timer = setTimeout(() => this.unforward(port), OPEN_LASTS);
      timer.unref();
      this.forwards.set(port, { host, timer });
      added.push(port);
      this.deps.send(host, { t: 'watch', port });
    }

    if (!(await this.deps.openPage(address.href))) {
      await undo();
      return no('the laptop could not start a browser. Give the person the address below.');
    }
    const forwarded = address.ports.length
      ? ` Port ${address.ports.join(', ')} of this computer is forwarded to the laptop for as long as it listens, 10 minutes at most.`
      : '';
    return { ok: true, text: `Opened in the browser on the person's laptop.${forwarded}` };
  }

  async unforward(port: number) {
    const held = this.forwards.get(port);
    if (!held) return;
    clearTimeout(held.timer);
    this.forwards.delete(port);
    await this.deps.cancel(held.host, port);
  }

  lost(host: Host) {
    for (const [port, held] of this.forwards)
      if (held.host === host) {
        clearTimeout(held.timer);
        this.forwards.delete(port);
      }
  }
}

const run = (command: string, args: string[]) =>
  new Promise<boolean>((done) => execFile(command, args, { timeout: 15_000 }, (error) => done(!error)));

function openPage(href: string) {
  const command = process.env.MAILROOM_OPENER || (process.platform === 'darwin' ? 'open' : 'xdg-open');
  return new Promise<boolean>((done) => {
    const child = spawn(command, [href], { stdio: 'ignore', detached: true });
    // Some openers stay as long as the browser they started.
    const still = setTimeout(() => done(true), 5000);
    child.on('error', () => done(false));
    child.on('exit', (code) => {
      clearTimeout(still);
      done(code === 0);
    });
    child.unref();
  });
}

export function laptop() {
  const configFile = join(paths.config, 'laptop.json');
  let config: Config;
  try {
    config = readConfig(readJson(configFile));
  } catch (e) {
    console.error(
      `mailroom: cannot use ${configFile}: ${(e as Error).message}. Write it like this:\n` +
        '{"hosts": [{"name": "Attic", "ssh": "attic"}], "box": "~/Box"}',
    );
    process.exit(1);
  }
  const running = readJson(laptopStatusFile);
  if (running && running.pid !== process.pid && alive(running.pid) && Date.now() - running.at < 20_000) {
    console.error(`mailroom: "mailroom laptop" already runs here (process ${running.pid}). Stop it first.`);
    process.exit(1);
  }
  for (const path of [paths.data, paths.cache]) folder(path);

  const ssh = process.env.MAILROOM_SSH || 'ssh';
  type Link = { child?: ChildProcess; control: string; connected: boolean; problem: string; wait: number };
  const links = new Map<Host, Link>();
  for (const host of config.hosts) {
    const control = join(paths.cache, createHash('sha256').update(host.name).digest('hex').slice(0, 8));
    // ssh adds 17 characters while it creates the socket, and a Mac allows 104.
    if (Buffer.byteLength(control) > 86) {
      console.error(`mailroom: the path ${control} is too long for SSH. Use a shorter MAILROOM_HOME.`);
      process.exit(1);
    }
    links.set(host, { control, connected: false, problem: '', wait: 1000 });
  }

  const onControl = (host: Host, operation: string, spec: string) =>
    run(ssh, ['-o', `ControlPath=${links.get(host)!.control}`, '-o', 'BatchMode=yes', '-O', operation, '-L', spec, '--', host.ssh]);
  const specs = (port: number) => [`127.0.0.1:${port}:localhost:${port}`, `[::1]:${port}:localhost:${port}`];

  const desk = new Desk(
    {
      free,
      openPage,
      async forward(host, port) {
        const [four, six] = specs(port);
        if (!(await onControl(host, 'forward', four))) return false;
        await onControl(host, 'forward', six);
        return true;
      },
      async cancel(host, port) {
        for (const spec of specs(port)) await onControl(host, 'cancel', spec);
      },
      send(host, message) {
        const input = links.get(host)!.child?.stdin;
        if (input?.writable) input.write(`${JSON.stringify(message)}\n`);
      },
    },
    join(paths.data, 'done.json'),
  );

  const report = () =>
    writeJson(laptopStatusFile, {
      pid: process.pid,
      at: Date.now(),
      hosts: [...links].map(([host, link]) => ({
        name: host.name,
        connected: link.connected,
        problem: link.problem,
        ports: [...desk.forwards].filter(([, f]) => f.host === host).map(([port]) => port),
        busy: [...desk.jobs.keys()].filter((key) => key.startsWith(`${host.name}/`)).length,
      })),
    });

  let ending = false;
  const connectTo = (host: Host) => {
    const link = links.get(host)!;
    rmSync(link.control, { force: true });
    const child = spawn(
      ssh,
      [
        '-T',
        ...[
          'BatchMode=yes',
          'ControlMaster=yes',
          `ControlPath=${link.control}`,
          'ControlPersist=no',
          'ConnectTimeout=15',
          'ServerAliveInterval=10',
          'ServerAliveCountMax=3',
          'ExitOnForwardFailure=yes',
          'ClearAllForwardings=yes',
          'ForwardAgent=no',
          'ForwardX11=no',
          'RemoteCommand=none',
        ].flatMap((option) => ['-o', option]),
        '--',
        host.ssh,
        `${host.command} listen`,
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );
    link.child = child;
    child.stdin!.on('error', () => {});
    let complaint = '';
    child.stderr!.setEncoding('utf8').on('data', (text: string) => (complaint = (complaint + text).slice(-500)));
    lines(child.stdout!, (message) => {
      if (message.t === 'ready') {
        link.connected = true;
        link.problem = '';
        link.wait = 1000;
        desk.deps.send(host, { t: 'hello' });
        console.log(`${host.name}: connected`);
        report();
      } else desk.take(host, message).then(report);
    });
    let over = false;
    const closed = () => {
      if (over) return;
      over = true;
      const problem = complaint.trim().split('\n').pop() || 'the connection ended';
      if (link.connected || link.problem !== problem) console.log(`${host.name}: not connected: ${problem}`);
      link.connected = false;
      link.problem = problem;
      link.child = undefined;
      desk.lost(host);
      if (ending) return;
      report();
      setTimeout(() => connectTo(host), link.wait);
      link.wait = Math.min(link.wait * 2, 15_000);
    };
    child.on('close', closed).on('error', (e) => {
      complaint = e.message;
      closed();
    });
  };

  const end = () => {
    ending = true;
    for (const link of links.values()) link.child?.kill();
    rmSync(laptopStatusFile, { force: true });
    process.exit(0);
  };
  process.on('SIGINT', end).on('SIGTERM', end).on('SIGHUP', end);

  report();
  console.log(`Mail Room is running for ${config.hosts.map((h) => h.name).join(', ')}. Stop it with Ctrl-C.`);
  for (const host of config.hosts) connectTo(host);

  let last = Date.now();
  let beaten = 0;
  setInterval(() => {
    const now = Date.now();
    // A gap this long means the laptop slept: the old connection is likely dead, so start afresh.
    const slept = now - last > 30_000;
    last = now;
    if (slept) for (const link of links.values()) link.child?.kill();
    else if (now - beaten >= BEAT_EVERY) {
      beaten = now;
      for (const host of config.hosts) desk.deps.send(host, { t: 'beat' });
    }
    report();
  }, 5000);
}
