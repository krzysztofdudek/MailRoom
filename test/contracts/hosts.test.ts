import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { write } from '../../sim/ports/files.ts';
import type { Disk } from '../../sim/ports/files.ts';
import { simulatedHosts } from '../../sim/ports/hosts.ts';
import type { Remote } from '../../sim/ports/hosts.ts';
import { sshHosts } from '../../src/adapters/hosts/ssh.ts';
import { systemClock } from '../../src/adapters/clock/system.ts';
import type { Gone, Hosts } from '../../src/ports/hosts.ts';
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
  const hosts = simulatedHosts({ remote: () => remote, disk, ports: new Map(), open, stir: calendar.stir }, program);
  return {
    hosts: { unusable: hosts.unusable, open: (host, on) => ((command = host.command), hosts.open(host, on)) },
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

test('simulated hosts: a delivery that is dropped ends at once, and the rest does not arrive', async () => {
  const pace = makePace();
  const calendar = makeCalendar(pace, 0);
  const disk: Disk = new Map();
  const there: Disk = new Map();
  const remote: Remote = { disk: there, offers: new Map(), down: () => undefined, listen: () => () => {} };
  const hosts = simulatedHosts({ remote: () => remote, disk, ports: new Map(), open: new Map(), stir: calendar.stir }, calendar.start({ offset: 0, asleep: false }));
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

let server: Awaited<ReturnType<typeof sshServer>> | undefined;
after(() => server?.close());

contract(
  'real',
  async () => {
    server ??= await sshServer();
    const { folder, ssh } = server;
    const cache = join(temporary(), 'c');
    const hosts = sshHosts(ssh, cache, systemClock());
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
  const hosts = sshHosts(ssh, join(temporary(), 'c'), { ...systemClock(), pause: async () => {} });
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
