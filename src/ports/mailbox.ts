import type { Shown } from '../domain/shown.ts';
import type { Answer, Ended, Request } from '../domain/talk.ts';

export type Refused = { port: number; text: string };

/** `request` is missing when its file cannot be read. */
export type Waiting = { id: string; request?: Request };

export type Mailbox = {
  prepare(): Promise<{ data: string } | { refused: string }>;
  post(request: Request): Promise<void>;
  /** Oldest first. */
  waiting(): Promise<Waiting[]>;
  /** Writes the answer, then takes the request away. */
  answer(id: string, ended: Ended): Promise<void>;
  takeAnswer(id: string): Promise<Answer | undefined>;
  /** Answers that no command took. */
  ended(): Promise<(Ended & { id: string })[]>;
  forget(id: string): Promise<void>;
  beat(at: number): Promise<void>;
  /** The last beat, and whether the `listen` that wrote it still runs. */
  heard(): Promise<{ at: number; alive: boolean } | undefined>;
  silence(): Promise<void>;
  /** This `listen` is the newest from now on. The returned call says whether it still is. */
  claim(): Promise<() => Promise<boolean>>;
  /** Whether a `listen` ever ran here. */
  claimed(): Promise<boolean>;
  /** Remembers that the port is shown. Says no when it is shown already: of two at once, one wins. */
  show(shown: Shown): Promise<boolean>;
  hide(port: number): Promise<void>;
  /** The share of the private network for this entry is Mail Room's own: from now on the entry says `made`. */
  made(port: number, id: string): Promise<void>;
  /** By port. */
  shown(): Promise<Shown[]>;
  /** What the laptop said it could not forward, the last time it said. */
  refused(list: Refused[]): Promise<void>;
  refusals(): Promise<Refused[]>;
  /** What the laptop calls this computer. */
  named(name: string): Promise<void>;
  name(): Promise<string | undefined>;
};
