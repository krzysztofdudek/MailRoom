import { extension, insideOf, plainName, plainPath } from '../domain/names.ts';
import { heard, onLaptop, refuse, sweep } from './common.ts';
import type { HostPorts, Said } from './common.ts';
import { hear } from './open.ts';

const PATIENCE = 90_000;
/** A dot followed by something with a letter in it, so that "Report v1.2" has no ending. */
const ENDING = /^\.(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{1,10}$/;

export async function give(p: HostPorts, path: string, asked?: string): Promise<Said> {
  if (await onLaptop(p)) return refuse(`Not given: this is the person's laptop, and "mailroom give" is for the hosts. Copy the file here.`);
  const ready = await p.mailbox.prepare();
  if ('refused' in ready) return refuse(`Not given. ${ready.refused}`);
  await sweep(p);
  const found = await p.files.find(path);
  if (found === 'missing') return refuse(`Not given: ${path} does not exist or cannot be read. Check the path.`);
  if (found === 'neither') return refuse(`Not given: ${path} is not a file or a folder.`);
  let name = asked ?? found.name;
  const own = extension(found.name);
  if (asked && found.isFile && ENDING.test(own) && !ENDING.test(extension(name))) name += own;
  if (!plainName(name))
    return refuse(
      `Not given: "${name}" cannot be the name on the laptop. Add another one: mailroom give <path> <name>, ` +
        `with no "/", no leading dot, and not "For agents".`,
    );
  if (insideOf(found.own, found.source) || insideOf(found.source, found.gives))
    return refuse(`Not given: ${path} holds Mail Room's own folder. Give something inside it instead.`);
  if (!plainPath(ready.data))
    return refuse(`Not given: Mail Room cannot work from ${ready.data}. Use a MAILROOM_HOME with only letters, digits, ".", "_" and "-".`);

  const id = p.clock.newId();
  await p.files.offer(id, found.source);
  await p.mailbox.post({ id, created: p.clock.now(), kind: 'give', name });
  const said = await hear(p, id, PATIENCE);
  if (said) return said;
  const why = (await heard(p)).connected
    ? "The person's laptop is connected and has not finished yet (a large file, or a slow line). The request still runs:"
    : "The person's laptop is not connected (asleep, or Mail Room is not running there). The request waits without limit:";
  return {
    code: 0,
    text:
      `${why} "${name}" is copied by itself. Keep ${found.source} where it is until then, ` +
      `and do not run this again. "mailroom status" shows how it ended.`,
  };
}
