/** One port of a host that is shown, as the host remembers it. `id` is the request that began it. */
export type Shown = { id: string; port: number; to: string; way: 'laptop' | 'tailnet'; made?: boolean };
export type Target = { scheme: 'http' | 'https'; host: string; port: number };

export function parseTarget(text: unknown): Target | undefined {
  if (typeof text !== 'string' || text.length > 300) return;
  const found = /^(https?):\/\/(\[[0-9a-fA-F:.]+\]|[A-Za-z0-9_][A-Za-z0-9._-]*):(\d{1,5})$/.exec(text);
  if (!found) return;
  const port = Number(found[3]);
  if (port < 1 || port > 65535) return;
  return { scheme: found[1] as Target['scheme'], host: found[2], port };
}

export const here = (port: number) => `localhost:${port}`;

/** Where the forward of a port leads, as `host:port`. The spellings of the same port of the host are one. */
export const destination = (target: Target, port: number) =>
  target.port === port && /^(localhost|127\.0\.0\.1|\[::1\])$/i.test(target.host) ? here(port) : `${target.host}:${target.port}`;

export const linkName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '-');

/** Whether two addresses lead to the same for this port. A trailing slash and the spellings of this computer make no difference. */
export function same(one: string | undefined, other: string, port: number) {
  const [a, b] = [one?.replace(/\/$/, ''), other].map((text) => parseTarget(text));
  return !!a && !!b && a.scheme === b.scheme && destination(a, port) === destination(b, port);
}
