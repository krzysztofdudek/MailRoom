// The exceptions of the law. Each one lets something through, so each is a decision of the person who owns the project.

/** Packages without any contact with the outside that the inner rings may import. */
export const PURE_PACKAGES = [];

/** What a test of behaviour may import from outside the repository. */
export const TEST_PACKAGES = ['node:test', 'node:assert', 'node:assert/strict'];

/** What the domain and both sides may throw, with the end of the path of the file that declares it: only a defect leads there. */
export const THROWN = { fault: 'domain/fault.ts' };

/** Words of the simulator's kind that mean something in the product. */
export const OWN_WORDS = {};

/** Real addresses the product knows by name, as 'host': 'why a world or a test has to name it'. */
export const KNOWN_PLACES = { '172.17.0.2': 'the first container of a default Docker network on any computer; the design shows it' };

/** Where a test may wait for a real `pause`, as 'path': 'why'. */
export const REAL_PAUSES = { 'test/contracts/clock.test.ts': 'the one place that proves that a pause of the real clock ends' };
