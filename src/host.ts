import { checkAddress } from './address.ts';
import { newId, sleep } from './common.ts';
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
