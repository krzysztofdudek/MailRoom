import { plainName } from './names.ts';

/** How Desk sees whether a host runs without starting it: a line for its shell, or a machine of OrbStack, null for the default one. */
export type Look = { line: string } | { orb: string | null };
export type Host = { name: string; ssh: string; command: string; look?: Look };
export type Settings = { hosts: Host[]; box: string };

const DEFAULT_COMMAND = '~/.oma/mail-room/program/bin/mailroom';

export const EXAMPLE = '{"hosts": [{"name": "Attic", "ssh": "attic"}], "box": "~/Box"}';

/** A look that has not ended by then says that the host does not run. */
export const LOOK_LASTS = 10_000;

/** `orb`, `machine@orb` and `user@machine@orb` lead to OrbStack. */
export function orbMachine(ssh: string): string | null | undefined {
  const named = /^(?:(?:.+@)?([^@]+)@)?orb$/.exec(ssh);
  return named ? (named[1] ?? null) : undefined;
}

function lookOf(h: any, system: string): Look | undefined {
  if (h.look !== undefined) return { line: h.look };
  const orb = system === 'darwin' ? orbMachine(h.ssh) : undefined;
  return orb === undefined ? undefined : { orb };
}

export function readSettings(raw: any, home: string, system: string): Settings | { refused: string } {
  if (!raw || !Array.isArray(raw.hosts) || !raw.hosts.length) return { refused: 'it has no "hosts" list' };
  const names = new Set<string>();
  const hosts: Host[] = [];
  for (const h of raw.hosts) {
    if (!plainName(h?.name)) return { refused: 'every host needs a "name" that can be a folder name' };
    if (names.has(h.name.toLowerCase())) return { refused: `two hosts are named ${h.name}` };
    names.add(h.name.toLowerCase());
    if (typeof h.ssh !== 'string' || !h.ssh || /^-|[\s\x00-\x1f]/.test(h.ssh))
      return { refused: `host ${h.name} needs an "ssh" destination, one word that does not start with "-"` };
    if (h.command !== undefined && (typeof h.command !== 'string' || !h.command))
      return { refused: `the "command" of host ${h.name} has to be text` };
    if (h.look !== undefined && (typeof h.look !== 'string' || !h.look.trim() || /[\r\n\0]/.test(h.look)))
      return { refused: `the "look" of host ${h.name} has to be one line of text` };
    const look = lookOf(h, system);
    hosts.push({ name: h.name, ssh: h.ssh, command: h.command ?? DEFAULT_COMMAND, ...(look && { look }) });
  }
  let box = raw.box ?? '~/Box';
  if (typeof box === 'string' && box.startsWith('~/')) box = `${home}/${box.slice(2)}`;
  if (typeof box !== 'string' || !box.startsWith('/')) return { refused: '"box" has to be a full path or start with "~/"' };
  return { hosts, box: box.replace(/(?<=.)\/+$/, '') };
}
