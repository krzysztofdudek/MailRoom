import type { Done } from '../domain/talk.ts';

export type Finished = {
  read(): Promise<Done>;
  write(done: Done): Promise<void>;
};
