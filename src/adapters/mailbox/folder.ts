import { linkSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { isPort, isId } from '../../domain/names.ts';
import { readRequest } from '../../domain/talk.ts';
import type { Shown } from '../../domain/shown.ts';
import type { Ended } from '../../domain/talk.ts';
import type { Mailbox, Waiting } from '../../ports/mailbox.ts';
import { alive, folder, readJson, readText, writeJson, writeText } from '../files/store.ts';

let claims = 0;

export function folderMailbox(root: string): Mailbox {
  const data = join(root, 'data');
  const requests = join(data, 'requests');
  const answers = join(data, 'answers');
  const beat = join(data, 'beat');
  const listener = join(data, 'listener');
  const shown = join(data, 'shown');
  const refused = join(data, 'refused.json');
  const name = join(data, 'name');
  const file = (where: string, id: string) => join(where, `${id}.json`);
  const prepare = () => [data, requests, answers, shown].forEach(folder);
  const stems = (where: string) => {
    let names: string[];
    try {
      names = readdirSync(where).sort();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
      return [];
    }
    return names.filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5));
  };
  const ids = (where: string) => stems(where).filter(isId);
  /** Another command may take the file away at any moment; a damaged one reads as nothing. */
  const read = (path: string) => {
    try {
      return readJson(path);
    } catch {
      // Files here are written whole, so a damaged one was touched by hand: the caller is told that it cannot be read.
      return null;
    }
  };

  return {
    async prepare() {
      try {
        prepare();
        return { data };
      } catch (e) {
        // Whatever stops it, the agent is told in these words what to mend.
        return { refused: `Requests cannot be written under ${data} (${(e as Error).message}): make that folder yours and writable.` };
      }
    },
    async post(request) {
      prepare();
      writeJson(file(requests, request.id), request);
    },
    async waiting() {
      const held: Waiting[] = [];
      for (const id of ids(requests)) {
        const raw = read(file(requests, id));
        if (raw !== undefined) held.push({ id, request: readRequest(raw) });
      }
      return held;
    },
    async answer(id, ended) {
      prepare();
      writeJson(file(answers, id), ended);
      rmSync(file(requests, id), { force: true });
    },
    async takeAnswer(id) {
      const given = read(file(answers, id));
      if (!given) return;
      rmSync(file(answers, id), { force: true });
      return { ok: given.ok === true, text: String(given.text) };
    },
    async ended() {
      return ids(answers).flatMap((id) => {
        const given = read(file(answers, id));
        return given ? [{ ...(given as Ended), id }] : [];
      });
    },
    async forget(id) {
      rmSync(file(answers, id), { force: true });
    },
    async beat(at) {
      prepare();
      writeJson(beat, { at, pid: process.pid });
    },
    async heard() {
      const last = read(beat);
      return last ? { at: last.at, alive: alive(last.pid) } : undefined;
    },
    async silence() {
      rmSync(beat, { force: true });
    },
    async claim() {
      prepare();
      const token = `${process.pid}-${++claims}`;
      writeText(listener, token);
      return async () => readText(listener) === token;
    },
    claimed: async () => readText(listener) !== undefined,
    async show(entry) {
      prepare();
      const beside = join(shown, `${entry.port}.${process.pid}.${++claims}.new`);
      writeJson(beside, entry);
      try {
        // Unlike a rename, a link never replaces what is there.
        linkSync(beside, file(shown, String(entry.port)));
        return true;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
        return false;
      } finally {
        rmSync(beside, { force: true });
      }
    },
    // Beside the entry, so that nothing brings back one that was just taken away.
    async made(port, id) {
      prepare();
      writeText(join(shown, `${port}.made`), id);
    },
    async hide(port) {
      rmSync(file(shown, String(port)), { force: true });
      rmSync(join(shown, `${port}.made`), { force: true });
    },
    async shown() {
      return stems(shown)
        .flatMap((stem) => {
          const entry = read(file(shown, stem));
          if (!entry || !isPort(entry.port)) return [];
          const made = readText(join(shown, `${stem}.made`)) === entry.id;
          return [(made ? { ...entry, made } : entry) as Shown];
        })
        .sort((a, b) => a.port - b.port);
    },
    async refused(list) {
      prepare();
      writeJson(refused, list);
    },
    refusals: async () => read(refused) || [],
    async named(value) {
      prepare();
      writeText(name, value);
    },
    name: async () => readText(name),
  };
}
