import type { Done } from '../domain/talk.ts';

export type Finished = {
  /** `aside`: what was kept could not be read, lies there now, and the record is empty. */
  read(): Promise<{ done: Done; aside?: string }>;
  write(done: Done): Promise<void>;
};
