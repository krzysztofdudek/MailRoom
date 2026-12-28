import { rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Clock } from '../../ports/clock.ts';
import type { HostState, Service } from '../../ports/service.ts';
import { alive, folder, readJson, writeJson } from '../files/store.ts';

const STALE = 20_000;

export function fileService(data: string, clock: Clock, say: (line: string) => void): Service {
  const path = join(data, 'laptop-status.json');
  const words = join(data, 'laptop-failure.json');
  const kept = <T>(file: string) => {
    try {
      return readJson(file) as T | undefined;
    } catch {
      // A file that cannot be read says nothing; the next write replaces it.
      return undefined;
    }
  };
  const read = () => kept<{ pid: number; at: number; hosts: HostState[] }>(path);
  const write = (hosts: HostState[]) => {
    folder(data);
    writeJson(path, { pid: process.pid, at: clock.now(), hosts });
  };
  return {
    async claim() {
      const now = read();
      if (now && now.pid !== process.pid && alive(now.pid) && clock.now() - now.at < STALE) return now.pid;
      write([]);
      rmSync(words, { force: true });
    },
    report: async (hosts) => write(hosts),
    async read() {
      const now = read();
      return now && { at: now.at, alive: alive(now.pid), hosts: now.hosts };
    },
    async end() {
      rmSync(path, { force: true });
      rmSync(words, { force: true });
    },
    async failed(said) {
      folder(data);
      writeJson(words, { at: clock.now(), words: said });
    },
    failure: async () => kept<{ at: number; words: string }>(words),
    log: say,
    fault: (error) => say(`mailroom: ${(error as Error)?.stack ?? error}`),
  };
}
