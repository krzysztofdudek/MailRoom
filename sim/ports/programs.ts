import type { Programs } from '../../src/ports/programs.ts';

export const simulatedPrograms = (installed: Set<string>): Programs => ({ has: async (name) => installed.has(name) });
