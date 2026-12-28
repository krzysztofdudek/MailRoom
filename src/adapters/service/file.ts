import { rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Clock } from '../../ports/clock.ts';
import type { HostState, Service } from '../../ports/service.ts';
import { alive, folder, readJson, writeJson } from '../files/store.ts';

const STALE = 20_000;

export function fileService(data: string, clock: Clock, say: (line: string) => void): Service {
  const path = join(data, 'laptop-status.json');
  const read = () => {
    try {
      return readJson(path) as { pid: number; at: number; hosts: HostState[] } | undefined;
    } catch {
      // A state that cannot be read is that of no running service; the next report replaces it.
      return undefined;
    }
  };
  const write = (hosts: HostState[]) => {
    folder(data);
    writeJson(path, { pid: process.pid, at: clock.now(), hosts });
  };
  return {
    async claim() {
      const now = read();
      if (now && now.pid !== process.pid && alive(now.pid) && clock.now() - now.at < STALE) return now.pid;
      write([]);
    },
    report: async (hosts) => write(hosts),
    async read() {
      const now = read();
      return now && { at: now.at, alive: alive(now.pid), hosts: now.hosts };
    },
    async end() {
      rmSync(path, { force: true });
    },
    log: say,
    fault: (error) => say(`mailroom: ${(error as Error)?.stack ?? error}`),
  };
}
