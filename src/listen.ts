import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkAddress } from './address.ts';
import { AWAY_AFTER, isId, isPort, lines, paths, writeJson } from './common.ts';
import type { Request } from './common.ts';
import { answer, beatFile, forgetOldAnswers, listenerFile, prepare, waiting } from './mailbox.ts';
import { listening } from './ports.ts';

function whyGone(request: Request): string | undefined {
  if (request.kind === 'give') {
    if (existsSync(join(paths.give, request.id, 'item'))) return;
    return `Not given: "${request.name}" was moved or deleted before the laptop could fetch it. Run "mailroom give" again.`;
  }
  const address = checkAddress(request.url);
  if ('refused' in address || !address.ports.every(listening))
    return 'The page was not opened: the program that waited for this sign-in has stopped. Start the sign-in again.';
}

export function listen() {
  prepare();
  forgetOldAnswers();
  const token = randomBytes(8).toString('hex');
  writeFileSync(listenerFile, token, { mode: 0o600 });
  const mine = () => {
    try {
      return readFileSync(listenerFile, 'utf8') === token;
    } catch {
      return false;
    }
  };
  const send = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`);
  const sent = new Set<string>();
  const watched = new Set<number>();
  let heard = Date.now();
  let greeted = false;

  const end = () => {
    if (mine()) rmSync(beatFile, { force: true });
    process.exit(0);
  };
  process.stdin.on('end', end).on('error', end);
  process.stdout.on('error', end);

  lines(process.stdin, (message) => {
    if (!mine()) return end();
    heard = Date.now();
    writeJson(beatFile, { at: heard, pid: process.pid });
    if (message.t === 'hello') greeted = true;
    if (message.t === 'watch' && isPort(message.port)) watched.add(message.port);
    if (message.t === 'answer' && isId(message.id) && typeof message.text === 'string')
      answer(message.id, { ok: message.ok === true, text: message.text });
  });

  send({ t: 'ready', data: paths.data });

  setInterval(() => {
    if (!mine() || Date.now() - heard > 3 * AWAY_AFTER) return end();
    if (!greeted || Date.now() - heard > AWAY_AFTER) return;
    for (const request of waiting()) {
      if (sent.has(request.id)) continue;
      const gone = whyGone(request);
      if (gone) {
        answer(request.id, { ok: false, text: gone });
        continue;
      }
      sent.add(request.id);
      send({ t: 'request', request });
    }
    for (const port of watched) {
      if (listening(port)) continue;
      watched.delete(port);
      send({ t: 'closed', port });
    }
  }, 250);
}
