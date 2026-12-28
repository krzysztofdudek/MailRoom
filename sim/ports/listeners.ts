import type { Listeners } from '../../src/ports/listeners.ts';

/** What listens on the ports of one computer: a program of it, or a forward to another. */
export type Ports = Map<number, { by: string; forwardOf?: string; to?: string }>;

export const simulatedListeners = (ports: Ports): Listeners => ({
  listening: async (port) => ports.has(port),
  free: async (port) => !ports.has(port),
});
