import type { Host } from '../../src/domain/settings.ts';
import type { Connection, Gone, Hosts } from '../../src/ports/hosts.ts';
import type { Line } from '../../src/ports/line.ts';
import type { Program } from './clock.ts';
import { follow, under, write } from './files.ts';
import type { Disk } from './files.ts';
import type { Ports } from './listeners.ts';
import { pipe } from './line.ts';

/** One made-up host as Desk reaches it. */
export type Remote = {
  disk: Disk;
  offers: Map<string, string>;
  /** Why it cannot be reached, when it cannot. */
  down(): Gone | undefined;
  /** Starts `mailroom listen` there, and returns what ends it. */
  listen(line: Line): () => void;
};

export type Wire = {
  remote(ssh: string): Remote | undefined;
  /** The disk and the ports of the computer that connects. */
  disk: Disk;
  ports: Ports;
  /** What ends each open connection to a host, by its `ssh`. */
  open: Map<string, (why: Gone) => void>;
  stir(): void;
  heard?(host: string, from: 'host' | 'laptop', message: any): void;
};

export function simulatedHosts(wire: Wire, program: Program): Hosts {
  return {
    unusable: async () => undefined,
    open(host: Host, on) {
      let over = false;
      let kill = () => {};
      const forwarded = new Set<number>();
      const sending = new Map<string, () => void>();
      const line = pipe((from, message) => wire.heard?.(host.name, from, message));
      const gone = (why: Gone) => {
        if (over) return;
        over = true;
        line.close();
        kill();
        for (const port of forwarded) wire.ports.delete(port);
        wire.open.delete(host.ssh);
        wire.stir();
        if (program.alive) on.gone(why);
      };
      line.laptop.listen((message) => {
        if (program.alive) on.message(message);
      });
      const remote = wire.remote(host.ssh);
      queueMicrotask(() => {
        const down = remote ? remote.down() : { problem: 'Could not resolve hostname', absent: false };
        if (down) return gone(down);
        wire.open.set(host.ssh, gone);
        kill = remote!.listen(line.host);
      });
      const connection: Connection = {
        send: (message) => line.laptop.send(message),
        async forward(port, to = `localhost:${port}`) {
          await program.step('hosts.forward');
          if (over || wire.ports.has(port)) return false;
          forwarded.add(port);
          wire.ports.set(port, { by: `forward:${host.name}`, forwardOf: host.ssh, to });
          wire.stir();
          return true;
        },
        async cancel(port) {
          if (!forwarded.delete(port)) return;
          wire.ports.delete(port);
          wire.stir();
        },
        async fetch(data, id, into) {
          await program.step('hosts.fetch');
          if (over || !remote) return 'cut';
          const source = remote.offers.get(id);
          const real = source && follow(remote.disk, source);
          if (!real) return { problem: `rsync could not copy all of it (${data}/give/${id}/item: no such file).` };
          let broken = false;
          const copy = (from: string, to: string) => {
            const at = follow(remote.disk, from);
            if (!at) return void (broken = true);
            for (const path of under(remote.disk, at)) {
              const entry = remote.disk.get(path)!;
              const target = `${to}${path.slice(at.length)}`;
              if (entry && typeof entry === 'object') copy(path, target);
              else write(wire.disk, target, entry);
            }
          };
          copy(real, `${into}/item`);
          return broken ? { problem: 'rsync could not copy all of it (a link that leads nowhere).' } : 'ok';
        },
        async deliver(path, data, id) {
          if (over || !remote) return 'cut';
          const place = `${data}/take/${id}`;
          const base = path.slice(path.lastIndexOf('/') + 1);
          const items = under(wire.disk, path).filter((one) => {
            const entry = wire.disk.get(one);
            return entry === null || typeof entry === 'string';
          });
          // Like rsync, it cannot make the place that the host has taken away.
          const send = (some: string[]) =>
            remote.disk.has(place) && some.forEach((one) => write(remote.disk, `${place}/got/${base}${one.slice(path.length)}`, wire.disk.get(one)!));
          // Half of it arrives before the rest.
          const half = Math.ceil(items.length / 2);
          send(items.slice(0, half));
          const dropped = new Promise<boolean>((done) => sending.set(id, () => done(true)));
          const ended = await Promise.race([program.step('hosts.deliver').then(() => false), dropped]);
          sending.delete(id);
          if (ended || over) return 'cut';
          if (!remote.disk.has(place)) return { problem: 'rsync could not copy all of it (the place is gone).' };
          send(items.slice(half));
          wire.stir();
          return 'ok';
        },
        drop: (id) => sending.get(id)?.(),
        close: () => queueMicrotask(() => gone({ problem: 'the connection ended', absent: false })),
      };
      return connection;
    },
  };
}
