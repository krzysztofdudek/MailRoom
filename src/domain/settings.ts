import { plainName } from './names.ts';

export type Host = { name: string; ssh: string; command: string };
export type Settings = { hosts: Host[]; box: string };

const DEFAULT_COMMAND = '~/.oma/mail-room/program/bin/mailroom';

export const EXAMPLE = '{"hosts": [{"name": "Attic", "ssh": "attic"}], "box": "~/Box"}';

export function readSettings(raw: any, home: string): Settings | { refused: string } {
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
    hosts.push({ name: h.name, ssh: h.ssh, command: h.command ?? DEFAULT_COMMAND });
  }
  let box = raw.box ?? '~/Box';
  if (typeof box === 'string' && box.startsWith('~/')) box = `${home}/${box.slice(2)}`;
  if (typeof box !== 'string' || !box.startsWith('/')) return { refused: '"box" has to be a full path or start with "~/"' };
  return { hosts, box: box.replace(/(?<=.)\/+$/, '') };
}
