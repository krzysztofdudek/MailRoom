import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { simulatedNetwork } from '../../sim/ports/network.ts';
import { tailscaleNetwork } from '../../src/adapters/network/tailscale.ts';
import type { Network } from '../../src/ports/network.ts';
import { put, text } from '../driver/disk.ts';
import { temporary } from '../driver/temporary.ts';

type Side = { network: Network; refused: Network; off: Network };

function contract(side: string, make: () => Side) {
  test(`${side} network: shares a port and ends that, and says when it may not or is not there`, async () => {
    const { network, refused, off } = make();
    assert.equal(await network.name(), 'attic.example.ts.net');
    assert.equal(await network.shared(8080), 'nothing');
    assert.equal(await network.share(8080, 'http://localhost:8080'), true);
    assert.deepEqual(await network.shared(8080), { to: 'http://localhost:8080' });
    assert.equal(await network.unshare(8080), true);
    assert.equal(await network.shared(8080), 'nothing');
    assert.equal(await refused.share(8080, 'http://localhost:8080'), false);
    assert.equal(await off.name(), undefined);
    assert.equal(await off.shared(8080), 'absent');
  });
}

contract('simulated', () => {
  const calendar = makeCalendar(makePace(), 0);
  const program = calendar.start({ offset: 0, asleep: false });
  const of = (state: 'on' | 'refuses' | 'down' | 'off') => simulatedNetwork({ state, name: 'attic.example.ts.net', serves: new Map() }, program);
  return { network: of('on'), refused: of('refuses'), off: of('off') };
});

test('simulated network: says when it is there and cannot be asked', async () => {
  const program = makeCalendar(makePace(), 0).start({ offset: 0, asleep: false });
  const down = simulatedNetwork({ state: 'down', name: 'attic.example.ts.net', serves: new Map() }, program);
  assert.deepEqual([await down.name(), await down.shared(8080), await down.share(8080, 'http://localhost:8080')], [undefined, 'unreadable', false]);
});

/** A stand-in for `tailscale` that holds what one port shows in a file, and writes only for one who may. */
function standIn(may: boolean) {
  const folder = temporary();
  const served = join(folder, 'served');
  const web = (to: string) => `{"TCP":{"8080":{"HTTPS":true}},"Web":{"attic.example.ts.net:8080":{"Handlers":{"/":{"Proxy":"${to}"}}}}}`;
  const tailscale = put(
    join(folder, 'tailscale'),
    `#!/bin/sh
case "$*" in
  'status --json') echo '{"BackendState":"Running","Self":{"DNSName":"attic.example.ts.net."}}' ;;
  'serve status --json') if [ -f '${served}' ]; then read to < '${served}'; printf '${web('%s')}' "$to"; else echo '{}'; fi ;;
  *) ${may ? ':' : '[ -n "$AS_ROOT" ] || exit 1'}
     case "$*" in
       'serve --bg --https=8080 '*) echo "$4" > '${served}' ;;
       'serve --https=8080 off') rm '${served}' ;;
       *) exit 2 ;;
     esac ;;
esac
`,
    0o755,
  );
  return { folder, tailscale, served };
}

contract('real', () => {
  const may = standIn(true);
  const no = standIn(false);
  const sudo = put(join(may.folder, 'sudo'), '#!/bin/sh\nexit 1\n', 0o755);
  return {
    network: tailscaleNetwork(may.tailscale, sudo),
    refused: tailscaleNetwork(no.tailscale, sudo),
    off: tailscaleNetwork(join(may.folder, 'none'), sudo),
  };
});

test('real network: asks sudo for no password when this user may not', async () => {
  const { folder, tailscale, served } = standIn(false);
  const sudo = put(join(folder, 'sudo'), '#!/bin/sh\n[ "$1" = -n ] || exit 1\nshift\nAS_ROOT=1 exec "$@"\n', 0o755);
  assert.equal(await tailscaleNetwork(tailscale, sudo).share(8080, 'http://localhost:8080'), true);
  assert.equal(text(served), 'http://localhost:8080\n');
});

test('real network: a tailscale that fails is unreadable', async () => {
  const tailscale = put(join(temporary(), 'tailscale'), '#!/bin/sh\nexit 1\n', 0o755);
  assert.equal(await tailscaleNetwork(tailscale, tailscale).shared(5000), 'unreadable');
});

test('real network: a port that serves something else than one plain address is taken', async () => {
  const folder = temporary();
  const status = JSON.stringify({ TCP: { '5000': { TCPForward: 'localhost:22' } }, Foreground: { a: { TCP: { '6000': { HTTPS: true } } } } });
  const tailscale = put(join(folder, 'tailscale'), `#!/bin/sh\necho '${status}'\n`, 0o755);
  const network = tailscaleNetwork(tailscale, tailscale);
  assert.deepEqual([await network.shared(5000), await network.shared(6000), await network.shared(7000)], [{ to: undefined }, { to: undefined }, 'nothing']);
});
