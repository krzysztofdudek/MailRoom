import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { plainName } from './common.ts';

export type Host = { name: string; ssh: string; command: string };
export type Config = { hosts: Host[]; box: string };

const DEFAULT_COMMAND = '~/.oma/mail-room/program/bin/mailroom';

export function readConfig(raw: any): Config {
  if (!raw || !Array.isArray(raw.hosts) || !raw.hosts.length) throw new Error('it has no "hosts" list');
  const names = new Set<string>();
  const hosts = raw.hosts.map((h: any): Host => {
    if (!plainName(h?.name)) throw new Error('every host needs a "name" that can be a folder name');
    if (names.has(h.name.toLowerCase())) throw new Error(`two hosts are named ${h.name}`);
    names.add(h.name.toLowerCase());
    if (typeof h.ssh !== 'string' || !h.ssh || /^-|[\s\x00-\x1f]/.test(h.ssh))
      throw new Error(`host ${h.name} needs an "ssh" destination, one word that does not start with "-"`);
    if (h.command !== undefined && (typeof h.command !== 'string' || !h.command))
      throw new Error(`the "command" of host ${h.name} has to be text`);
    return { name: h.name, ssh: h.ssh, command: h.command ?? DEFAULT_COMMAND };
  });
  let box = raw.box ?? '~/Box';
  if (typeof box === 'string' && box.startsWith('~/')) box = join(homedir(), box.slice(2));
  if (typeof box !== 'string' || !isAbsolute(box)) throw new Error('"box" has to be a full path or start with "~/"');
  return { hosts, box };
}
