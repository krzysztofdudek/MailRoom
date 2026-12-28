export class Fault extends Error {}

export const fault = (what: string) => new Fault(what);
