import { age, what } from '../domain/talk.ts';
import { heard, sweep } from './common.ts';
import { linkOf } from './show.ts';
import type { HostPorts } from './common.ts';

/** Says what it sees into `said`, and returns what keeps this side from working. */
export async function hostStatus(p: HostPorts, said: string[]): Promise<string | undefined> {
  const ready = await p.mailbox.prepare();
  if ('refused' in ready) return ready.refused;
  await sweep(p);
  const laptop = await heard(p);
  said.push(
    laptop.connected
      ? `Laptop: connected, last heard ${age(laptop.ago!)} ago.`
      : `Laptop: not connected${laptop.ago === undefined ? '' : `, last heard ${age(laptop.ago)} ago`}. That is normal while it sleeps.`,
  );
  const held = (await p.mailbox.waiting()).flatMap(({ request }) => (request ? [request] : []));
  said.push(held.length ? `Waiting for the laptop: ${held.length}` : 'Nothing waits for the laptop.');
  for (const r of held) said.push(`  ${what(r)}, asked ${age(p.clock.now() - r.created)} ago`);
  const refusals = await p.mailbox.refusals();
  for (const s of await p.mailbox.shown()) {
    const trouble = s.way === 'laptop' ? refusals.find((f) => f.port === s.port) : undefined;
    said.push(`Shown: ${s.port}  ${(await linkOf(p, s)) ?? 'no link yet'}${trouble ? `  (${trouble.text})` : ''}`);
  }
  const ended = (await p.mailbox.ended()).sort((a, b) => b.at - a.at);
  if (ended.length) said.push('Ended in the last day:');
  for (const e of ended) said.push(`  ${e.what}, ${age(p.clock.now() - e.at)} ago: ${e.text}`);
}
