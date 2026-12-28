import { checkAddress } from '../domain/address.ts';
import type { Request } from '../domain/talk.ts';
import { heard, onLaptop, refuse, sweep } from './common.ts';
import type { HostPorts, Said } from './common.ts';

const PORT_PATIENCE = 5000;
const ANSWER_PATIENCE = 20_000;
// What xdg-open ends with when it could not open: its callers read the number alone.
const NOT_OPEN_YET = 4;

export async function hear(p: HostPorts, id: string, patience: number): Promise<Said | undefined> {
  let said: Said | undefined;
  await p.clock.wait(async () => {
    const given = await p.mailbox.takeAnswer(id);
    if (given) said = { code: given.ok ? 0 : 1, text: given.text };
    return !!said || !(await heard(p)).connected;
  }, p.clock.now() + patience);
  return said;
}

export async function open(p: HostPorts, text: string, forTool = false): Promise<Said> {
  const shown = `Address: ${text}`;
  if (await onLaptop(p)) return refuse(`Not opened: this is the person's laptop, and "mailroom open" is for the hosts. Open the address in a browser here.\n${shown}`);
  const ready = await p.mailbox.prepare();
  if ('refused' in ready) return refuse(`Not opened. ${ready.refused}\n${shown}`);
  await sweep(p);
  const address = checkAddress(text);
  if ('refused' in address) return refuse(`Not opened. ${address.refused}\n${shown}`);

  const until = p.clock.now() + PORT_PATIENCE;
  for (const port of address.ports)
    if (!(await p.clock.wait(() => p.listeners.listening(port), until)))
      return refuse(
        `Not opened: nothing on this computer listens on port ${port}, which the address needs. ` +
          `Start the program that waits there (or the sign-in) again, then run this with its new address.\n${shown}`,
      );

  const request: Request = { id: p.clock.newId(), created: p.clock.now(), kind: 'open', url: address.href };
  await p.mailbox.post(request);
  const said = await hear(p, request.id, ANSWER_PATIENCE);
  if (said) return { code: said.code, text: `${said.text}\nAddress: ${address.href}` };
  const why = (await heard(p)).connected
    ? "The person's laptop is connected but has not answered yet. The request still runs:"
    : "The person's laptop is not connected (asleep, or Mail Room is not running there). The request waits:";
  return {
    code: forTool ? NOT_OPEN_YET : 0,
    text:
      `${why} the page opens by itself if the laptop takes it within 10 minutes, ` +
      `after that it is dropped. Do not run this again for the same address. ` +
      `"mailroom status" shows how it ended.\nAddress: ${address.href}`,
  };
}
