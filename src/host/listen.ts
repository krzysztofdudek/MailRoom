import { checkAddress } from '../domain/address.ts';
import { isId, isPort, plainName } from '../domain/names.ts';
import { AWAY_AFTER, OPEN_LASTS } from '../domain/talk.ts';
import type { Request } from '../domain/talk.ts';
import type { Line } from '../ports/line.ts';
import { end, STOPPED, sweep } from './common.ts';
import type { HostPorts } from './common.ts';

async function whyGone(p: HostPorts, request: Request): Promise<string | undefined> {
  if (request.kind === 'show') {
    if ((await p.mailbox.shown()).some((s) => s.port === request.port && s.to === request.to)) return;
    return `Not shown: port ${request.port} was taken back before the laptop could forward it.`;
  }
  if (request.kind === 'hide') {
    if (!(await p.mailbox.shown()).some((s) => s.port === request.port && s.way === 'laptop')) return;
    return `Port ${request.port} is shown again.`;
  }
  if (request.kind === 'take') return (await p.files.waited(request.id)) ? undefined : STOPPED;
  if (request.kind === 'give') {
    if (await p.files.offered(request.id)) return;
    return `Not given: "${request.name}" was moved or deleted before the laptop could fetch it. Run "mailroom give" again.`;
  }
  const address = checkAddress(request.url);
  const gone = 'The page was not opened: the program that waited for this sign-in has stopped. Start the sign-in again.';
  if ('refused' in address) return gone;
  for (const port of address.ports) if (!(await p.listeners.listening(port))) return gone;
}

export async function listen(p: HostPorts, line: Line): Promise<void> {
  const ready = await p.mailbox.prepare();
  if ('refused' in ready) return;
  await sweep(p);
  const newest = await p.mailbox.claim();
  // What is taken is wanted now or not at all: a request from a connection that is gone goes with it.
  for (const { id, request } of await p.mailbox.waiting())
    if (request?.kind === 'take')
      await end(p, id, request, { ok: false, text: 'Not taken: the connection to the person\'s laptop broke. Run this again when the laptop is back.' });
  const sent = new Set<string>();
  /** Takes sent and not answered. One that no longer waits here is still wanted by nobody over there. */
  const owed = new Set<string>();
  const watched = new Set<number>();
  let heard = p.clock.now();
  let greeted = false;
  let over = false;
  /** Lines are dealt with one after another, in the order they came. */
  let turn = Promise.resolve();

  line.listen(
    (message) => {
      turn = turn.then(async () => {
        if (!(await newest())) return void (over = true);
        heard = p.clock.now();
        await p.mailbox.beat(heard);
        if (message.t === 'hello') {
          if (plainName(message.name)) await p.mailbox.named(message.name);
          const ports = (await p.mailbox.shown()).filter((s) => s.way === 'laptop').map(({ port, to }) => ({ port, to }));
          // In one step: a request sent after this one is newer than the list.
          greeted = true;
          line.send({ t: 'shown', ports });
        }
        if (message.t === 'shown' && Array.isArray(message.failed))
          await p.mailbox.refused(
            message.failed.flatMap((f: any) => (isPort(f?.port) && typeof f.text === 'string' ? [{ port: f.port, text: f.text }] : [])),
          );
        if (message.t === 'watch' && isPort(message.port)) watched.add(message.port);
        if (message.t === 'answer' && isId(message.id) && typeof message.text === 'string') {
          owed.delete(message.id);
          const request = (await p.mailbox.waiting()).find((w) => w.id === message.id)?.request;
          if (request?.kind === 'show') {
            if (message.ok === true) await p.mailbox.refused((await p.mailbox.refusals()).filter((f) => f.port !== request.port));
            // Refused when it was new: it is not shown. What was shown before stays, and the list says what is wrong.
            else if ((await p.mailbox.shown()).some((s) => s.id === request.id)) await p.mailbox.hide(request.port);
          }
          if (request) {
            const gone = request.kind === 'take' && !(await p.files.waited(request.id));
            await end(p, message.id, request, gone ? { ok: false, text: STOPPED } : { ok: message.ok === true, text: message.text });
          }
        }
      });
    },
    () => {
      over = true;
    },
  );
  line.send({ t: 'ready', data: ready.data });

  const here = () => greeted && p.clock.now() - heard <= AWAY_AFTER;
  const unwanted = async () => {
    const waiting = await p.mailbox.waiting();
    return [...owed].filter((id) => !waiting.some((w) => w.id === id));
  };
  const news = async () => {
    if (over || !(await newest()) || p.clock.now() - heard > 3 * AWAY_AFTER) return true;
    for (const { request } of await p.mailbox.waiting()) {
      if (!request || (request.kind === 'open' && p.clock.now() - request.created > OPEN_LASTS)) return true;
      if (here() && !sent.has(request.id)) return true;
      if (request.kind === 'take' && !(await p.files.waited(request.id))) return true;
    }
    if (here() && (await unwanted()).length) return true;
    // Only when it can be told: `closed` goes to a laptop that is heard, and waking for more would never end.
    if (here()) for (const port of watched) if (!(await p.listeners.listening(port))) return true;
    return false;
  };

  while (!over && (await newest()) && p.clock.now() - heard <= 3 * AWAY_AFTER) {
    await sweep(p);
    if (here()) {
      for (const { id, request } of await p.mailbox.waiting()) {
        if (!request || sent.has(id)) continue;
        const gone = await whyGone(p, request);
        if (gone) {
          await end(p, id, request, { ok: false, text: gone });
          continue;
        }
        sent.add(id);
        if (request.kind === 'take') owed.add(id);
        line.send({ t: 'request', request });
      }
      for (const id of await unwanted()) {
        owed.delete(id);
        line.send({ t: 'dropped', id });
      }
      for (const port of watched) {
        if (await p.listeners.listening(port)) continue;
        watched.delete(port);
        line.send({ t: 'closed', port });
      }
    }
    await p.clock.wait(news, p.clock.now() + AWAY_AFTER);
  }
  if (await newest()) await p.mailbox.silence();
}
