import { isPort } from './names.ts';

export type Address = { href: string; ports: number[] };

const LOOPBACK = String.raw`(?:127\.0\.0\.1|localhost|\[::1\])`;

export function returnPort(link: string): number | undefined {
  let s = link;
  for (let i = 0; i < 3; i++) s = s.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  // A link that says where it returns to is taken at its word.
  const before = s.includes('redirect_uri=') ? 'redirect_uri=' : '';
  const found = new RegExp(`${before}https?://${LOOPBACK}:(\\d+)`).exec(s);
  return found ? Number(found[1]) : undefined;
}

export function checkAddress(text: unknown): Address | { refused: string } {
  if (typeof text !== 'string' || text.length > 16_000) return { refused: 'The address is missing or too long.' };
  const url = URL.parse(text);
  // "localhost:5000" and "example.org/a" lack only their beginning.
  const bare = /^(localhost|127\.0\.0\.1|\[::1\]|[\w-]+(\.[\w-]+)+)(:\d+)?(\/|$)/.exec(text);
  if (bare) {
    const scheme = /^(localhost|127\.|\[)/.test(text) ? 'http' : 'https';
    return { refused: `This is not a web address. Give a full one: ${scheme}://${text}` };
  }
  if (!url) return { refused: 'This is not a web address. Give a full one that starts with http:// or https://.' };
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    return { refused: `Only http and https addresses can be opened, not ${url.protocol}` };

  const host = url.hostname.replace(/\.$/, '');
  const local = host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1' || host === '[::1]';
  // These also reach the laptop itself, and no forward would stand in front of them.
  if (!local && /^(127\.|0\.|\[::\]$|\[::ffff:(7f|0:))/.test(host))
    return { refused: `Use localhost, 127.0.0.1 or [::1] instead of ${host}.` };

  const ports = new Set<number>();
  if (local) ports.add(Number(url.port || (url.protocol === 'https:' ? 443 : 80)));
  const back = returnPort(url.href);
  if (back !== undefined) ports.add(back);
  for (const port of ports)
    if (!isPort(port))
      return { refused: `The address needs port ${port} on this computer, and only ports 1024 to 65535 can be forwarded.` };
  return { href: url.href, ports: [...ports] };
}
