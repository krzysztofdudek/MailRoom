import { isPort } from '../domain/names.ts';
import { destination, here, parseTarget } from '../domain/shown.ts';
import { OPEN_LASTS } from '../domain/talk.ts';
import type { Clock } from '../ports/clock.ts';
import type { Connection } from '../ports/hosts.ts';
import type { Listeners } from '../ports/listeners.ts';
import type { Service } from '../ports/service.ts';
import type { Peer } from './requests.ts';

/** A forward lives while something needs it: a sign-in, or that it is shown. */
type Held = { peer: Peer; connection: Connection; to: string; shown: boolean; signIn?: () => void };
/** What one connection of a host wants shown, and what could not be. */
type Wanted = { from: Connection; ports: Map<number, string>; refused: Map<number, string>; said: string };

export type Refusal = 'taken' | 'failed' | { elsewhere: string };

export function forwards(p: { clock: Clock; listeners: Listeners; service: Service }) {
  const held = new Map<number, Held>();
  const wanted = new Map<Peer, Wanted>();
  /** One change at a time, so that two cannot both find the same port free. */
  let turn: Promise<unknown> = Promise.resolve();

  const inTurn = <T>(run: () => Promise<T>) => {
    const next = turn.then(run);
    turn = next.catch(p.service.fault);
    return next;
  };

  async function drop(port: number) {
    const forward = held.get(port);
    if (!forward || forward.shown || forward.signIn) return;
    held.delete(port);
    await forward.connection.cancel(port);
  }

  async function endSignIn(port: number) {
    const forward = held.get(port);
    forward?.signIn?.();
    if (forward) forward.signIn = undefined;
    await drop(port);
  }

  /** The forward of this port to there over `from`, made when it is not there. `changed`: the peer has another connection by now. */
  async function ensure(peer: Peer, from: Connection, port: number, to: string): Promise<Held | 'changed' | Refusal> {
    const forward = held.get(port);
    if (forward?.connection === from) return forward.to === to ? forward : { elsewhere: forward.to };
    const free = !forward && (await p.listeners.free(port));
    const made = free && peer.connection === from && (await from.forward(port, to));
    if (peer.connection !== from) {
      if (made) await from.cancel(port);
      return 'changed';
    }
    if (!made) return free ? 'failed' : 'taken';
    const fresh: Held = { peer, connection: from, to, shown: false };
    held.set(port, fresh);
    return fresh;
  }

  /** `renew` begins the 10 minutes anew. */
  function signsIn(forward: Held, port: number, renew: boolean) {
    if (forward.signIn && !renew) return;
    forward.signIn?.();
    forward.signIn = p.clock.after(OPEN_LASTS, () => void inTurn(() => endSignIn(port)).catch(p.service.fault));
    forward.connection.send({ t: 'watch', port });
  }

  /** The forwards that a sign-in needs. `changed`: nothing of this call is left. */
  async function signIn(peer: Peer, from: Connection, ports: number[], renew: boolean) {
    const added: number[] = [];
    const undo = async () => {
      for (const port of added) if (held.get(port)?.connection === from) await endSignIn(port);
    };
    for (const port of ports) {
      const before = held.get(port)?.signIn;
      const forward = await ensure(peer, from, port, here(port));
      if (forward === 'changed' || typeof forward === 'string' || 'elsewhere' in forward) {
        await undo();
        return { refused: forward, port };
      }
      signsIn(forward, port, renew);
      if (!before) added.push(port);
    }
    return { undo };
  }

  function wantedBy(peer: Peer, from: Connection) {
    let own = wanted.get(peer);
    if (own?.from !== from) wanted.set(peer, (own = { from, ports: new Map(), refused: new Map(), said: '' }));
    return own;
  }

  async function showOne(peer: Peer, from: Connection, port: number, to: string): Promise<'shown' | 'changed' | Refusal> {
    const own = wantedBy(peer, from);
    const forward = await ensure(peer, from, port, to);
    if (forward === 'changed') return 'changed';
    if (typeof forward === 'string' || 'elsewhere' in forward) return forward;
    forward.shown = true;
    own.refused.delete(port);
    return 'shown';
  }

  async function hideOne(peer: Peer, port: number) {
    const forward = held.get(port);
    if (forward?.peer !== peer) return;
    forward.shown = false;
    await drop(port);
  }

  /** Makes the forwards of a host what it wants shown, and says what could not be. */
  async function reconcile(peer: Peer, from: Connection, always: boolean) {
    if (peer.connection !== from) return;
    const own = wantedBy(peer, from);
    for (const [port, forward] of held)
      if (forward.peer === peer && forward.shown && own.ports.get(port) !== forward.to) await hideOne(peer, port);
    own.refused.clear();
    for (const [port, to] of own.ports) {
      const made = await showOne(peer, from, port, to);
      if (made === 'changed') return;
      if (made === 'shown') continue;
      own.refused.set(
        port,
        made === 'failed'
          ? `port ${port} could not be forwarded to the laptop.`
          : `port ${port} is already in use on the laptop. It is forwarded as soon as it is free.`,
      );
    }
    const failed = [...own.refused].map(([port, text]) => ({ port, text }));
    const said = JSON.stringify(failed);
    if (!always && said === own.said) return;
    own.said = said;
    from.send({ t: 'shown', failed });
  }

  const target = (port: unknown, to: unknown) => {
    const parsed = parseTarget(to);
    return isPort(port) && parsed?.scheme === 'http' ? { port, to: destination(parsed, port) } : undefined;
  };

  return {
    inTurn,
    signIn,
    target,
    /** All that a host wants shown from now on. */
    shown(peer: Peer, from: Connection, list: unknown) {
      return inTurn(async () => {
        const own = wantedBy(peer, from);
        own.ports.clear();
        for (const entry of Array.isArray(list) ? list : []) {
          const one = target(entry?.port, entry?.to);
          if (one) own.ports.set(one.port, one.to);
        }
        await reconcile(peer, from, true);
      });
    },
    show(peer: Peer, from: Connection, port: number, to: string) {
      return inTurn(async () => {
        if (peer.connection !== from) return 'changed' as const;
        const made = await showOne(peer, from, port, to);
        if (made === 'shown') wantedBy(peer, from).ports.set(port, to);
        return made;
      });
    },
    hide(peer: Peer, from: Connection, port: number) {
      return inTurn(async () => {
        if (peer.connection !== from) return 'changed' as const;
        const own = wantedBy(peer, from);
        own.ports.delete(port);
        own.refused.delete(port);
        await hideOne(peer, port);
      });
    },
    /** The port on the host stopped listening. */
    closed(peer: Peer, port: number) {
      return inTurn(async () => {
        if (held.get(port)?.peer === peer) await endSignIn(port);
      });
    },
    /** Tries again what could not be forwarded: the port may be free by now. */
    async again() {
      for (const [peer, own] of wanted)
        if (own.refused.size && peer.connection === own.from) await inTurn(() => reconcile(peer, own.from, false));
    },
    ports: (peer: Peer) => [...held].filter(([, forward]) => forward.peer === peer).map(([port]) => port),
    /** The connection is gone and its forwards with it. */
    lost(peer: Peer) {
      wanted.delete(peer);
      for (const [port, forward] of held)
        if (forward.peer === peer) {
          forward.signIn?.();
          held.delete(port);
        }
    },
  };
}
