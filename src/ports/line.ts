export type Line = {
  send(message: object): void;
  /** `over` is called once, when the other side is gone. */
  listen(take: (message: any) => void, over: () => void): void;
};
