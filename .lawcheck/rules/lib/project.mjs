// The names and places of this project that the rules ask for.

/** The types of law.yaml that a rule asks for by name. Lawcheck stops a rule that asks for a type the law does not have. */
export const TYPES = {
  port: 'port',
  adapters: ['adapter', 'adapter-of-time-and-chance'],
  simulatedSide: 'simulated-side',
  contract: 'contract',
  /** Only these may read the environment. Any other type under invented-only is the simulator. */
  tests: ['behaviour-test', 'contract', 'whole-test', 'driver', 'saved-world'],
};

/** The folder of the simulator, known before it has a file. */
export const SIMULATOR = 'sim';

/** Where the four parts of a port lie. A place that ends with a slash is a folder. */
export const PLACES = {
  port: 'src/ports/<port>.ts',
  real: 'src/adapters/<port>/',
  simulated: 'sim/ports/<port>.ts',
  contract: 'test/contracts/<port>.test.ts',
};
