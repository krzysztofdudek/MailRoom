/** `to` is missing when what is shared there is not one plain address. */
export type Share = { to?: string } | 'nothing' | 'unreadable';

export type Network = {
  /** What this computer is called in the private network, when Tailscale runs here. */
  name(): Promise<string | undefined>;
  shared(port: number): Promise<Share>;
  /** Says whether Tailscale did it. */
  share(port: number, to: string): Promise<boolean>;
  unshare(port: number): Promise<boolean>;
};
