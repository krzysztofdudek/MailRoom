export type HostState = { name: string; connected: boolean; problem: string; absent?: string; ports: number[]; busy: number };

export type Service = {
  /** Claims to be the one service here. Says which one already is, when there is one. */
  claim(): Promise<number | undefined>;
  report(hosts: HostState[]): Promise<void>;
  read(): Promise<{ at: number; alive: boolean; hosts: HostState[] } | undefined>;
  end(): Promise<void>;
  log(line: string): void;
  /** A defect that would otherwise be lost. */
  fault(error: unknown): void;
};
