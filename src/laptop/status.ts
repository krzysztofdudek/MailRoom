import { EXAMPLE, readSettings } from '../domain/settings.ts';
import { age } from '../domain/talk.ts';
import type { LaptopPorts } from './serve.ts';

/** `away`: it mends itself, because the service keeps trying. */
export type Problem = { text: string; away?: boolean };

/** Says what it sees into `said`, and returns what keeps this side from working. */
export async function laptopStatus(p: LaptopPorts, said: string[]): Promise<Problem[]> {
  said.push('This is the laptop side.');
  const file = await p.settings.read();
  const read = 'raw' in file ? readSettings(file.raw, p.home) : { refused: 'broken' in file ? file.broken : 'there is no such file' };
  if ('refused' in read)
    return [{ text: `The settings file ${p.settings.path} is missing or broken (${read.refused}): write it as ${EXAMPLE} and start "mailroom laptop" again.` }];
  const state = await p.service.read();
  if (!state || !state.alive || p.clock.now() - state.at > 20_000) {
    const end = await p.service.failure();
    const last = end ? ` (it last said, ${age(p.clock.now() - end.at)} ago: ${end.words.replace(/\.$/, '')})` : '';
    return [{ text: `No host is connected because "mailroom laptop" is not running${last}: start it.` }];
  }
  const down: string[] = [];
  const absent: string[] = [];
  for (const h of state.hosts) {
    const ports = h.ports.length ? `, forwarding port ${h.ports.join(', ')}` : '';
    const busy = h.busy ? `, ${h.busy} in progress` : '';
    said.push(`${h.name}: ${h.connected ? 'connected' : 'not connected'}${ports}${busy}`);
    if (h.connected) continue;
    if (h.absent) absent.push(`${h.name} has no Mail Room at ${h.absent}. Install it there.`);
    else down.push(`${h.name} (${String(h.problem || 'still connecting').replace(/\.$/, '')})`);
  }
  const problems: Problem[] = absent.map((text) => ({ text }));
  if (down.length) {
    const text = `Cannot reach ${down.join(', ')}: check that it is on and that "ssh" to it works without a password; Mail Room keeps trying by itself.`;
    problems.push({ text, away: true });
  }
  return problems;
}
