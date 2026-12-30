import { execFile, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { lineReader } from '../../domain/talk.ts';
import type { Host } from '../../domain/settings.ts';
import type { Clock } from '../../ports/clock.ts';
import type { Fetched, Hosts } from '../../ports/hosts.ts';
import { folder } from '../files/store.ts';
import { looks } from './look.ts';
import type { Looking } from './look.ts';

const run = (command: string, args: string[]) =>
  new Promise<boolean>((done) => execFile(command, args, { timeout: 15_000 }, (error) => done(!error)));

export function sshHosts(ssh: string, cache: string, clock: Clock, looking: Looking): Hosts {
  const controlOf = (host: Host) => join(cache, createHash('sha256').update(host.name).digest('hex').slice(0, 8));
  const specs = (port: number, to: string) => [`127.0.0.1:${port}:${to}`, `[::1]:${port}:${to}`];

  return {
    async unusable(hosts) {
      for (const host of hosts) {
        const control = controlOf(host);
        // ssh adds 17 characters while it creates the socket, and a Mac allows 104.
        if (Buffer.byteLength(control) > 86 || /\s/.test(control))
          return `the path ${control} is too long for SSH, or has a space. Set another MAILROOM_HOME.`;
      }
      folder(cache);
    },
    look: looks(looking, clock),
    open(host, on) {
      const control = controlOf(host);
      rmSync(control, { force: true });
      const child: ChildProcess = spawn(
        ssh,
        [
          '-T',
          ...[
            'BatchMode=yes',
            'ControlMaster=yes',
            `ControlPath=${control}`,
            'ControlPersist=no',
            'ConnectTimeout=15',
            'ServerAliveInterval=10',
            'ServerAliveCountMax=3',
            'ExitOnForwardFailure=yes',
            'ClearAllForwardings=yes',
            'ForwardAgent=no',
            'ForwardX11=no',
            'RemoteCommand=none',
          ].flatMap((option) => ['-o', option]),
          '--',
          host.ssh,
          `${host.command} listen`,
        ],
        { stdio: ['pipe', 'pipe', 'pipe'] },
      );
      child.stdin!.on('error', () => {});
      let complaint = '';
      child.stderr!.setEncoding('utf8').on('data', (text: string) => (complaint = (complaint + text).slice(-500)));
      child.stdout!.setEncoding('utf8').on('data', lineReader(on.message));
      let over = false;
      const gone = (code: number | null, failure?: string) => {
        if (over) return;
        over = true;
        const problem = failure ?? (complaint.trim().split('\n').pop() || 'the connection ended');
        // A shell ends with 127 when it has no such program.
        on.gone({ problem, absent: code === 127 });
      };
      child.on('close', (code) => gone(code)).on('error', (e) => gone(null, e.message));

      // `-F none`: a config read again would add or end the forwards that the person named there.
      const onControl = (operation: string, spec: string) =>
        run(ssh, ['-F', 'none', '-o', `ControlPath=${control}`, '-o', 'BatchMode=yes', '-O', operation, '-L', spec, '--', host.ssh]);

      /** A forward is ended by the same words that made it. */
      const made = new Map<number, string>();
      const sending = new Map<string, () => void>();

      const copy = async (flags: string[], from: string, to: string, started?: (end: () => void) => void): Promise<Fetched> => {
        let dropped = false;
        if (over) return 'cut';
        // The host's name never reaches rsync: it goes through the open connection or not at all.
        const through = `${ssh} -F none -o ControlPath=${control} -o ControlMaster=no -o ProxyCommand=false -o BatchMode=yes -o RemoteCommand=none`;
        const failed = await new Promise<string | undefined>((done) => {
          const rsync = execFile('rsync', [...flags, '-e', through, from, to], { maxBuffer: 1 << 24 }, (error, _, stderr) =>
            done(error ? stderr.trim().split('\n')[0] || error.message : undefined),
          );
          started?.(() => {
            dropped = true;
            rsync.kill();
          });
        });
        if (dropped) return 'cut';
        if (failed === undefined) return 'ok';
        // A connection that died takes a moment to say so.
        await clock.pause(1000);
        if (over || child.exitCode !== null) return 'cut';
        return { problem: `rsync could not copy all of it, perhaps because of a broken link or an unreadable file (${failed.slice(0, 300)}).` };
      };

      return {
        send(message) {
          if (child.stdin?.writable) child.stdin.write(`${JSON.stringify(message)}\n`);
        },
        async forward(port, to = `localhost:${port}`) {
          const [four, six] = specs(port, to);
          if (!(await onControl('forward', four))) return false;
          await onControl('forward', six);
          made.set(port, to);
          return true;
        },
        async cancel(port) {
          const to = made.get(port);
          if (to === undefined) return;
          made.delete(port);
          for (const spec of specs(port, to)) await onControl('cancel', spec);
        },
        fetch: (data, id, into) => copy(['-rtL'], `mailroom:${data}/give/${id}/`, `${into}/`),
        // Without -L and -l, rsync leaves every link where it is.
        deliver: (path, data, id) =>
          copy(['-rt'], path, `mailroom:${data}/take/${id}/got/`, (end) => sending.set(id, end)).finally(() => sending.delete(id)),
        drop: (id) => sending.get(id)?.(),
        close: () => void child.kill(),
      };
    },
  };
}
