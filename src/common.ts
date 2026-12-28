import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Readable } from 'node:stream';

export const root = resolve(process.env.MAILROOM_HOME || join(homedir(), '.oma', 'mail-room'));
export const paths = {
  config: join(root, 'config'),
  data: join(root, 'data'),
  cache: join(root, 'cache'),
  give: join(root, 'data', 'give'),
  requests: join(root, 'data', 'requests'),
  answers: join(root, 'data', 'answers'),
};

export const BEAT_EVERY = 15_000;
export const AWAY_AFTER = 40_000;
export const OPEN_LASTS = 10 * 60_000;
export const MAX_LINE = 64 * 1024;

export type Request = { id: string; created: number } & (
  | { kind: 'open'; url: string }
  | { kind: 'give'; name: string }
);
export type Answer = { ok: boolean; text: string };

export const plainName = (name: unknown): name is string =>
  typeof name === 'string' &&
  name !== '' &&
  Buffer.byteLength(name) <= 200 &&
  !/[/\x00-\x1f\x7f]/.test(name) &&
  !name.startsWith('.') &&
  name.normalize('NFKC').toLowerCase() !== 'for agents';

// Goes into an rsync source, which the remote shell of some rsyncs reads unquoted.
export const plainPath = (path: unknown): path is string => typeof path === 'string' && /^\/[A-Za-z0-9._/-]+$/.test(path);

export const newId = () => `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
export const isId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9]{1,16}-[a-f0-9]{8}$/.test(v);
export const isPort = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1024 && (v as number) <= 65535;
export const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export function folder(path: string) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  chmodSync(path, 0o700);
}

export function writeJson(path: string, value: unknown) {
  const beside = `${path}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
  writeFileSync(beside, JSON.stringify(value), { mode: 0o600 });
  renameSync(beside, path);
}

export function readJson(path: string): any {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

export function alive(pid: unknown) {
  if (!Number.isInteger(pid) || (pid as number) <= 0) return false;
  try {
    process.kill(pid as number, 0);
    return true;
  } catch {
    return false;
  }
}

export function lines(stream: Readable, take: (message: any) => void) {
  let held = '';
  let tooLong = false;
  stream.setEncoding('utf8');
  stream.on('data', (chunk: string) => {
    const parts = chunk.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (!tooLong) held += parts[i];
      if (held.length > MAX_LINE) {
        held = '';
        tooLong = true;
      }
      if (i === parts.length - 1) break;
      let message: unknown;
      try {
        if (!tooLong) message = JSON.parse(held);
      } catch {}
      held = '';
      tooLong = false;
      if (message && typeof message === 'object') take(message);
    }
  });
}
