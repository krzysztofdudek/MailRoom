import { AWAY_AFTER, ENDED_KEPT, OPEN_LASTS, what } from '../domain/talk.ts';
import type { Answer, Request } from '../domain/talk.ts';
import { isLaptop } from '../domain/laptop.ts';
import type { Clock } from '../ports/clock.ts';
import type { Files } from '../ports/files.ts';
import type { Listeners } from '../ports/listeners.ts';
import type { Line } from '../ports/line.ts';
import type { Network } from '../ports/network.ts';
import type { Pages } from '../ports/pages.ts';
import type { Mailbox } from '../ports/mailbox.ts';
import type { Programs } from '../ports/programs.ts';
import type { SettingsFile } from '../ports/settings.ts';

export type HostPorts = {
  system: string;
  clock: Clock;
  mailbox: Mailbox;
  files: Files;
  listeners: Listeners;
  pages: Pages;
  network: Network;
  programs: Programs;
  settings: SettingsFile;
};

export type Said = { code: number; text: string };
export const refuse = (text: string): Said => ({ code: 1, text });

export const onLaptop = async (p: HostPorts) => isLaptop(p.system, await p.settings.read());

export async function heard(p: HostPorts) {
  const last = await p.mailbox.heard();
  if (!last) return { connected: false, ago: undefined };
  const ago = p.clock.now() - last.at;
  return { connected: ago < AWAY_AFTER && last.alive, ago };
}

export async function end(p: HostPorts, id: string, request: Request | undefined, given: Answer) {
  await p.mailbox.answer(id, { ...given, what: request ? what(request) : 'a damaged request', at: p.clock.now() });
  await p.files.withdraw(id);
}

export const STOPPED = 'Not taken: the command that asked was stopped.';

/** What has run out leaves the disk, with the address it holds. */
export async function sweep(p: HostPorts) {
  for (const { id, request } of await p.mailbox.waiting()) {
    if (request?.kind === 'take' && !(await p.files.waited(id))) await end(p, id, request, { ok: false, text: STOPPED });
    else if (!request) await end(p, id, request, { ok: false, text: 'Not done: the file of this request was damaged. Run the command again.' });
    else if (request.kind === 'open' && p.clock.now() - request.created > OPEN_LASTS)
      await end(p, id, request, { ok: false, text: 'Not opened. The laptop was away for longer than 10 minutes. Start the sign-in again.' });
  }
  for (const id of await p.files.abandoned()) await p.files.drop(id);
  for (const old of await p.mailbox.ended()) if (p.clock.now() - old.at > ENDED_KEPT) await p.mailbox.forget(old.id);
}
