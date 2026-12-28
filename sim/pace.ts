/**
 * How long an operation takes in the simulator, and holding one: it starts, stands still and goes on when it is
 * released. This is the one file of the simulator that touches a timer.
 */
export type Pace = {
  take(operation: string): Promise<void>;
  /** The next such operation that starts stands still. */
  hold(operation: string): void;
  /** The one that has stood longest goes on. */
  release(operation: string): void;
  /** Resolves when such an operation stands still. */
  reached(operation: string): Promise<void>;
  /** Whether one stands still now. */
  stands(operation: string): boolean;
};

type Gate = { reached: PromiseWithResolvers<void>; released: PromiseWithResolvers<void>; taken: boolean };

export function makePace(): Pace {
  const gates = new Map<string, Gate[]>();
  const gatesOf = (operation: string) => gates.get(operation) ?? (gates.set(operation, []).get(operation) as Gate[]);
  const oldest = (operation: string) => {
    const gate = gatesOf(operation)[0];
    if (!gate) throw new Error(`nothing holds ${operation}`);
    return gate;
  };
  return {
    async take(operation) {
      const gate = gatesOf(operation).find(({ taken }) => !taken);
      if (!gate) return;
      gate.taken = true;
      gate.reached.resolve();
      await gate.released.promise;
    },
    hold(operation) {
      gatesOf(operation).push({ reached: Promise.withResolvers(), released: Promise.withResolvers(), taken: false });
    },
    release(operation) {
      oldest(operation).released.resolve();
      gatesOf(operation).shift();
    },
    reached: (operation) => oldest(operation).reached.promise,
    stands: (operation) => !!gatesOf(operation)[0]?.taken,
  };
}

/** Resolves when everything that can go on without time passing has done so. */
export const settled = () => new Promise<void>((done) => setImmediate(done));
