import { checkAddress } from '../domain/address.ts';
import { isId, isPort, plainName } from '../domain/names.ts';
import type { Host } from '../domain/settings.ts';
import { DONE_KEPT, OPEN_LASTS } from '../domain/talk.ts';
import type { Answer, Done, Given } from '../domain/talk.ts';
import type { Box } from '../ports/box.ts';
import type { Browser } from '../ports/browser.ts';
import type { Clock } from '../ports/clock.ts';
import type { Finished } from '../ports/finished.ts';
import type { Connection } from '../ports/hosts.ts';
import type { Listeners } from '../ports/listeners.ts';
import type { Service } from '../ports/service.ts';

export type Peer = { host: Host; connection?: Connection; data?: string };

export type DeskPorts = { clock: Clock; browser: Browser; box: Box; finished: Finished; listeners: Listeners; service: Service };

export function requests(p: DeskPorts, box: string) {
  const jobs = new Map<string, Promise<void>>();
  const forwards = new Map<number, { peer: Peer; connection: Connection; forget: () => void }>();
  let done: Done | undefined;
  /** One page at a time, so that two requests cannot both find the same port free. */
  let opening: Promise<unknown> = Promise.resolve();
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

  async function unforward(port: number) {
    const held = forwards.get(port);
    if (!held) return;
    held.forget();
    forwards.delete(port);
    await held.connection.cancel(port);
  }

  /**
   * Forwards what is not forwarded yet, over the connection `from` alone. `changed`: the peer has another
   * connection by now, or none, and nothing of this call is left.
   */
  async function forward(peer: Peer, from: Connection, ports: number[], renew: boolean) {
    const added: number[] = [];
    const undo = async () => {
      for (const port of added) if (forwards.get(port)?.connection === from) await unforward(port);
    };
    const expire = (port: number) => p.clock.after(OPEN_LASTS, () => void unforward(port).catch(p.service.fault));
    for (const port of ports) {
      const held = forwards.get(port);
      if (held?.connection === from) {
        if (renew) {
          held.forget();
          held.forget = expire(port);
        }
        continue;
      }
      const free = !held && (await p.listeners.free(port));
      const made = free && peer.connection === from && (await from.forward(port));
      if (peer.connection !== from) {
        if (made) await from.cancel(port);
        await undo();
        return 'changed' as const;
      }
      if (!made) {
        await undo();
        return {
          problem: free
            ? `port ${port} could not be forwarded to the laptop. Run this again.`
            : `port ${port} is already in use on the laptop. Start the program or the sign-in again on another port.`,
        };
      }
      forwards.set(port, { peer, connection: from, forget: expire(port) });
      added.push(port);
      from.send({ t: 'watch', port });
    }
    return { undo };
  }

  async function open(peer: Peer, from: Connection, request: any): Promise<Given | undefined> {
    const no = (text: string): Answer => ({ ok: false, text: `Not opened on the person's laptop: ${text}` });
    if (peer.connection !== from) return;
    const address = checkAddress(request.url);
    if ('refused' in address) return no(address.refused);
    const forwarding = await forward(peer, from, address.ports, true);
    if (forwarding === 'changed') return;
    if ('problem' in forwarding) return no(forwarding.problem);

    if (!(await p.browser.open(address.href))) {
      await forwarding.undo();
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

  async function remember(key: string, given: Given) {
    const old = p.clock.now() - DONE_KEPT;
    done![key] = { ok: given.ok, text: given.text, ports: given.ports, at: p.clock.now() };
    for (const [k, v] of Object.entries(done!)) if (v.at < old) delete done![k];
    const next = writing.then(() => p.finished.write(done!));
    writing = next.catch(p.service.fault);
    await next;
  }

  function take(peer: Peer, message: any): Promise<void> {
    if (message.t === 'closed' && isPort(message.port) && forwards.get(message.port)?.connection === peer.connection)
      return unforward(message.port);
    const request = message.t === 'request' ? message.request : undefined;
    if (!request || !isId(request.id) || (request.kind !== 'open' && request.kind !== 'give')) return Promise.resolve();
    const key = `${peer.host.name}/${request.id}`;
    // What the request came over. After any wait the peer may have another one, and what was done for this one is gone.
    const from = peer.connection;
    const data = peer.data;
    if (!from) return Promise.resolve();
    const inTurn = <T>(run: () => Promise<T>) => {
      const turn = opening.then(run);
      opening = turn.catch(p.service.fault);
      return turn;
    };
    const job: Promise<void> = (jobs.get(key) ?? Promise.resolve())
      .then(async () => {
        await record();
        let given: Given | undefined = done![key];
        if (!given) {
          given = request.kind === 'give' ? await give(peer, from, data, request) : await inTurn(() => open(peer, from, request));
          if (!given) return;
          await remember(key, given);
        }
        let { ok, text } = given;
        // A sign-in counts as opened only while its forward stands. When it cannot be answered now, the request
        // comes again over the next connection, and is forwarded there without a second page.
        const ports = given.ports;
        if (ports?.length) {
          const forwarding = await inTurn(async () => (peer.connection === from ? forward(peer, from, ports, false) : 'changed'));
          if (forwarding === 'changed') return;
          if ('problem' in forwarding) {
            ok = false;
            text = `The page was opened on the person's laptop, but ${forwarding.problem}`;
          }
        }
        if (peer.connection === from) from.send({ t: 'answer', id: request.id, ok, text });
      })
      .catch(p.service.fault)
      .finally(() => {
        if (jobs.get(key) === job) jobs.delete(key);
      });
    jobs.set(key, job);
    return job;
  }

  return {
    take,
    ports: (peer: Peer) => [...forwards].filter(([, f]) => f.peer === peer).map(([port]) => port),
    busy: (peer: Peer) => [...jobs.keys()].filter((key) => key.startsWith(`${peer.host.name}/`)).length,
    /** The connection is gone and its forwards with it. */
    lost(peer: Peer) {
      for (const [port, held] of forwards)
        if (held.peer === peer) {
          held.forget();
          forwards.delete(port);
        }
    },
  };
}
