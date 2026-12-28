import { execFile } from 'node:child_process';
import type { Network, Share } from '../../ports/network.ts';

/** Without HTTPS certificates in the private network, `tailscale serve` waits for somebody to turn them on. */
const PATIENCE = 20_000;

/** No such program here, which is not the same as one that fails. */
const ABSENT = Symbol('absent');

const run = (command: string, args: string[]) =>
  new Promise<string | undefined | typeof ABSENT>((done) =>
    execFile(command, args, { timeout: PATIENCE, maxBuffer: 1 << 22 }, (error, stdout) =>
      done(error ? (error.code === 'ENOENT' ? ABSENT : undefined) : stdout),
    ),
  );

export function tailscaleNetwork(tailscale = 'tailscale', sudo = 'sudo'): Network {
  const json = async (args: string[]): Promise<any> => {
    const out = await run(tailscale, args);
    if (out === undefined || out === ABSENT) return out;
    try {
      return JSON.parse(out || '{}');
    } catch {
      // Words instead of an answer: it cannot be told, which each caller takes as such.
      return;
    }
  };
  // As this user, then with sudo when that asks for no password.
  const change = async (args: string[]) =>
    typeof (await run(tailscale, args)) === 'string' || typeof (await run(sudo, ['-n', tailscale, ...args])) === 'string';

  return {
    async name() {
      const status = await json(['status', '--json']);
      if (status?.BackendState !== 'Running') return;
      return String(status.Self?.DNSName ?? '').replace(/\.$/, '') || undefined;
    },
    async shared(port): Promise<Share> {
      const status = await json(['serve', 'status', '--json']);
      if (status === ABSENT) return 'absent';
      if (!status) return 'unreadable';
      // What runs in the foreground of somebody's terminal takes a port too.
      const configs: any[] = [status, ...Object.values(status.Foreground ?? {})];
      for (const config of configs) {
        const web = Object.entries<any>(config.Web ?? {}).find(([key]) => key.endsWith(`:${port}`));
        if (!web && !config.TCP?.[port]) continue;
        const handlers = Object.entries<any>(web?.[1].Handlers ?? {});
        const plain = config === status && handlers.length === 1 && handlers[0][0] === '/';
        return { to: plain ? handlers[0][1].Proxy : undefined };
      }
      return 'nothing';
    },
    share: (port, to) => change(['serve', '--bg', `--https=${port}`, to]),
    unshare: (port) => change(['serve', `--https=${port}`, 'off']),
  };
}
