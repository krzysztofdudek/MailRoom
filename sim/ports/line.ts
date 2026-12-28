import { lineReader } from '../../src/domain/talk.ts';
import type { Line } from '../../src/ports/line.ts';

/** Both ends of a connection. Each line crosses as text, as over SSH, and arrives a moment later. */
export function pipe(heard: (from: 'host' | 'laptop', message: any) => void = () => {}) {
  let open = true;
  let toHost: (chunk: string) => void = () => {};
  let hostOver = () => {};
  const toLaptop: { take?: (chunk: string) => void } = {};
  const send = (from: 'host' | 'laptop', message: object) => {
    const text = `${JSON.stringify(message)}\n`;
    queueMicrotask(() => {
      if (!open) return;
      heard(from, message);
      (from === 'laptop' ? toHost : toLaptop.take)?.(text);
    });
  };
  const host: Line = {
    send: (message) => send('host', message),
    listen(take, over) {
      toHost = lineReader(take);
      hostOver = over;
      if (!open) over();
    },
  };
  return {
    host,
    laptop: {
      send: (message: object) => send('laptop', message),
      listen: (take: (message: any) => void) => (toLaptop.take = lineReader(take)),
    },
    close() {
      if (!open) return;
      open = false;
      hostOver();
    },
  };
}
