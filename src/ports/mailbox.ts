import type { Answer, Ended, Request } from '../domain/talk.ts';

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
};
