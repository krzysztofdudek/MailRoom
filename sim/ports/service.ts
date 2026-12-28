import type { HostState, Service } from '../../src/ports/service.ts';
import type { Program } from './clock.ts';

export type Kept = { state?: { at: number; by: Program; hosts: HostState[] }; lines: string[]; faults: string[] };

export function simulatedService(kept: Kept, program: Program, now: () => number): Service {
  const write = (hosts: HostState[]) => {
    kept.state = { at: now(), by: program, hosts: structuredClone(hosts) };
  };
  return {
    async claim() {
      const last = kept.state;
      if (last && last.by !== program && last.by.alive && now() - last.at < 20_000) return last.by.id;
      write([]);
    },
    report: async (hosts) => write(hosts),
    read: async () => kept.state && { at: kept.state.at, alive: kept.state.by.alive, hosts: structuredClone(kept.state.hosts) },
    async end() {
      kept.state = undefined;
    },
    log: (line) => void kept.lines.push(line),
    fault: (error) => void kept.faults.push(String((error as Error)?.stack ?? error)),
  };
}
