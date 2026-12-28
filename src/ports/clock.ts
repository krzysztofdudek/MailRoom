export type Clock = {
  /** Milliseconds since 1970 by this computer. */
  now(): number;
  pause(ms: number): Promise<void>;
  /** Runs it once after that long, unless the returned call takes it back. */
  after(ms: number, run: () => void): () => void;
  /** Looks until it is so, or until this moment: says whether it is so. */
  wait(condition: () => boolean | Promise<boolean>, until: number): Promise<boolean>;
  newId(): string;
};
