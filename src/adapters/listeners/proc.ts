import { connect, createServer } from 'node:net';
import { fault } from '../../domain/fault.ts';
import type { Listeners } from '../../ports/listeners.ts';
import { readText } from '../files/store.ts';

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

export const procListeners = (tables = ['/proc/net/tcp', '/proc/net/tcp6']): Listeners => ({
  async listening(port) {
    // Without IPv6 there is no second table. With neither, "no" would be a guess.
    const read = tables.map(readText).filter((table) => table !== undefined);
    if (!read.length) throw fault(`cannot tell whether port ${port} is listened on: ${tables[0]} is not there, and only Linux has it`);
    return read.some((table) => listeningIn(table, port));
  },
  async free(port) {
    for (const host of ['127.0.0.1', '::1']) {
      // macOS lets a loopback bind succeed beside a program that listens on every address, so ask by connecting too.
      if ((await answers(host, port)) || !(await bindable(host, port))) return false;
    }
    return true;
  },
});
