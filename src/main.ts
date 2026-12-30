import { homedir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { command, makeHost, makeLaptop, USAGE } from './app.ts';
import { folderBox } from './adapters/box/folder.ts';
import { commandBrowser } from './adapters/browser/command.ts';
import { systemClock } from './adapters/clock/system.ts';
import { diskFiles } from './adapters/files/fs.ts';
import { fileFinished } from './adapters/finished/file.ts';
import { sshHosts } from './adapters/hosts/ssh.ts';
import { streamLine } from './adapters/line/streams.ts';
import { procListeners } from './adapters/listeners/proc.ts';
import { folderMailbox } from './adapters/mailbox/folder.ts';
import { tailscaleNetwork } from './adapters/network/tailscale.ts';
import { httpPages } from './adapters/pages/http.ts';
import { pathPrograms } from './adapters/programs/path.ts';
import { fileService } from './adapters/service/file.ts';
import { jsonSettings } from './adapters/settings/file.ts';

const home = homedir();
const root = resolve(process.env.MAILROOM_HOME || join(home, '.oma', 'mail-room'));
const data = join(root, 'data');
const system = process.platform;

const clock = systemClock();
const shared = { system, clock, listeners: procListeners(), settings: jsonSettings(join(root, 'config', 'laptop.json')) };
const host = { ...shared, mailbox: folderMailbox(root), files: diskFiles(root), pages: httpPages(clock), network: tailscaleNetwork(), programs: pathPrograms(process.env.PATH ?? '') };
const looking = {
  shell: '/bin/sh',
  ps: '/bin/ps',
  // OrbStack puts its commands into the last three.
  folders: [...(process.env.PATH ?? '').split(delimiter).filter(Boolean), '/usr/local/bin', join(home, '.orbstack', 'bin'), '/Applications/OrbStack.app/Contents/MacOS/bin'],
};
const laptop = {
  ...shared,
  home,
  programs: host.programs,
  hosts: sshHosts(process.env.MAILROOM_SSH || 'ssh', join(root, 'cache'), clock, looking),
  browser: commandBrowser(process.env.MAILROOM_OPENER || (system === 'darwin' ? 'open' : 'xdg-open'), clock),
  box: folderBox(),
  finished: fileFinished(join(data, 'done.json')),
  service: fileService(data, clock, (line) => console.log(line)),
};

const args = process.argv.slice(2);
if (args[0] === 'listen' && args.length === 1) {
  await makeHost(host).listen(streamLine(process.stdin, process.stdout));
  process.exit(0);
} else if (args[0] === 'laptop' && args.length === 1) {
  const service = makeLaptop(laptop);
  process.on('uncaughtException', (error) => void service.fault(error).finally(() => process.exit(1)));
  const running = await service.serve();
  if ('refused' in running) {
    console.error(`mailroom: ${running.refused}`);
    process.exit(1);
  }
  const stop = () => void running.stop().then(() => process.exit(0));
  process.on('SIGINT', stop).on('SIGTERM', stop).on('SIGHUP', stop);
  console.log(`Mail Room is running for ${running.names.join(', ')}. Stop it with Ctrl-C.`);
} else {
  const { code, text } = await command(host, laptop, args);
  if (text) (code ? process.stderr : process.stdout).write(`${text}\n`);
  process.exitCode = code;
}
