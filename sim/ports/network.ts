import type { Network } from '../../src/ports/network.ts';
import type { Program } from './clock.ts';

export type Tailscale = { state: 'on' | 'refuses' | 'off'; name: string; serves: Map<number, string> };

export const simulatedNetwork = (tailscale: Tailscale, program: Program): Network => ({
  name: async () => (tailscale.state === 'off' ? undefined : tailscale.name),
  async shared(port) {
    if (tailscale.state === 'off') return 'unreadable';
    const to = tailscale.serves.get(port);
    return to === undefined ? 'nothing' : { to };
  },
  async share(port, to) {
    await program.step('network.share');
    if (tailscale.state !== 'on') return false;
    tailscale.serves.set(port, to);
    return true;
  },
  async unshare(port) {
    if (tailscale.state !== 'on') return false;
    tailscale.serves.delete(port);
    return true;
  },
});
