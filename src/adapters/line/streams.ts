import type { Readable, Writable } from 'node:stream';
import { lineReader } from '../../domain/talk.ts';
import type { Line } from '../../ports/line.ts';

export function streamLine(input: Readable, output: Writable): Line {
  return {
    send(message) {
      if (output.writable) output.write(`${JSON.stringify(message)}\n`);
    },
    listen(take, over) {
      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        over();
      };
      input.on('end', end).on('close', end).on('error', end);
      output.on('error', end);
      input.setEncoding('utf8').on('data', lineReader(take));
    },
  };
}
