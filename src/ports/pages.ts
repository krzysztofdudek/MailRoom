export type Pages = {
  /** Whether anything answers HTTP at this address within that time. */
  answers(url: string, ms: number): Promise<boolean>;
};
