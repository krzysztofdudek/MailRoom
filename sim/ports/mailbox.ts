import { readRequest } from '../../src/domain/talk.ts';
import type { Ended, Request } from '../../src/domain/talk.ts';
import type { Mailbox } from '../../src/ports/mailbox.ts';
import type { Program } from './clock.ts';

export type Mail = {
  requests: Map<string, Request | 'damaged'>;
  answers: Map<string, Ended>;
  beat?: { at: number; by: Program };
  listener?: object;
  /** Every request ever posted, and every answer a command took: for what must always hold. */
  posted: Set<string>;
  taken: Set<string>;
};

export const emptyMail = (): Mail => ({ requests: new Map(), answers: new Map(), posted: new Set(), taken: new Set() });

export function simulatedMailbox(mail: Mail, program: Program, stir: () => void, root: string): Mailbox {
  return {
    prepare: async () => ({ data: `${root}/data` }),
    async post(request) {
      await program.step('mailbox.post');
      mail.requests.set(request.id, structuredClone(request));
      mail.posted.add(request.id);
      stir();
    },
    async waiting() {
      return [...mail.requests].sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, request]) => ({
        id,
        request: request === 'damaged' ? undefined : readRequest(structuredClone(request)),
      }));
    },
    async answer(id, ended) {
      await program.step('mailbox.answer');
      mail.answers.set(id, { ...ended });
      mail.requests.delete(id);
      stir();
    },
    async takeAnswer(id) {
      const given = mail.answers.get(id);
      if (!given) return;
      mail.answers.delete(id);
      mail.taken.add(id);
      return { ok: given.ok, text: given.text };
    },
    ended: async () => [...mail.answers].map(([id, ended]) => ({ ...ended, id })),
    async forget(id) {
      mail.answers.delete(id);
      mail.taken.add(id);
    },
    async beat(at) {
      mail.beat = { at, by: program };
      stir();
    },
    heard: async () => mail.beat && { at: mail.beat.at, alive: mail.beat.by.alive },
    async silence() {
      mail.beat = undefined;
      stir();
    },
    async claim() {
      const token = {};
      mail.listener = token;
      stir();
      return async () => mail.listener === token;
    },
    claimed: async () => !!mail.listener,
  };
}
