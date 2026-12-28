export type Browser = {
  /** Says whether a browser was started with the page. */
  open(href: string): Promise<boolean>;
};
