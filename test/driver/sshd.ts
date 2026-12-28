import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { userInfo } from 'node:os';
import { delimiter, join } from 'node:path';
import { put, text } from './disk.ts';
import { temporary } from './temporary.ts';

export const sshd = [...(process.env.PATH ?? '').split(delimiter), '/usr/sbin', '/usr/local/sbin']
  .map((folder) => join(folder, 'sshd'))
  .find(existsSync);

/** An SSH server of the test's own, and an `ssh` that reaches it as "attic". */
export async function sshServer() {
  const all = temporary();
  const port = 20000 + (process.pid % 20000);
  for (const key of ['host', 'client'])
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', join(all, key)]);
  put(join(all, 'authorized'), text(join(all, 'client.pub'))!, 0o600);
  const config = put(
    join(all, 'sshd_config'),
    `Port ${port}\nListenAddress 127.0.0.1\nHostKey ${all}/host\nAuthorizedKeysFile ${all}/authorized\n` +
      'PasswordAuthentication no\nStrictModes no\nUsePAM no\nPidFile none\n',
  );
  const client = put(
    join(all, 'ssh_config'),
    `Host attic\n HostName 127.0.0.1\n Port ${port}\n User ${userInfo().username}\n IdentityFile ${all}/client\n` +
      ` StrictHostKeyChecking no\n UserKnownHostsFile ${all}/known\n`,
  );
  const ssh = put(join(all, 'ssh'), `#!/bin/sh\nexec ssh -F '${client}' "$@"\n`, 0o755);
  const server = spawn(sshd!, ['-D', '-e', '-f', config], { stdio: ['ignore', 'ignore', 'pipe'] });
  let said = '';
  await new Promise<void>((done, failed) => {
    server.stderr.on('data', (chunk) => {
      said += chunk;
      if (said.includes('Server listening')) done();
    });
    server.on('exit', () => failed(new Error(said)));
  });
  return {
    ssh,
    folder: all,
    close: () => new Promise((done) => (server.on('exit', done), server.kill())),
  };
}
