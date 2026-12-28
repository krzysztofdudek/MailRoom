export type Found = {
  /** Where it really lies, all links followed. */
  source: string;
  /** What the agent called it. */
  name: string;
  isFile: boolean;
  /** Mail Room's own folder, and where it offers what is given. */
  own: string;
  gives: string;
};

export type Files = {
  find(path: string): Promise<Found | 'missing' | 'neither'>;
  offer(id: string, source: string): Promise<void>;
  offered(id: string): Promise<boolean>;
  withdraw(id: string): Promise<void>;
  /** Whether the agent's folder holds this name. */
  holds(name: string): Promise<boolean>;
  /** A place where something for this request can arrive, waited for by this program. */
  landing(id: string): Promise<void>;
  /** Whether the program that made the place still runs. */
  waited(id: string): Promise<boolean>;
  /** Moves what arrived under this name, in any form of Unicode, into the agent's folder under this one, and never over anything. */
  land(id: string, name: string): Promise<{ path: string } | 'there' | 'missing' | { problem: string }>;
  drop(id: string): Promise<void>;
  /** The places whose program has gone. */
  abandoned(): Promise<string[]>;
};
