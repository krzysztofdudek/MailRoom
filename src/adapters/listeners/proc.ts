import { readFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import type { Listeners } from '../../ports/listeners.ts';

const reachable = /^(0{8}|[0-9A-F]{6}7F|0{32}|0{24}01000000|0{16}FFFF0000[0-9A-F]{6}7F)$/;

export function listeningIn(table: string, port: number) {
  return table.split('\n').some((line) => {
    const [, local, , state] = line.trim().split(/\s+/);
    if (state !== '0A') return false;
    const [address, hex] = local.split(':');
    return parseInt(hex, 16) === port && reachable.test(address);
  });
}

const answers = (host: string, port: number) =>
  new Promise<boolean>((done) => {
    const socket = connect({ host, port });
    const end = (yes: boolean) => {
      socket.destroy();
      done(yes);
    };
    socket.once('connect', () => end(true)).once('error', () => end(false));
    socket.setTimeout(500, () => end(false));
  });

const bindable = (host: string, port: number) =>
  new Promise<boolean>((done) => {
    const server = createServer();
    server.once('error', (e: NodeJS.ErrnoException) => done(e.code === 'EADDRNOTAVAIL' || e.code === 'EAFNOSUPPORT'));
    server.listen({ host, port, exclusive: true }, () => server.close(() => done(true)));
  });

export const procListeners = (): Listeners => ({
  async listening(port) {
    return ['/proc/net/tcp', '/proc/net/tcp6'].some((file) => {
      try {
        return listeningIn(readFileSync(file, 'utf8'), port);
      } catch {
        // A computer without this table, or without IPv6: nothing is known to listen there.
        return false;
      }
    });
  },
  async free(port) {
    for (const host of ['127.0.0.1', '::1']) {
      // macOS lets a loopback bind succeed beside a program that listens on every address, so ask by connecting too.
      if ((await answers(host, port)) || !(await bindable(host, port))) return false;
    }
    return true;
  },
});
