/**
 * The program at the start of the line has to be the helper: a shell, an editor or a search with these words in its
 * arguments is not OrbStack. Folders with a space count only inside OrbStack's own app.
 */
const VM = /^ *(?:(?:\/(?:OrbStack[^\/]*\.app|[^\/\s]+))*\/)?OrbStack Helper(?: \([^)]*\))? .*\bvmgr\b/m;

/** Whether the virtual machine of OrbStack is among the processes, one command line each. */
export const vmIsThere = (processes: string) => VM.test(processes);

/** What `orbctl list` says of a machine: its name stands first, and its state second. */
export function machineIn(list: string, name: string): 'running' | 'stopped' | undefined {
  const row = list.split('\n').map((line) => line.trim().split(/\s+/)).find(([first]) => first === name);
  return row && (row[1] === 'running' ? 'running' : 'stopped');
}
