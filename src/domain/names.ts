export const plainName = (name: unknown): name is string =>
  typeof name === 'string' &&
  name !== '' &&
  new TextEncoder().encode(name).length <= 200 &&
  !/[/\x00-\x1f\x7f]/.test(name) &&
  !name.startsWith('.') &&
  name.normalize('NFKC').toLowerCase() !== 'for agents';

// Goes into an rsync source, which the remote shell of some rsyncs reads unquoted.
export const plainPath = (path: unknown): path is string => typeof path === 'string' && /^\/[A-Za-z0-9._/-]+$/.test(path);

export const isId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9]{1,16}-[a-f0-9]{8}$/.test(v);
export const isPort = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1024 && (v as number) <= 65535;

// A Mac may keep a letter and its accent apart (NFD) where people type them as one character (NFC).
export const composed = (name: string) => name.normalize('NFC');
/** The one of these names that was asked for: exactly, or else in another form of Unicode. */
export const namedAs = <T>(all: T[], name: string, of: (one: T) => string) =>
  all.find((one) => of(one) === name) ?? all.find((one) => composed(of(one)) === composed(name));

export const extension = (name: string) => /(?<=[^/])\.[^./]*$/.exec(name)?.[0] ?? '';

export const numbered = (name: string, n: number, isFile: boolean) => {
  const ending = isFile ? extension(name) : '';
  return n === 1 ? name : `${name.slice(0, name.length - ending.length)}-${n}${ending}`;
};

export const insideOf = (path: string, folder: string) => `${path}/`.startsWith(folder.endsWith('/') ? folder : `${folder}/`);
