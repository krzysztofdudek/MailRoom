import { checkAddress } from '../domain/address.ts';
import { listing } from '../domain/listing.ts';
import { isId, isPort, namedAs, plainName } from '../domain/names.ts';
import type { Host } from '../domain/settings.ts';
import { DONE_KEPT } from '../domain/talk.ts';
import type { Answer, Done, Given } from '../domain/talk.ts';
import type { Box } from '../ports/box.ts';
import type { Browser } from '../ports/browser.ts';
import type { Clock } from '../ports/clock.ts';
import type { Finished } from '../ports/finished.ts';
import type { Connection } from '../ports/hosts.ts';
import type { Listeners } from '../ports/listeners.ts';
import type { Service } from '../ports/service.ts';
import { forwards } from './forwards.ts';
import type { Refusal } from './forwards.ts';

export type Peer = { host: Host; connection?: Connection; data?: string };

export type DeskPorts = { clock: Clock; browser: Browser; box: Box; finished: Finished; listeners: Listeners; service: Service };

export function requests(p: DeskPorts, box: string) {
  const jobs = new Map<string, Promise<void>>();
  /** Those of `jobs` whose host does not want them any more. */
  const dropped = new Set<string>();
  const held = forwards(p);
  let done: Done | undefined;
  let writing: Promise<unknown> = Promise.resolve();
  let reading: Promise<unknown> = Promise.resolve();

  /** One reader at a time: a second read would replace what has been added since the first. */
  function record(): Promise<Done> {
    const next = reading.then(async () => {
      if (done) return done;
      const kept = await p.finished.read();
      if (kept.aside) p.service.log(`What was finished could not be read. It is put aside as ${kept.aside}, and the record begins empty.`);
      return (done = kept.done);
    });
    reading = next.catch(p.service.fault);
    return next;
  }

  const why = (refused: Refusal, port: number) => {
    if (refused === 'failed') return `port ${port} could not be forwarded to the laptop. Run this again.`;
    if (refused === 'taken') return `port ${port} is already in use on the laptop. Start the program or the sign-in again on another port.`;
    return `port ${port} of the laptop shows ${refused.elsewhere} of this computer. End that first with "mailroom show --off ${port}".`;
  };

  async function open(peer: Peer, from: Connection, request: any): Promise<Given | undefined> {
    const no = (text: string): Answer => ({ ok: false, text: `Not opened on the person's laptop: ${text}` });
    if (peer.connection !== from) return;
    const address = checkAddress(request.url);
    if ('refused' in address) return no(address.refused);
    const forwarding = await held.signIn(peer, from, address.ports, true);
    if (forwarding.refused === 'changed') return;
    if (forwarding.refused) return no(why(forwarding.refused, forwarding.port));

    if (!(await p.browser.open(address.href))) {
      await forwarding.undo!();
      return no('the laptop could not start a browser. Give the person the address below.');
    }
    const forwarded = address.ports.length
      ? ` Port ${address.ports.join(', ')} of this computer is forwarded to the laptop for as long as it listens, 10 minutes at most.`
      : '';
    return { ok: true, text: `Opened in the browser on the person's laptop.${forwarded}`, ports: address.ports };
  }

  async function give(peer: Peer, from: Connection, data: string | undefined, request: any): Promise<Answer | undefined> {
    const no = (text: string): Answer => ({ ok: false, text: `Not given: ${text}` });
    if (!plainName(request.name)) return no('the laptop does not accept that name. Give the file another one.');
    let staging: string | undefined;
    try {
      staging = await p.box.stage(box);
      if (peer.connection !== from || !data) return;
      const fetched = await from.fetch(data, request.id, staging);
      if (fetched === 'cut') return;
      if (fetched !== 'ok') return no(`${fetched.problem} Run "mailroom give" again once that is mended.`);
      const { path, left } = await p.box.place(box, staging, peer.host.name, request.name);
      const links = left ? ` ${left} symbolic link(s) or special files were left out.` : '';
      return { ok: true, text: `Given. It is on the person's laptop at ${path}${links}` };
    } catch (e) {
      // A full disk or a folder that may not be written is for the agent to hear, in these words.
      return no(`the laptop could not put it into its box (${(e as Error).message}).`);
    } finally {
      if (staging) await p.box.discard(staging);
    }
  }

  /** The list of what lies for agents, or one of it sent over. */
  async function lend(peer: Peer, from: Connection, data: string | undefined, key: string, request: any): Promise<Answer | undefined> {
    const no = (text: string): Answer => ({ ok: false, text: `Not taken: ${text}` });
    const { name } = request;
    if (name !== undefined && !plainName(name)) return no('the laptop does not accept that name.');
    try {
      const folder = await p.box.forAgents(box, peer.host.name);
      const lying = await p.box.lies(box, peer.host.name);
      if (name === undefined) return { ok: true, text: listing(lying, folder) };
      const one = namedAs(lying, name, (l) => l.name);
      if (!one) return no(`there is no "${name}" in ${folder}. "mailroom take" lists what is there.`);
      if (peer.connection !== from || !data || dropped.has(key)) return;
      const sent = await from.deliver(one.path, data, request.id);
      if (sent === 'cut') return;
      if (sent !== 'ok') return no(`${sent.problem} Run this again once that is mended.`);
      return { ok: true, text: one.left ? ` ${one.left} symbolic link(s) or special files were left out.` : '' };
    } catch (e) {
      // A folder that may not be read is for the agent to hear, in these words.
      return no(`the laptop could not read its box (${(e as Error).message}).`);
    }
  }

  async function remember(key: string, given: Given) {
    const old = p.clock.now() - DONE_KEPT;
    done![key] = { ok: given.ok, text: given.text, ports: given.ports, at: p.clock.now() };
    for (const [k, v] of Object.entries(done!)) if (v.at < old) delete done![k];
    const next = writing.then(() => p.finished.write(done!));
    writing = next.catch(p.service.fault);
    await next;
  }

  /** A show or an end of it: doing it twice changes nothing, so it is not remembered. Handled in the order they came. */
  async function shows(peer: Peer, from: Connection, request: any) {
    const answer = (ok: boolean, text: string) => {
      if (peer.connection === from) from.send({ t: 'answer', id: request.id, ok, text });
    };
    if (request.kind === 'hide') {
      if (!isPort(request.port)) return;
      if ((await held.hide(peer, from, request.port)) !== 'changed') answer(true, `Port ${request.port} is not shown any more.`);
      return;
    }
    const one = held.target(request.port, request.to);
    if (!one) return answer(false, 'Not shown: the laptop does not accept that port or address.');
    const made = await held.show(peer, from, one.port, one.to);
    if (made === 'changed') return;
    if (made === 'shown') return answer(true, `Shown on the person's laptop at port ${one.port}.`);
    const text =
      made === 'failed'
        ? `port ${one.port} could not be forwarded to the laptop. Run this again.`
        : made === 'taken'
          ? `port ${one.port} is already in use on the laptop. Pick another port.`
          : `a sign-in is using port ${one.port} on the laptop. Pick another port, or try again in 10 minutes.`;
    answer(false, `Not shown: ${text}`);
  }

  function take(peer: Peer, message: any): Promise<void> {
    // What the message came over. After any wait the peer may have another one, and what was done for this one is gone.
    const from = peer.connection;
    if (!from) return Promise.resolve();
    if (message.t === 'closed' && isPort(message.port)) return held.closed(peer, message.port);
    if (message.t === 'shown') return held.shown(peer, from, message.ports).catch(p.service.fault);
    if (message.t === 'dropped' && isId(message.id)) {
      const key = `${peer.host.name}/${message.id}`;
      if (jobs.has(key)) {
        dropped.add(key);
        from.drop(message.id);
      }
      return Promise.resolve();
    }
    const request = message.t === 'request' ? message.request : undefined;
    if (!request || !isId(request.id)) return Promise.resolve();
    const key = `${peer.host.name}/${request.id}`;
    const data = peer.data;
    if (request.kind === 'show' || request.kind === 'hide') return shows(peer, from, request).catch(p.service.fault);
    if (request.kind !== 'open' && request.kind !== 'give' && request.kind !== 'take') return Promise.resolve();
    const job: Promise<void> = (jobs.get(key) ?? Promise.resolve())
      .then(async () => {
        if (request.kind === 'take') {
          // Wanted now or not at all, and doing it again changes nothing: it is not remembered.
          const lent = await lend(peer, from, data, key, request);
          if (lent && peer.connection === from && !dropped.has(key)) from.send({ t: 'answer', id: request.id, ...lent });
          return;
        }
        await record();
        let given: Given | undefined = done![key];
        if (!given) {
          given = request.kind === 'give' ? await give(peer, from, data, request) : await held.inTurn(() => open(peer, from, request));
          if (!given) return;
          await remember(key, given);
        }
        let { ok, text } = given;
        // A sign-in counts as opened only while its forward stands. When it cannot be answered now, the request
        // comes again over the next connection, and is forwarded there without a second page.
        const ports = given.ports;
        if (ports?.length) {
          const forwarding = await held.inTurn(async () =>
            peer.connection === from ? held.signIn(peer, from, ports, false) : { refused: 'changed' as const, port: 0 },
          );
          if (forwarding.refused === 'changed') return;
          if (forwarding.refused) {
            ok = false;
            text = `The page was opened on the person's laptop, but ${why(forwarding.refused, forwarding.port)}`;
          }
        }
        if (peer.connection === from) from.send({ t: 'answer', id: request.id, ok, text });
      })
      .catch(p.service.fault)
      .finally(() => {
        if (jobs.get(key) !== job) return;
        jobs.delete(key);
        dropped.delete(key);
      });
    jobs.set(key, job);
    return job;
  }

  return {
    take,
    ports: held.ports,
    again: held.again,
    lost: held.lost,
    busy: (peer: Peer) => [...jobs.keys()].filter((key) => key.startsWith(`${peer.host.name}/`)).length,
  };
}
