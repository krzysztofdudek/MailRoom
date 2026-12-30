import type { Host, Look } from '../domain/settings.ts';

export type Fetched = 'ok' | 'cut' | { problem: string };
/** `absent`: SSH works, and there is no Mail Room at the other end. */
export type Gone = { problem: string; absent: boolean };

/** What a look saw: the host runs, does not run, or the look itself could not be done, with the words why. */
export type Seen = 'running' | 'stopped' | { problem: string };

export type Connection = {
  send(message: object): void;
  /** A port of this computer to a `host:port` as the host sees it, its own port of the same number when none is named. */
  forward(port: number, to?: string): Promise<boolean>;
  cancel(port: number): Promise<void>;
  /** Copies what is offered under this id into the folder, as `item`. */
  fetch(data: string, id: string, into: string): Promise<Fetched>;
  /** Sends a file or a folder to where the request `id` waits for it over there. No link is followed or sent. */
  deliver(path: string, data: string, id: string): Promise<Fetched>;
  /** Ends a `deliver` of this request that still runs, which then answers 'cut'. */
  drop(id: string): void;
  close(): void;
};

export type Hosts = {
  /** Why no connection can ever be made from this computer, when that is so. */
  unusable(hosts: Host[]): Promise<string | undefined>;
  /** Looks whether a host runs, starting nothing, and says so once, later. The returned call ends the look, which then says nothing. */
  look(host: Host & { look: Look }, seen: (seen: Seen) => void): () => void;
  /** Starts `mailroom listen` over there. */
  open(host: Host, on: { message(message: any): void; gone(why: Gone): void }): Connection;
};
