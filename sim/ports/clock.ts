import type { Clock } from '../../src/ports/clock.ts';
import { settled } from '../pace.ts';
import type { Pace } from '../pace.ts';

/** One made-up computer: its clock may be off, and while it sleeps nothing on it wakes. */
export type Computer = { offset: number; asleep: boolean };

/** One program that runs on a computer. A killed one never goes on. */
export type Program = {
  computer: Computer;
  id: number;
  alive: boolean;
  /** Passes a slow or a saving operation, which can be held. Never returns in a killed program. */
  step(operation: string): Promise<void>;
};

type Due = { at: number; program: Program; run(): void };
type Waiter = { until: number; program: Program; condition(): boolean | Promise<boolean>; end(yes: boolean): void };

export function makeCalendar(pace: Pace, start: number) {
  let now = start;
  let processes = 0;
  let ids = 0;
  const timers = new Set<Due>();
  const waiters = new Set<Waiter>();
  const awake = (p: Program) => p.alive && !p.computer.asleep;

  /** Lets everyone who waits for something to be so look again. */
  function stir() {
    for (const waiter of waiters)
      if (awake(waiter.program))
        void Promise.resolve(waiter.condition()).then((yes) => {
          if ((yes || now >= waiter.until) && awake(waiter.program) && waiters.delete(waiter)) waiter.end(yes);
        });
  }

  async function passUntil(target: number) {
    for (;;) {
      const due = [...timers].filter((t) => awake(t.program)).map((t) => t.at);
      const ending = [...waiters].filter((w) => awake(w.program)).map((w) => w.until);
      const next = Math.min(...due, ...ending);
      if (!(next <= target)) break;
      now = Math.max(now, next);
      for (const timer of [...timers]) if (timer.at <= now && awake(timer.program) && timers.delete(timer)) timer.run();
      stir();
      await settled();
    }
  }

  const clock = (program: Program): Clock => {
    const mine = () => now + program.computer.offset;
    /** How often in a row a wait was over at once: a loop that does this without end takes a whole core. */
    let restless = 0;
    const after = (ms: number, run: () => void) => {
      const timer = { at: now + ms, program, run };
      timers.add(timer);
      return () => void timers.delete(timer);
    };
    return {
      now: mine,
      after,
      pause: (ms) => new Promise((done) => void after(ms, done)),
      async wait(condition, until) {
        if (await condition()) {
          if (++restless > 1000) throw new Error('a program never rests: what it waits for is so, again and again');
          return true;
        }
        restless = 0;
        if (mine() >= until) return false;
        return new Promise((end) => void waiters.add({ until: until - program.computer.offset, program, condition, end }));
      },
      newId: () => `${program.id}-${(++ids).toString(16).padStart(8, '0')}`,
    };
  };

  return {
    now: () => now,
    stir,
    clock,
    start(computer: Computer): Program {
      const program: Program = {
        computer,
        id: ++processes,
        alive: true,
        async step(operation) {
          if (program.alive) await pace.take(operation);
          if (!program.alive) await new Promise(() => {});
        },
      };
      return program;
    },
    kill(program: Program) {
      program.alive = false;
      for (const timer of timers) if (timer.program === program) timers.delete(timer);
      for (const waiter of waiters) if (waiter.program === program) waiters.delete(waiter);
    },
    /** How many timers a program has. */
    timersOf: (program: Program) => [...timers].filter((timer) => timer.program === program).length,
    async advance(ms: number) {
      const target = now + ms;
      await passUntil(target);
      now = target;
      stir();
      await settled();
    },
    /** What a sleeping computer missed happens at once, as far as it is due. */
    async wake(computer: Computer) {
      computer.asleep = false;
      await passUntil(now);
      stir();
      await settled();
    },
  };
}

export type Calendar = ReturnType<typeof makeCalendar>;
