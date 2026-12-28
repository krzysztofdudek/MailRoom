import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { AWAY_AFTER, OPEN_LASTS, alive, folder, isId, paths, readJson, writeJson } from './common.ts';
import type { Answer, Request } from './common.ts';

export const beatFile = join(paths.data, 'beat');
export const listenerFile = join(paths.data, 'listener');
const requestFile = (id: string) => join(paths.requests, `${id}.json`);
const answerFile = (id: string) => join(paths.answers, `${id}.json`);

export function prepare() {
  for (const path of [paths.data, paths.requests, paths.answers, paths.give]) folder(path);
}

export function post(request: Request) {
  writeJson(requestFile(request.id), request);
}

export function drop(id: string) {
  rmSync(requestFile(id), { force: true });
  rmSync(join(paths.give, id), { recursive: true, force: true });
}

export function waiting(now = Date.now()): Request[] {
  let names: string[];
  try {
    names = readdirSync(paths.requests).sort();
  } catch {
    return [];
  }
  const held: Request[] = [];
  for (const name of names) {
    const id = name.replace(/\.json$/, '');
    if (!name.endsWith('.json') || !isId(id)) continue;
    const request = readJson(requestFile(id)) as Request | undefined;
    if (!request) continue;
    if (request.kind === 'open' && now - request.created > OPEN_LASTS) drop(id);
    else held.push(request);
  }
  return held;
}

export function answer(id: string, given: Answer) {
  writeJson(answerFile(id), given);
  drop(id);
}

export function takeAnswer(id: string): Answer | undefined {
  const given = readJson(answerFile(id));
  if (given) rmSync(answerFile(id), { force: true });
  return given;
}

export function forgetOldAnswers() {
  for (const name of readdirSync(paths.answers)) {
    const path = join(paths.answers, name);
    try {
      if (Date.now() - statSync(path).mtimeMs > 24 * 3600_000) rmSync(path, { force: true });
    } catch {}
  }
}

export function laptopHeard(now = Date.now()): { connected: boolean; ago?: number } {
  const beat = readJson(beatFile);
  if (!beat) return { connected: false };
  const ago = now - beat.at;
  return { connected: ago < AWAY_AFTER && alive(beat.pid), ago };
}
