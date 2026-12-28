import { give, open } from './host.ts';
import type { Said } from './host.ts';
import { laptop } from './laptop.ts';
import { listen } from './listen.ts';
import { status } from './status.ts';

const usage = `Mail Room: a bridge from this computer to the person's laptop.
  mailroom open <url>           open a web page, or finish a sign-in, in the browser on the laptop
  mailroom give <path> [name]   put a file or a folder into the box on the laptop
  mailroom status               who is connected and what waits
  mailroom laptop               (on the laptop) keep the connection to the hosts
  mailroom listen               (on a host) started by the laptop over SSH`;

function say({ code, text }: Said) {
  (code ? process.stderr : process.stdout).write(`${text}\n`);
  process.exitCode = code;
}

const [command, ...args] = process.argv.slice(2);
if (command === 'open' && args.length === 1) say(await open(args[0]));
else if (command === 'give' && (args.length === 1 || args.length === 2)) say(await give(args[0], args[1]));
else if (command === 'status' && !args.length) say(status());
else if (command === 'laptop' && !args.length) laptop();
else if (command === 'listen' && !args.length) listen();
else if (command === 'help' || command === '--help') say({ code: 0, text: usage });
else say({ code: 1, text: usage });
