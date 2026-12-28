import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { pipe } from '../../sim/ports/line.ts';
import { streamLine } from '../../src/adapters/line/streams.ts';
import type { Line } from '../../src/ports/line.ts';

type Side = { line: Line; say(message: object): void; said(): Promise<unknown>; end(): void };

function contract(side: string, make: () => Side) {
  test(`${side} line: carries each message both ways, and says once that the other side is gone`, async () => {
    const { line, say, said, end } = make();
    const got: unknown[] = [];
    const over = Promise.withResolvers<void>();
    const came = Promise.withResolvers<void>();
    let overs = 0;
    line.listen(
      (message) => {
        got.push(message);
        came.resolve();
      },
      () => {
        overs++;
        over.resolve();
      },
    );
    say({ t: 'beat' });
    await came.promise;
    assert.deepEqual(got, [{ t: 'beat' }]);
    const next = said();
    line.send({ t: 'ready', data: '/d' });
    assert.deepEqual(await next, { t: 'ready', data: '/d' });
    end();
    await over.promise;
    assert.equal(overs, 1);
  });
}

contract('simulated', () => {
  const both = pipe();
  const next = Promise.withResolvers<unknown>();
  both.laptop.listen(next.resolve);
  return { line: both.host, say: both.laptop.send, said: () => next.promise, end: both.close };
});
contract('real', () => {
  const input = new PassThrough();
  const output = new PassThrough();
  return {
    line: streamLine(input, output),
    say: (message) => input.write(`${JSON.stringify(message)}\n`),
    said: () => new Promise((done) => output.once('data', (chunk) => done(JSON.parse(String(chunk))))),
    end: () => input.end(),
  };
});
