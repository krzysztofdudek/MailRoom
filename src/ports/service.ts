import type { Seen } from './hosts.ts';

/** `seen`: why Desk does not even try to connect, when that is so. */
export type HostState = { name: string; connected: boolean; problem: string; absent?: string; seen?: Exclude<Seen, 'running'>; ports: number[]; busy: number };

export type Service = {
  /** Claims to be the one service here. Says which one already is, when there is one. */
  claim(): Promise<number | undefined>;
  report(hosts: HostState[]): Promise<void>;
  read(): Promise<{ at: number; alive: boolean; hosts: HostState[] } | undefined>;
  /** Takes away the state, and any last words: it was asked to stop. */
  end(): Promise<void>;
  /** Keeps what a service that did not start, or ended by a fault, said last. A claim that succeeds forgets it. */
  failed(words: string): Promise<void>;
  failure(): Promise<{ at: number; words: string } | undefined>;
  log(line: string): void;
  /** A defect that would otherwise be lost. */
  fault(error: unknown): void;
};
