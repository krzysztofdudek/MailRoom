/** Something that lies for agents. `files`: those in a folder, `left`: its links and special files. */
export type Lying = { name: string; path: string; folder: boolean; size: number; files: number; left: number };

const MOST = 200;
/** An answer is one line of the talk, and a line has a largest length. */
const LONGEST = 40_000;

const sized = (bytes: number) => {
  if (bytes < 1000) return `${bytes} B`;
  let size = bytes;
  let unit = 0;
  for (; size >= 999.95; unit++) size /= 1000;
  return `${size.toFixed(1)} ${['B', 'kB', 'MB', 'GB', 'TB', 'PB'][unit]}`;
};

export function listing(lying: Lying[], path: string) {
  if (!lying.length) return `Nothing lies there for agents. The person can put a file or a folder into ${path}`;
  const sorted = [...lying].sort((a, b) => Number(b.folder) - Number(a.folder) || (a.name < b.name ? -1 : 1));
  const lines: string[] = [];
  let length = 0;
  for (const one of sorted.slice(0, MOST)) {
    const name = one.folder ? `${one.name}/` : one.name;
    const line = `${name.padEnd(16)} ${one.folder ? `${one.files} file${one.files === 1 ? '' : 's'}` : sized(one.size)}`;
    length += JSON.stringify(line).length;
    if (length > LONGEST) break;
    lines.push(line);
  }
  if (lines.length < sorted.length) lines.push(`The first ${lines.length} of ${sorted.length} names are shown.`);
  return [...lines, 'Take one into this folder with: mailroom take <name>'].join('\n');
}
