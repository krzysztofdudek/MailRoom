export type Listeners = {
  /** Whether a program listens on this port of this computer's own addresses. Promised on Linux alone, where the hosts are. */
  listening(port: number): Promise<boolean>;
  /** Whether a program here could take the port. */
  free(port: number): Promise<boolean>;
};
