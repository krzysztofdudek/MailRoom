import type { Lying } from '../domain/listing.ts';

export type Box = {
  /** A new hidden folder in the box, on the same disk. */
  stage(box: string): Promise<string>;
  /** Moves `item` of the folder into the host's folder under a free name. Links and special files are left out. */
  place(box: string, staging: string, host: string, name: string): Promise<{ path: string; left: number }>;
  discard(staging: string): Promise<void>;
  /** Takes away the hidden folders that a stopped service left. */
  clean(box: string): Promise<void>;
  /** The host's folder for agents, made when it is not there. */
  forAgents(box: string, host: string): Promise<string>;
  /** What lies in it, without hidden names and links, and nothing when the folder is a link. */
  lies(box: string, host: string): Promise<Lying[]>;
};
