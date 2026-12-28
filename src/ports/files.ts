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
};
