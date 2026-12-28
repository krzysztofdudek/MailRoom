// Moves a world by hand: one move per line on standard input. `node sim/main.ts play <journal>` plays one again.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { MOVES, openWorld } from './world.ts';

const [mode, path] = process.argv.slice(2);
const world = openWorld();
await world.ready();

async function act(line: string) {
  console.log(`> ${line}`);
  try {
    const out = await world.do(line);
    if (out) console.log(out);
  } catch (error) {
    console.log((error as Error).message);
  }
}

if (mode === 'play' && path) {
  for (const line of readFileSync(path, 'utf8').split('\n').filter(Boolean)) await act(line);
} else if (!mode) {
  const journal = join(mkdtempSync(join(tmpdir(), 'mail-room-world-')), 'journal');
  console.log(`Desk, Attic and Cellar, with nothing real behind them. The moves:\n${MOVES}\njournal in ${journal}`);
  for await (const line of createInterface({ input: process.stdin })) {
    if (!line.trim()) continue;
    await act(line.trim());
    writeFileSync(journal, `${world.journal.join('\n')}\n`);
  }
} else {
  console.log('node sim/main.ts [play <journal>]');
  process.exitCode = 2;
}
