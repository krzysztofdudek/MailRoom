import { composed, plainName } from '../domain/names.ts';
import { AWAY_AFTER } from '../domain/talk.ts';
import type { Request } from '../domain/talk.ts';
import { end, heard, onLaptop, refuse, sweep } from './common.ts';
import type { HostPorts, Said } from './common.ts';
import { hear } from './open.ts';

const there = (name: string) =>
  `Not taken: ${name} is there already in this folder, and nothing is written over. Move it away, or run this in another folder.`;
const AGAIN = 'Run this again when the laptop is back.';

export async function take(p: HostPorts, asked?: string): Promise<Said> {
  if (await onLaptop(p)) return refuse(`Not taken: this is the person's laptop, and "mailroom take" is for the hosts. Copy the file here.`);
  const ready = await p.mailbox.prepare();
  if ('refused' in ready) return refuse(`Not taken. ${ready.refused}`);
  await sweep(p);
  const name = asked?.replace(/\/$/, '');
  if (name !== undefined && !plainName(name))
    return refuse(`Not taken: "${asked}" is no name of something that lies for agents. "mailroom take" lists what does.`);
  // The laptop is asked for the name as typed, and here it gets the composed one.
  const own = name === undefined ? undefined : composed(name);
  if (own !== undefined && (await p.files.holds(own))) return refuse(there(own));
  if (!(await heard(p)).connected)
    return refuse(`Not taken: the person's laptop is not connected (asleep, or Mail Room is not running there). Nothing waits. ${AGAIN}`);

  const request: Request = { id: p.clock.newId(), created: p.clock.now(), kind: 'take', name };
  const { id } = request;
  await p.files.landing(id);
  await p.mailbox.post(request);
  const done = async (said: Said) => {
    await p.files.drop(id);
    return said;
  };

  let said: Said | undefined;
  // No end to the patience while the laptop is there: a large folder takes what it takes.
  while (!(said = await hear(p, id, AWAY_AFTER)) && (await heard(p)).connected);
  if (!said) {
    const text = `Not taken: the connection to the person's laptop broke. ${AGAIN}`;
    await end(p, id, request, { ok: false, text });
    await p.mailbox.takeAnswer(id);
    return done(refuse(text));
  }
  if (said.code || own === undefined) return done(said);
  const landed = await p.files.land(id, own);
  if (landed === 'there') return done(refuse(there(own)));
  if (landed === 'missing') return done(refuse('Not taken: it did not arrive. Run this again.'));
  if ('problem' in landed) return done(refuse(`Not taken: ${landed.problem}`));
  return done({ code: 0, text: `Taken: ${landed.path}. The person's copy stays where it was.${said.text}` });
}
