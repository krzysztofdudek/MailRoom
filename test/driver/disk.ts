import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer as createHttp } from 'node:http';
import type { RequestListener } from 'node:http';
import { createServer } from 'node:net';
import { dirname } from 'node:path';

export function put(path: string, text: string, mode?: number) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  if (mode) chmodSync(path, mode);
  return path;
}

export const text = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : undefined);
export const names = (path: string) => (existsSync(path) ? readdirSync(path).sort() : []);
export const modeOf = (path: string) => statSync(path).mode & 0o777;
export const link = (to: string, path: string) => symlinkSync(to, path);

/** A program of this computer that listens on a free port, until it is closed. */
export async function listener() {
  const server = createServer((socket) => socket.end());
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as { port: number };
  return { port, close: () => new Promise((done) => server.close(done)) };
}
/** A web server of this computer on a free port, until it is closed. */
export async function server(answer: RequestListener) {
  const http = createHttp(answer);
  await new Promise<void>((done) => http.listen(0, '127.0.0.1', done));
  const { port } = http.address() as { port: number };
  const close = () => new Promise((done) => (http.closeAllConnections(), http.close(done)));
  return { url: `http://127.0.0.1:${port}/`, close };
}

export const take = (path: string) => rmSync(path, { recursive: true, force: true });
