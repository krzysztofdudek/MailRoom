import { isPort } from '../domain/names.ts';
import { linkName, parseTarget, same } from '../domain/shown.ts';
import type { Shown } from '../domain/shown.ts';
import type { Request } from '../domain/talk.ts';
import { heard, onLaptop, refuse, sweep } from './common.ts';
import type { HostPorts, Said } from './common.ts';
import { hear } from './open.ts';

const PAGE_PATIENCE = 5000;
/** The first answer of a new share waits for a certificate. */
const CERTIFICATE_PATIENCE = 30_000;
const ANSWER_PATIENCE = 20_000;

const USE = 'Show a port with: mailroom show <port>';
const NOT_OURS = "not Mail Room's";

export async function linkOf(p: HostPorts, s: Shown): Promise<string | undefined> {
  const name = s.way === 'tailnet' ? await p.network.name() : await p.mailbox.name();
  if (!name) return;
  return s.way === 'tailnet' ? `https://${name}:${s.port}/` : `http://${linkName(name)}.localhost:${s.port}/`;
}

export async function show(p: HostPorts, args: string[]): Promise<Said> {
  if (await onLaptop(p)) return refuse(`Not shown: this is the person's laptop, and "mailroom show" is for the hosts. Open the port in a browser here.`);
  const ready = await p.mailbox.prepare();
  if ('refused' in ready) return refuse(`Not shown. ${ready.refused}`);
  await sweep(p);
  if (!args.length) return list(p);
  const off = args[0] === '--off';
  if (off && args[1] === 'all') return hideAll(p);
  const port = /^\d+$/.test(args[off ? 1 : 0] ?? '') ? Number(args[off ? 1 : 0]) : undefined;
  if (!isPort(port))
    return refuse(`${off ? 'Nothing done' : 'Not shown'}: a port is a number from 1024 to 65535. ${USE}`);
  return off ? hide(p, port) : add(p, port, args[1]);
}

async function add(p: HostPorts, port: number, to = `http://localhost:${port}`): Promise<Said> {
  const target = parseTarget(to);
  if (!target)
    return refuse(
      `Not shown: ${to} is not an address that can be shown. Give http, a name or a number, and a port, ` +
        `with nothing after it, such as http://172.17.0.2:${port}.`,
    );
  if (!(await p.pages.answers(`${to}/`, PAGE_PATIENCE))) return refuse(`Not shown: nothing answers at ${to}/. Start the program first.`);

  const id = p.clock.newId();
  const tailscale = await p.network.name();
  const fresh: Shown = { id, port, to, way: tailscale ? 'tailnet' : 'laptop' };
  const claimed = fresh.way === 'laptop' && target.scheme === 'https' ? false : await p.mailbox.show(fresh);
  const entry = (await p.mailbox.shown()).find((s) => s.port === port);
  const forTailscale = `Not shown: https is for Tailscale alone, and the link for the laptop is http. Give the http address.`;
  if (!entry) return refuse(fresh.way === 'laptop' && target.scheme === 'https' ? forTailscale : `Not shown: port ${port} was taken back meanwhile. Run this again.`);
  if (!same(entry.to, to, port))
    return refuse(`Not shown: port ${port} already shows ${entry.to}. Pick another port, or end that with "mailroom show --off ${port}".`);

  if (entry.way === 'laptop') return onTheLaptop(p, entry, id, '');
  const back = async () => {
    if (claimed) await p.mailbox.hide(port);
  };
  const share = await p.network.shared(port);
  // What was shown before may still be shared, and forgetting it would leave it with nobody to end it.
  if (share === 'unreadable' && !claimed) return refuse(`Tailscale here cannot be asked now. Port ${port} stays on the list: run this again.`);
  if (typeof share === 'object' && !same(share.to, to, port)) {
    await back();
    return refuse(`Not shown: port ${port} is shared for something else already. Pick another port.`);
  }
  // Somebody set it up by hand, perhaps for something they rely on: its link is given, and it is never ours to end.
  // Read again: another "show" of this port may have made that share since the entry was read.
  const later = typeof share === 'object' && !entry.made ? (await p.mailbox.shown()).find((s) => s.id === entry.id) : undefined;
  if (typeof share === 'object' && !entry.made && !later?.made) {
    await back();
    const theirs = `https://${tailscale ?? (await p.network.name())}:${port}/`;
    const answers = (await p.pages.answers(theirs, CERTIFICATE_PATIENCE)) ? 'It answers.' : 'The link does not answer yet.';
    return {
      code: 0,
      text:
        `${theirs}\n${answers} This share is ${NOT_OURS}: somebody else made it, ` +
        `so it is not on Mail Room's list, and "mailroom show --off ${port}" leaves it as it is.`,
    };
  }
  if (typeof share !== 'object' && !(share === 'nothing' && (await p.network.share(port, to)))) {
    // The second way, as a new claim: what was taken back while Tailscale was asked stays taken back.
    if (!(await p.mailbox.shown()).some((s) => s.id === entry.id)) return refuse(`Not shown: port ${port} was taken back meanwhile.`);
    await p.mailbox.hide(port);
    if (target.scheme === 'https') return refuse(`Not shown: Tailscale here refused to share port ${port}, and ${forTailscale.slice(11)}`);
    const second: Shown = { id, port, to, way: 'laptop' };
    if (!(await p.mailbox.show(second))) return refuse(`Not shown: somebody else showed port ${port} at the same time. Run this again.`);
    return onTheLaptop(p, second, id, share === 'absent' ? 'There is no Tailscale here any more. ' : 'Tailscale here refused to share it. ');
  }
  // Taken back while Tailscale was at work: what was just shared has nobody to end it.
  if (!(await p.mailbox.shown()).some((s) => s.id === entry.id)) {
    const now = await p.network.shared(port);
    if (typeof now === 'object' && same(now.to, to, port)) await p.network.unshare(port);
    return refuse(`Not shown: port ${port} was taken back meanwhile.`);
  }
  await p.mailbox.made(port, entry.id);
  const link = (await linkOf(p, entry))!;
  const state = (await p.pages.answers(link, CERTIFICATE_PATIENCE))
    ? 'It answers.'
    : 'The link does not answer yet: the first answer of a new share takes some seconds, while its certificate comes.';
  return {
    code: 0,
    text: `${link}\n${state} The link works on each device in the person's private network, until "mailroom show --off ${port}".`,
  };
}

/** `entry.id` is `id` when this command began it: only then does a refusal of the laptop take it off the list. */
async function onTheLaptop(p: HostPorts, entry: Shown, id: string, first: string): Promise<Said> {
  const { port, to } = entry;
  let waiting = 'The laptop is not connected (asleep, or Mail Room is not running there), so the link works when the laptop is back.';
  if ((await heard(p)).connected) {
    const request: Request = { id, created: p.clock.now(), kind: 'show', port, to };
    await p.mailbox.post(request);
    const said = await hear(p, id, ANSWER_PATIENCE);
    if (said?.code) return refuse(said.text);
    if (said) waiting = '';
    else if ((await heard(p)).connected) waiting = 'The laptop has not answered yet, so the link works once it has. The request still runs.';
  }
  const link = await linkOf(p, entry);
  const end = `until "mailroom show --off ${port}".`;
  if (!link)
    return {
      code: 0,
      text:
        `${first}Shown, but this computer does not know yet what the laptop calls it, so there is no link yet. ` +
        `Run "mailroom show" once the laptop has been connected. It stays shown ${end}`,
    };
  const state = waiting ? `${waiting} It stays shown ${end}` : `It answers. The link works on the person's laptop, ${end}`;
  return { code: 0, text: `${link}\n${first}${state}` };
}

async function hide(p: HostPorts, port: number): Promise<Said> {
  const entry = (await p.mailbox.shown()).find((s) => s.port === port);
  const theirs = `Tailscale's share of port ${port} is ${NOT_OURS}: it stays as it is.`;
  if (!entry) {
    const share = await p.network.shared(port);
    return { code: 0, text: typeof share === 'object' ? `Port ${port} is not shown by Mail Room. ${theirs}` : `Port ${port} is not shown.` };
  }
  let left = '';
  if (entry.way === 'tailnet') {
    const share = await p.network.shared(port);
    const end = `"sudo tailscale serve --https=${port} off"`;
    if (share === 'absent') left = ' There is no Tailscale on this computer any more, so its share is gone with it.';
    else if (share === 'unreadable') left = ` Tailscale here cannot be asked, so its share of the port may still exist: end it with ${end}.`;
    // Only what is ours: somebody may have shared the port since.
    else if (share !== 'nothing') {
      if (!entry.made || !same(share.to, entry.to, port)) left = ` ${theirs}`;
      else if (!(await p.network.unshare(port)))
        return refuse(`Still shown: Tailscale here did not end it: run ${end}, then this again.`);
    }
  }
  await p.mailbox.hide(port);
  if (entry.way === 'laptop' && (await heard(p)).connected) {
    const id = p.clock.newId();
    await p.mailbox.post({ id, created: p.clock.now(), kind: 'hide', port });
    await hear(p, id, ANSWER_PATIENCE);
  }
  return { code: 0, text: `Port ${port} is not shown any more.${left}` };
}

async function hideAll(p: HostPorts): Promise<Said> {
  const said: Said[] = [];
  for (const { port } of await p.mailbox.shown()) said.push(await hide(p, port));
  if (!said.length) return { code: 0, text: 'Nothing is shown.' };
  return { code: Math.max(...said.map((one) => one.code)), text: said.map((one) => one.text).join('\n') };
}

async function list(p: HostPorts): Promise<Said> {
  const shown = await p.mailbox.shown();
  if (!shown.length) return { code: 0, text: `Nothing is shown. ${USE}` };
  const refusals = await p.mailbox.refusals();
  const { connected } = await heard(p);
  const lines = await Promise.all(
    shown.map(async (s) => {
      const link = (await linkOf(p, s)) ?? 'no link yet';
      const from = s.to === `http://localhost:${s.port}` ? '' : `  from ${s.to}`;
      const troubles: string[] = [];
      if (!(await p.pages.answers(`${s.to}/`, PAGE_PATIENCE))) troubles.push(`nothing answers at ${s.to}/`);
      if (s.way === 'tailnet') {
        const share = await p.network.shared(s.port);
        if (typeof share !== 'object' || !same(share.to, s.to, s.port)) troubles.push('Tailscale no longer shares it');
        else if (!s.made) troubles.push(`the share there is ${NOT_OURS}: "mailroom show --off ${s.port}" leaves it as it is`);
      } else if (!connected) troubles.push('the laptop is not connected: the link works when it is back');
      else troubles.push(...refusals.filter((f) => f.port === s.port).map((f) => f.text));
      return [`${s.port}  ${link}${from}`, ...troubles.map((t) => `    ${t}`)].join('\n');
    }),
  );
  return { code: 0, text: lines.join('\n') };
}
