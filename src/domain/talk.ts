import { isId } from './names.ts';

export const BEAT_EVERY = 15_000;
export const AWAY_AFTER = 40_000;
export const OPEN_LASTS = 10 * 60_000;
export const DONE_KEPT = 30 * 24 * 3600_000;
export const ENDED_KEPT = 24 * 3600_000;
const MAX_LINE = 64 * 1024;

export type Request = { id: string; created: number } & (
  | { kind: 'open'; url: string }
  | { kind: 'give'; name: string }
  | { kind: 'show'; port: number; to: string }
  | { kind: 'hide'; port: number }
  | { kind: 'take'; name?: string }
);
export type Answer = { ok: boolean; text: string };
export type Ended = Answer & { what: string; at: number };
/** `ports`: those that have to be forwarded while this answer is true. */
export type Given = Answer & { ports?: number[] };
export type Done = Record<string, Given & { at: number }>;

export const isDone = (v: unknown): v is Done =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((e) => typeof e?.text === 'string' && typeof e.at === 'number');

export function readRequest(raw: any): Request | undefined {
  if (!raw || !isId(raw.id)) return;
  if (['open', 'give', 'show', 'hide', 'take'].includes(raw.kind)) return raw;
}

export function what(r: Request) {
  if (r.kind === 'give') return `give "${r.name}"`;
  if (r.kind === 'show') return `show port ${r.port}`;
  if (r.kind === 'hide') return `stop showing port ${r.port}`;
  if (r.kind === 'take') return r.name === undefined ? 'list what lies for agents' : `take "${r.name}"`;
  return `open a page at ${URL.parse(r.url)?.host}`;
}

export const age = (ms: number) => (ms < 120_000 ? `${Math.round(ms / 1000)} s` : `${Math.round(ms / 60_000)} min`);

export function lineReader(take: (message: any) => void) {
  let held = '';
  let tooLong = false;
  return (chunk: string) => {
    const parts = chunk.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (!tooLong) held += parts[i];
      if (held.length > MAX_LINE) {
        held = '';
        tooLong = true;
      }
      if (i === parts.length - 1) break;
      let message: unknown;
      try {
        if (!tooLong) message = JSON.parse(held);
      } catch {
        // The other side is not trusted: a line that is no JSON is dropped, as a too long one is.
      }
      held = '';
      tooLong = false;
      if (message && typeof message === 'object') take(message);
    }
  };
}
