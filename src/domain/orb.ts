const HELPER = /^ *((?:.*?\/)?)OrbStack Helper(?: \([^)]*\))? .*\bvmgr\b/;

/** Whether this is a path up to a program, and not a program with a path among its arguments. */
function isFolder(path: string) {
  const [root, ...folders] = path.split('/').slice(0, -1);
  if (root) return false;
  // Only there does a person have folders with a space. What follows the space may not begin an argument.
  const own = folders[0] === 'Volumes' || folders[0] === 'Users';
  return folders.every((name) => !name.includes(' ') || /^OrbStack.*\.app$/.test(name) || (own && !/ (?:['"-]|$)/.test(name)));
}

/**
 * Whether the virtual machine of OrbStack is among the processes, one command line each. The program at the start of
 * the line has to be its helper: a shell, an editor or a search with these words in its arguments is not OrbStack.
 */
export const vmIsThere = (processes: string) =>
  processes.split('\n').some((line) => {
    const helper = HELPER.exec(line);
    return !!helper && isFolder(helper[1]);
  });

/** What `orbctl list` says of a machine: its name stands first, and its state second. */
export function machineIn(list: string, name: string): 'running' | 'stopped' | undefined {
  const row = list.split('\n').map((line) => line.trim().split(/\s+/)).find(([first]) => first === name);
  return row && (row[1] === 'running' ? 'running' : 'stopped');
}
