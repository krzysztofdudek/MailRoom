import type { Network } from '../../src/ports/network.ts';
import type { Program } from './clock.ts';

export type Tailscale = { state: 'on' | 'refuses' | 'down' | 'off'; name: string; serves: Map<number, string> };

export const simulatedNetwork = (tailscale: Tailscale, program: Program): Network => ({
  name: async () => (tailscale.state === 'off' || tailscale.state === 'down' ? undefined : tailscale.name),
  async shared(port) {
    await program.step('network.shared');
    if (tailscale.state === 'off') return 'absent';
    if (tailscale.state === 'down') return 'unreadable';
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
