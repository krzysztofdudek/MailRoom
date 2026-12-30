import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import type { Server } from 'node:net';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { write } from '../../sim/ports/files.ts';
import type { Disk } from '../../sim/ports/files.ts';
import { simulatedHosts } from '../../sim/ports/hosts.ts';
import type { Remote } from '../../sim/ports/hosts.ts';
import { byOrb, looks } from '../../src/adapters/hosts/look.ts';
import { sshHosts } from '../../src/adapters/hosts/ssh.ts';
import { LOOK_LASTS } from '../../src/domain/settings.ts';
import type { Look } from '../../src/domain/settings.ts';
import { machineIn, vmIsThere } from '../../src/domain/orb.ts';
import { systemClock } from '../../src/adapters/clock/system.ts';
import type { Gone, Hosts, Seen } from '../../src/ports/hosts.ts';
import { link, put, take, text } from '../driver/disk.ts';
import { sshd, sshServer } from '../driver/sshd.ts';
import { temporary } from '../driver/temporary.ts';

type Side = {
  hosts: Hosts;
  /** A host that says "ready" and then repeats every line, and one without Mail Room. */
  present: string;
  absent: string;
  /** Offers a file over there, and says where its data lies and where to fetch into. */
  offer(id: string, content: string): { data: string; into: string; read(): unknown };
  /** A folder of Desk with a file and a link in it, and the place over there where it is waited for. */
  lend(id: string): { data: string; path: string; arrived(name: string): unknown };
};

type LookSide = {
  look: Hosts['look'];
  /** A look that does not end by itself: when it has begun, and when all that it started is gone. */
  hanging: { line: string; began: Promise<unknown>; ended: Promise<unknown> };
  /** The longest time that a look may take passes. */
  late(): Promise<void>;
};

const at = (ssh: string, look: Look) => ({ name: 'Attic', ssh, command: 'mailroom', look });
const seenBy = (look: Hosts['look'], ssh: string, how: Look) => new Promise<Seen>((done) => look(at(ssh, how), done));

function lookContract(side: string, make: () => Promise<LookSide>) {
  test(`${side} hosts: a look says that a host runs, does not run, or that it cannot be told`, async () => {
    const { look } = await make();
    assert.equal(await seenBy(look, 'runs', { line: 'exit 0' }), 'running');
    assert.equal(await seenBy(look, 'stopped', { line: 'exit 3' }), 'stopped');
    const missing = await seenBy(look, 'missing', { line: 'no-such-tool is-running attic' });
    assert.match((missing as { problem: string }).problem, /no-such-tool.*not found/);
  });
  test(`${side} hosts: a look that hangs ends after 10 seconds with all it started, and says that the host does not run`, async () => {
    const { look, hanging, late } = await make();
    const seen = seenBy(look, 'hangs', hanging);
    await hanging.began;
    await late();
    assert.equal(await seen, 'stopped');
    await hanging.ended;
  });
  test(`${side} hosts: a look that is ended says nothing, and nothing of it stays`, async () => {
    const { look, hanging, late } = await make();
    let said = 0;
    const end = look(at('hangs', hanging), () => said++);
    await hanging.began;
    end();
    await hanging.ended;
    await late();
    assert.equal(said, 0);
  });
}

function contract(side: string, make: () => Promise<Side>, skip?: string) {
  test(`${side} hosts: lines both ways, a forward, a fetch, and the end of the connection`, { skip }, async () => {
    const { hosts, present, offer, lend } = await make();
    const got = [Promise.withResolvers<any>(), Promise.withResolvers<any>()];
    const gone = Promise.withResolvers<Gone>();
    let n = 0;
    const connection = hosts.open({ name: 'Attic', ssh: 'attic', command: present }, { message: (m) => got[n++]?.resolve(m), gone: gone.resolve });
    assert.equal((await got[0].promise).t, 'ready');
    connection.send({ t: 'beat' });
    assert.deepEqual(await got[1].promise, { t: 'beat' });
    assert.equal(await connection.forward(47_113), true);
    await connection.cancel(47_113);
    assert.equal(await connection.forward(47_113, '172.17.0.2:8080'), true);
    await connection.cancel(47_113);
    const { data, into, read } = offer('a-00000001', 'hello');
    assert.equal(await connection.fetch(data, 'a-00000001', into), 'ok');
    assert.equal(read(), 'hello');
    const lent = lend('a-00000002');
    assert.equal(await connection.deliver(lent.path, lent.data, 'a-00000002'), 'ok');
    assert.equal(lent.arrived('For agents/a b'), 'hello');
    assert.equal(lent.arrived('For agents/link'), undefined);
    connection.close();
    assert.equal((await gone.promise).absent, false);
  });
  test(`${side} hosts: says when SSH works and Mail Room is not there`, { skip }, async () => {
    const { hosts, absent } = await make();
    const gone = Promise.withResolvers<Gone>();
    hosts.open({ name: 'Attic', ssh: 'attic', command: absent }, { message: () => {}, gone: gone.resolve });
    assert.equal((await gone.promise).absent, true);
  });
}

contract('simulated', async () => {
  const calendar = makeCalendar(makePace(), 0);
  const program = calendar.start({ offset: 0, asleep: false });
  const disk: Disk = new Map();
  const there: Disk = new Map();
  const offers = new Map<string, string>();
  const open = new Map<string, (why: Gone) => void>();
  let command = '';
  const remote: Remote = {
    disk: there,
    offers,
    down: () => (command === 'none' ? { problem: 'not found', absent: true } : undefined),
    listen(line) {
      line.listen((message) => line.send(message), () => {});
      line.send({ t: 'ready', data: '/data' });
      return () => {};
    },
  };
  const hosts = simulatedHosts({ remote: () => remote, disk, ports: new Map(), open, stir: calendar.stir }, program, calendar.clock(program));
  return {
    hosts: { ...hosts, open: (host, on) => ((command = host.command), hosts.open(host, on)) },
    present: 'present',
    absent: 'none',
    offer(id, content) {
      write(there, '/work/a', content);
      offers.set(id, '/work/a');
      return { data: '/data', into: '/into', read: () => disk.get('/into/item') };
    },
    lend(id) {
      write(disk, '/box/For agents/a b', 'hello');
      write(disk, '/box/For agents/link', { link: '/etc' });
      write(there, `/data/take/${id}`, null);
      return { data: '/data', path: '/box/For agents', arrived: (name) => there.get(`/data/take/${id}/got/${name}`) };
    },
  };
});

lookContract('simulated', async () => {
  const calendar = makeCalendar(makePace(), 0);
  const program = calendar.start({ offset: 0, asleep: false });
  const sees: Record<string, Seen | 'hangs'> = { runs: 'running', stopped: 'stopped', missing: { problem: 'no-such-tool: not found' }, hangs: 'hangs' };
  const wire = { remote: () => undefined, disk: new Map(), ports: new Map(), open: new Map(), stir: calendar.stir, look: (ssh: string) => sees[ssh] };
  return {
    look: simulatedHosts(wire, program, calendar.clock(program)).look,
    hanging: { line: '', began: Promise.resolve(), ended: Promise.resolve() },
    late: () => calendar.advance(LOOK_LASTS),
  };
});

test('simulated hosts: a delivery that is dropped ends at once, and the rest does not arrive', async () => {
  const pace = makePace();
  const calendar = makeCalendar(pace, 0);
  const disk: Disk = new Map();
  const there: Disk = new Map();
  const remote: Remote = { disk: there, offers: new Map(), down: () => undefined, listen: () => () => {} };
  const program = calendar.start({ offset: 0, asleep: false });
  const hosts = simulatedHosts({ remote: () => remote, disk, ports: new Map(), open: new Map(), stir: calendar.stir }, program, calendar.clock(program));
  const connection = hosts.open({ name: 'Attic', ssh: 'attic', command: 'mailroom' }, { message: () => {}, gone: () => {} });
  write(disk, '/box/folder/a', 'a');
  write(disk, '/box/folder/b', 'b');
  write(there, '/data/take/a-00000001', null);
  pace.hold('hosts.deliver');
  const sent = connection.deliver('/box/folder', '/data', 'a-00000001');
  await pace.reached('hosts.deliver');
  connection.drop('a-00000001');
  assert.equal(await sent, 'cut');
  pace.release('hosts.deliver');
  assert.equal(there.has('/data/take/a-00000001/got/folder/b'), false);
});

/** Real ways to look, and no `orbctl` that a test did not put there. */
const nothing = { shell: '/bin/sh', ps: '/none', folders: [] as string[] };

let server: Awaited<ReturnType<typeof sshServer>> | undefined;
const witnesses: Server[] = [];
after(() => {
  for (const one of witnesses) one.close();
  return server?.close();
});

contract(
  'real',
  async () => {
    server ??= await sshServer();
    const { folder, ssh } = server;
    const cache = join(temporary(), 'c');
    const hosts = sshHosts(ssh, cache, systemClock(), nothing);
    await hosts.unusable([]);
    const present = put(join(folder, 'mailroom'), '#!/bin/sh\necho \'{"t":"ready"}\'\nexec cat\n', 0o755);
    return {
      hosts,
      present,
      absent: join(folder, 'none'),
      offer(id, content) {
        const data = join(folder, 'data');
        take(join(data, 'give', id));
        put(join(data, 'give', id, 'item'), content);
        const into = temporary();
        return { data, into, read: () => text(join(into, 'item')) };
      },
      lend(id) {
        const data = join(folder, 'data');
        const path = join(temporary(), 'For agents');
        put(join(path, 'a b'), 'hello');
        link('/etc', join(path, 'link'));
        take(join(data, 'take', id));
        put(join(data, 'take', id, 'owner'), '1');
        return { data, path, arrived: (name) => text(join(data, 'take', id, 'got', name)) };
      },
    };
  },
  sshd ? undefined : 'sshd is not installed on this computer',
);

test('real hosts: asks a living connection without reading a config again, and ends the programs of a dropped delivery', async () => {
  const folder = temporary();
  const calls = join(folder, 'calls');
  // Whatever holds this socket open still runs.
  const began = Promise.withResolvers<void>();
  const ended = Promise.withResolvers<void>();
  const watcher = createServer((socket) => {
    socket.once('data', () => began.resolve()).on('close', () => ended.resolve());
  });
  await new Promise<void>((done) => watcher.listen(0, '127.0.0.1', done));
  const { port } = watcher.address() as { port: number };
  const stalls = `*'/data/take/'*) exec 3<>/dev/tcp/127.0.0.1/${port}; echo >&3; exec cat >/dev/null ;;`;
  const ssh = put(join(folder, 'ssh'), `#!/bin/bash\necho "$*" >> '${calls}'\ncase "$*" in *' -O '*) exit 0 ;; *mailroom*' listen') exec cat ;; ${stalls} *) exit 1 ;; esac\n`, 0o755);
  // The copy fails here, and the adapter would give a dying connection a moment to say so.
  const hosts = sshHosts(ssh, join(temporary(), 'c'), { ...systemClock(), pause: async () => {} }, nothing);
  await hosts.unusable([]);
  const connection = hosts.open({ name: 'Attic', ssh: 'attic', command: 'mailroom' }, { message: () => {}, gone: () => {} });
  await connection.forward(47_113);
  await connection.cancel(47_113);
  await connection.forward(47_113, '172.17.0.2:8080');
  await connection.cancel(47_113);
  await connection.fetch('/data', 'a-00000001', temporary());
  const sending = connection.deliver(put(join(folder, 'a b'), 'hello'), '/data', 'a-00000002');
  await began.promise;
  connection.drop('a-00000002');
  assert.equal(await sending, 'cut');
  await ended.promise;
  connection.close();
  watcher.close();
  const later = text(calls)!.split('\n').filter((line) => line && !line.includes('ControlMaster=yes'));
  assert.ok(later.length >= 5, later.join('\n'));
  // No link of Desk is followed or sent: neither -L nor -l.
  const sent = calls && text(calls)!.split('\n').find((line) => line.startsWith('-F none') && line.includes('rsync --server') && line.includes('/data/take/'));
  assert.ok(sent, text(calls));
  assert.doesNotMatch(sent, /-[a-zA-Z]*[lL][a-zA-Z]*e?\./);
  // A forward is ended by the same words that made it.
  assert.equal(later.filter((line) => line.includes('-O cancel -L 127.0.0.1:47113:172.17.0.2:8080')).length, 1);
  for (const line of later) assert.match(line, /(^| )-F none /, line);
});

/** Held open by a program: when the first word comes, and when the last one that holds it is gone. */
async function witness() {
  const began = Promise.withResolvers<void>();
  const ended = Promise.withResolvers<void>();
  const server = createServer((socket) => {
    socket.once('data', () => began.resolve()).on('close', () => ended.resolve());
  });
  witnesses.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as { port: number };
  return { port, began: began.promise, ended: ended.promise };
}

lookContract('real', async () => {
  const { port, began, ended } = await witness();
  // The child of the shell holds the connection too.
  const line = `exec /bin/bash -c 'exec 3<>/dev/tcp/127.0.0.1/${port}; (echo >&3; read forever <&3) & wait'`;
  const timers = new Set<() => void>();
  const clock = {
    ...systemClock(),
    after(ms: number, run: () => void) {
      assert.equal(ms, LOOK_LASTS);
      timers.add(run);
      return () => void timers.delete(run);
    },
  };
  return {
    look: looks(nothing, clock),
    hanging: { line, began, ended },
    late: async () => timers.forEach((run) => run()),
  };
});

const VM = '/Applications/OrbStack.app/Contents/Frameworks/OrbStack Helper.app/Contents/MacOS/OrbStack Helper vmgr -build-id 1';

/** A made-up OrbStack: what each call of `orbctl` answers, whether that call ends OrbStack, and all that was called. */
async function orb(machine: string | null, answers: Record<string, object>, processes: string[] = [VM], installed = true) {
  const folder = temporary();
  if (installed) put(join(folder, 'orbctl'), '', 0o755);
  const calls: string[] = [];
  let there = processes;
  const seen = await byOrb(
    async (command, args) => {
      if (command === 'ps') return { code: 0, out: there.join('\n'), complaint: '' };
      assert.equal(command, join(folder, 'orbctl'));
      calls.push(args[0]);
      const { quits, ...ran } = { code: 0, out: '', complaint: '', quits: false, ...answers[args[0]] };
      if (quits) there = ['/sbin/launchd'];
      return ran;
    },
    { shell: '/none', ps: 'ps', folders: [join(folder, 'none'), folder] },
    machine,
  );
  return [seen, calls.join(' ')];
}
const RUNNING = { out: 'Running\n' };
const LIST = { out: 'attic   running  ubuntu\ncellar  stopped  debian\n' };

test('real hosts: orbctl is called only while the virtual machine of OrbStack is there, and lists only while OrbStack runs', async () => {
  const well = { status: RUNNING, default: { out: 'attic\n' }, list: LIST };
  assert.deepEqual(await orb('attic', well, ['/sbin/launchd']), ['stopped', '']);
  assert.deepEqual(await orb('attic', well, ['/sbin/launchd'], false), ['stopped', '']);
  assert.deepEqual(await orb('attic', well, [VM], false), [{ problem: 'orbctl: not found' }, '']);
  assert.deepEqual(await orb('attic', well, []), [{ problem: 'the list of processes cannot be read' }, '']);
  assert.deepEqual(await orb('attic', well), ['running', 'status list']);
  assert.deepEqual(await orb('cellar', well), ['stopped', 'status list']);
  assert.deepEqual(await orb(null, well), ['running', 'status default list']);
  assert.deepEqual(await orb('marta', well), [{ problem: 'OrbStack has no machine "marta"' }, 'status list']);
  for (const word of ['Stopped', 'Stopping', 'Starting']) assert.deepEqual(await orb('attic', { status: { code: 1, out: `${word}\n` } }), ['stopped', 'status']);
});

test('real hosts: a broken orbctl is a look that cannot be done, and never a machine that does not run', async () => {
  assert.deepEqual(await orb('attic', { status: { code: 1, complaint: 'damaged' } }), [{ problem: 'damaged' }, 'status']);
  assert.deepEqual(await orb('attic', {}), [{ problem: 'orbctl status gave no answer' }, 'status']);
  assert.deepEqual(await orb('attic', { status: { out: 'Odd\n' } }), [{ problem: 'orbctl status said "Odd"' }, 'status']);
  assert.deepEqual(await orb('attic', { status: { ...RUNNING, code: null } }), [{ problem: 'orbctl status was ended by a signal' }, 'status']);
  assert.deepEqual(await orb('attic', { status: RUNNING, list: { ...LIST, code: 1, complaint: 'damaged' } }), [{ problem: 'damaged' }, 'status list']);
  assert.deepEqual(await orb(null, { status: RUNNING, default: { code: 1 } }), [{ problem: 'orbctl default ended with 1' }, 'status default']);
});

test('real hosts: when OrbStack quits during a look nothing calls orbctl any more, and it does not run', async () => {
  const quits = true;
  assert.deepEqual(await orb('attic', { status: { ...RUNNING, quits }, list: LIST }), ['stopped', 'status']);
  assert.deepEqual(await orb(null, { status: { ...RUNNING, quits } }), ['stopped', 'status']);
  assert.deepEqual(await orb(null, { status: RUNNING, default: { out: 'attic\n', quits }, list: LIST }), ['stopped', 'status default']);
  assert.deepEqual(await orb('attic', { status: { code: 1, quits } }), ['stopped', 'status']);
  assert.deepEqual(await orb(null, { status: RUNNING, default: { code: 1, quits } }), ['stopped', 'status default']);
  assert.deepEqual(await orb('attic', { status: RUNNING, list: { code: 1, quits } }), ['stopped', 'status list']);
  assert.deepEqual(await orb('attic', { status: RUNNING, list: { quits } }), ['stopped', 'status list']);
});

test('real hosts: the programs of a look at OrbStack are started, and their answers read', async () => {
  const folder = temporary();
  const ps = put(join(folder, 'ps'), `#!/bin/sh\necho '${VM}'\n`, 0o755);
  put(join(folder, 'orbctl'), `#!/bin/sh\ncase $1 in status) echo Running ;; list) echo 'attic   running  ubuntu' ;; esac\n`, 0o755);
  assert.equal(await seenBy(looks({ shell: '/none', ps, folders: [folder] }, systemClock()), 'attic@orb', { orb: 'attic' }), 'running');
});

test('real hosts: a program that a look leaves behind is ended with it', async () => {
  const { port, began, ended } = await witness();
  const line = `exec /bin/bash -c 'exec 3<>/dev/tcp/127.0.0.1/${port}; echo >&3; (read forever <&3) & exit 0'`;
  assert.equal(await seenBy(looks(nothing, systemClock()), 'runs', { line }), 'running');
  await began;
  await ended;
});

test('real hosts: this computer gives the list of its processes', async () => {
  const look = looks({ shell: '/none', ps: '/bin/ps', folders: [] }, systemClock());
  assert.notDeepEqual(await seenBy(look, 'attic@orb', { orb: 'attic' }), { problem: 'the list of processes cannot be read' });
});

test('simulated hosts: what the processes and the list of OrbStack say', () => {
  for (const line of [VM, 'OrbStack Helper vmgr', VM.replace('/Applications', '/Volumes/My Disk'), VM.replace('/Applications', '/Users/you/My Apps'), '  /Users/you/Applications/OrbStack 2.app/Contents/MacOS/OrbStack Helper (VM) --x vmgr']) assert.ok(vmIsThere(`/sbin/launchd\n${line}\n`), line);
  for (const line of [
    '/Applications/OrbStack.app/Contents/MacOS/OrbStack',
    '/Applications/OrbStack.app/Contents/Frameworks/OrbStack Helper.app/Contents/MacOS/OrbStack Helper gui',
    `/bin/sh -c ${VM}`,
    `vim ${VM}`,
    `/usr/bin/vim ${VM}`,
    `/Users/you/bin/vim ${VM}`,
    `/Users/you/bin/run -c OrbStack.app/Contents/MacOS/OrbStack Helper vmgr`,
    `/Users/you/bin/run '${VM}'`,
    `/usr/bin/vim My Disk/OrbStack.app/Contents/MacOS/OrbStack Helper vmgr`,
    'grep OrbStack Helper vmgr',
    "/bin/sh -c ps -ax | grep 'OrbStack Helper.*vmgr'",
    '/bin/ps -xww -o command=',
    `/Users/${'OrbStack a.app/'.repeat(3000)}`,
  ])
    assert.equal(vmIsThere(line), false, line);
  assert.equal(vmIsThere('/x/OrbStack Helper\nvmgr'), false);
  assert.equal(vmIsThere('/OrbStack\nx.app/OrbStack Helper vmgr'), false);
  const list = 'attic   running  ubuntu\nattic-2 stopped  ubuntu\n';
  assert.deepEqual(['attic', 'attic-2', 'att'].map((name) => machineIn(list, name)), ['running', 'stopped', undefined]);
});
