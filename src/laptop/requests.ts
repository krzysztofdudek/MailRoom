import { checkAddress } from '../domain/address.ts';
import { isId, isPort, plainName } from '../domain/names.ts';
import type { Host } from '../domain/settings.ts';
import { DONE_KEPT, OPEN_LASTS } from '../domain/talk.ts';
import type { Answer, Done } from '../domain/talk.ts';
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
  const forwards = new Map<number, { peer: Peer; forget: () => void }>();
  let done: Done | undefined;
  /** One page at a time, so that two requests cannot both find the same port free. */
  let opening: Promise<unknown> = Promise.resolve();
  let writing: Promise<unknown> = Promise.resolve();

  async function unforward(port: number) {
    const held = forwards.get(port);
    if (!held) return;
    held.forget();
    forwards.delete(port);
    await held.peer.connection?.cancel(port);
  }

  async function open(peer: Peer, request: any): Promise<Answer> {
    const no = (text: string): Answer => ({ ok: false, text: `Not opened on the person's laptop: ${text}` });
    const address = checkAddress(request.url);
    if ('refused' in address) return no(address.refused);
    if (p.clock.now() - request.created > OPEN_LASTS) return no('the request is older than 10 minutes. Start the sign-in again.');

    const added: number[] = [];
    const undo = async () => {
      for (const port of added) await unforward(port);
    };
    const expire = (port: number) => p.clock.after(OPEN_LASTS, () => void unforward(port).catch(p.service.fault));
    for (const port of address.ports) {
      const held = forwards.get(port);
      if (held?.peer === peer) {
        held.forget();
        held.forget = expire(port);
        continue;
      }
      const problem =
        held || !(await p.listeners.free(port))
          ? `port ${port} is already in use on the laptop. Start the program or the sign-in again on another port.`
          : (await peer.connection!.forward(port))
            ? undefined
            : `port ${port} could not be forwarded to the laptop. Run this again.`;
      if (problem) {
        await undo();
        return no(problem);
      }
      forwards.set(port, { peer, forget: expire(port) });
      added.push(port);
      peer.connection!.send({ t: 'watch', port });
    }

    if (!(await p.browser.open(address.href))) {
      await undo();
      return no('the laptop could not start a browser. Give the person the address below.');
    }
    const forwarded = address.ports.length
      ? ` Port ${address.ports.join(', ')} of this computer is forwarded to the laptop for as long as it listens, 10 minutes at most.`
      : '';
    return { ok: true, text: `Opened in the browser on the person's laptop.${forwarded}` };
  }

  async function give(peer: Peer, request: any): Promise<Answer | undefined> {
    const no = (text: string): Answer => ({ ok: false, text: `Not given: ${text}` });
    if (!plainName(request.name)) return no('the laptop does not accept that name. Give the file another one.');
    let staging: string | undefined;
    try {
      staging = await p.box.stage(box);
      const { connection, data } = peer;
      if (!connection || !data) return;
      const fetched = await connection.fetch(data, request.id, staging);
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

  async function remember(key: string, given: Answer) {
    const old = p.clock.now() - DONE_KEPT;
    done![key] = { ok: given.ok, text: given.text, at: p.clock.now() };
    for (const [k, v] of Object.entries(done!)) if (v.at < old) delete done![k];
    const next = writing.then(() => p.finished.write(done!));
    writing = next.catch(p.service.fault);
    await next;
  }

  function take(peer: Peer, message: any): Promise<void> {
    if (message.t === 'closed' && isPort(message.port) && forwards.get(message.port)?.peer === peer)
      return unforward(message.port);
    const request = message.t === 'request' ? message.request : undefined;
    if (!request || !isId(request.id) || (request.kind !== 'open' && request.kind !== 'give')) return Promise.resolve();
    const key = `${peer.host.name}/${request.id}`;
    const job: Promise<void> = (jobs.get(key) ?? Promise.resolve())
      .then(async () => {
        done ??= await p.finished.read();
        let given: Answer | undefined = done[key];
        if (!given) {
          if (request.kind === 'give') given = await give(peer, request);
          else {
            const turn = opening.then(() => open(peer, request));
            opening = turn.catch(p.service.fault);
            given = await turn;
          }
          if (!given) return;
          await remember(key, given);
        }
        peer.connection?.send({ t: 'answer', id: request.id, ok: given.ok, text: given.text });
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
