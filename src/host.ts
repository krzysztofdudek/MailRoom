import { mkdirSync, realpathSync, statSync, symlinkSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { checkAddress } from './address.ts';
import { newId, paths, plainName, plainPath, root, sleep } from './common.ts';
import type { Request } from './common.ts';
import { laptopHeard, post, prepare, takeAnswer } from './mailbox.ts';
import { listening } from './ports.ts';

export type Said = { code: number; text: string };
const refuse = (text: string): Said => ({ code: 1, text });

async function hear(id: string, patience: number): Promise<Said | undefined> {
  const until = Date.now() + patience;
  while (Date.now() < until) {
    const given = takeAnswer(id);
    if (given) return { code: given.ok ? 0 : 1, text: given.text };
    if (!laptopHeard().connected) return;
    await sleep(100);
  }
}

export async function open(text: string, portPatience = 5000): Promise<Said> {
  const shown = `Address: ${text}`;
  const address = checkAddress(text);
  if ('refused' in address) return refuse(`Not opened. ${address.refused}\n${shown}`);

  const until = Date.now() + portPatience;
  for (const port of address.ports) {
    while (!listening(port)) {
      if (Date.now() >= until)
        return refuse(
          `Not opened: nothing on this computer listens on port ${port}, which the address needs. ` +
            `Start the program that waits there (or the sign-in) again, then run this with its new address.\n${shown}`,
        );
      await sleep(100);
    }
  }

  prepare();
  const request: Request = { id: newId(), created: Date.now(), kind: 'open', url: address.href };
  post(request);
  const said = await hear(request.id, 20_000);
  if (said) return { code: said.code, text: `${said.text}\nAddress: ${address.href}` };
  const why = laptopHeard().connected
    ? "The person's laptop is connected but has not answered yet."
    : "The person's laptop is not connected (asleep, or Mail Room is not running there).";
  return {
    code: 0,
    text:
      `${why} The request waits: the page opens by itself if the laptop takes it within 10 minutes, ` +
      `after that it is dropped. Do not run this again for the same address. ` +
      `"mailroom status" shows what waits.\nAddress: ${address.href}`,
  };
}

export async function give(path: string, name = basename(resolve(path)), patience = 90_000): Promise<Said> {
  let source: string;
  try {
    source = realpathSync(path);
    const kind = statSync(source);
    if (!kind.isFile() && !kind.isDirectory()) return refuse(`Not given: ${path} is not a file or a folder.`);
  } catch {
    return refuse(`Not given: ${path} does not exist or cannot be read. Check the path.`);
  }
  if (!plainName(name))
    return refuse(
      `Not given: "${name}" cannot be the name on the laptop. Add another one: mailroom give <path> <name>, ` +
        `with no "/", no leading dot, and not "For agents".`,
    );

  prepare();
  const own = realpathSync(root);
  const gives = realpathSync(paths.give);
  const inside = source.endsWith(sep) ? source : `${source}${sep}`;
  if (`${own}${sep}`.startsWith(inside) || inside.startsWith(`${gives}${sep}`))
    return refuse(`Not given: ${path} holds Mail Room's own folder. Give something inside it instead.`);
  if (!plainPath(paths.data))
    return refuse(`Not given: Mail Room cannot work from ${paths.data}. Use a MAILROOM_HOME with only letters, digits, ".", "_" and "-".`);

  const id = newId();
  mkdirSync(join(paths.give, id), { mode: 0o700 });
  symlinkSync(source, join(paths.give, id, 'item'));
  post({ id, created: Date.now(), kind: 'give', name });
  const said = await hear(id, patience);
  if (said) return said;
  const why = laptopHeard().connected
    ? "The person's laptop is connected and has not finished yet (a large file, or a slow line)."
    : "The person's laptop is not connected (asleep, or Mail Room is not running there).";
  return {
    code: 0,
    text:
      `${why} The request waits without limit and "${name}" is copied by itself. Keep ${source} where it is until then, ` +
      `and do not run this again. "mailroom status" shows what waits.`,
  };
}
