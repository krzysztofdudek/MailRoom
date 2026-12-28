import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { alive, paths, readJson } from './common.ts';
import type { Request } from './common.ts';
import { readConfig } from './config.ts';
import { laptopHeard, listenerFile, prepare, waiting } from './mailbox.ts';

export const laptopStatusFile = join(paths.data, 'laptop-status.json');

const age = (ms: number) => (ms < 120_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);

const describe = (r: Request) => (r.kind === 'give' ? `give "${r.name}"` : `open a page at ${URL.parse(r.url)?.host}`);

function laptopSide(said: string[]): string | undefined {
  const file = join(paths.config, 'laptop.json');
  said.push('This is the laptop side.');
  try {
    readConfig(readJson(file));
  } catch (e) {
    return `The settings file ${file} is missing or broken (${(e as Error).message}): write it as {"hosts": [{"name": "Attic", "ssh": "attic"}], "box": "~/Box"} and start "mailroom laptop" again.`;
  }
  const state = readJson(laptopStatusFile);
  if (!state || !alive(state.pid) || Date.now() - state.at > 20_000)
    return 'No host is connected because "mailroom laptop" is not running: start it.';
  const down: string[] = [];
  for (const h of state.hosts) {
    const ports = h.ports.length ? `, forwarding port ${h.ports.join(', ')}` : '';
    const busy = h.busy ? `, ${h.busy} in progress` : '';
    said.push(`${h.name}: ${h.connected ? 'connected' : 'not connected'}${ports}${busy}`);
    if (!h.connected) down.push(`${h.name} (${String(h.problem || 'still connecting').replace(/\.$/, '')})`);
  }
  if (down.length)
    return `Cannot reach ${down.join(', ')}: check that it is on and that "ssh" to it works without a password; Mail Room keeps trying by itself.`;
}

function hostSide(said: string[]): string | undefined {
  try {
    prepare();
  } catch (e) {
    return `Requests cannot be written under ${paths.data} (${(e as Error).message}): make that folder yours and writable.`;
  }
  const laptop = laptopHeard();
  said.push(
    laptop.connected
      ? `Laptop: connected, last heard ${age(laptop.ago!)} ago.`
      : `Laptop: not connected${laptop.ago === undefined ? '' : `, last heard ${age(laptop.ago)} ago`}. That is normal while it sleeps.`,
  );
  const held = waiting();
  said.push(held.length ? `Waiting for the laptop: ${held.length}` : 'Nothing waits for the laptop.');
  for (const r of held) said.push(`  ${describe(r)}, asked ${age(Date.now() - r.created)} ago`);
}

export function status(): { code: number; text: string } {
  const said: string[] = [];
  // Only a laptop has settings. A Mac without them is still a laptop, since hosts are Linux.
  const isLaptop = process.platform === 'darwin' || existsSync(paths.config);
  const problems = [
    isLaptop ? laptopSide(said) : undefined,
    !isLaptop || existsSync(listenerFile) ? hostSide(said) : undefined,
  ].filter(Boolean);
  return { code: problems.length ? 1 : 0, text: [...said, ...problems].join('\n') };
}
