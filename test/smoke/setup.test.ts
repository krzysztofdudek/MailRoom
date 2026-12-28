import assert from 'node:assert/strict';
import { readlinkSync as target } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { computer } from '../driver/computer.ts';
import { link, names, put, take, text } from '../driver/disk.ts';

const UNIT = '.config/systemd/user/mail-room.service';
const skip = process.platform !== 'linux' && 'the whole run needs a host, and only Linux can be one';

test('a host gets the commands, an agent there hears of it, and off takes them away', { skip }, () => {
  const c = computer();
  const up = c.run('install/up', ['host']);
  assert.equal(up.code, 0, up.err + up.out);
  assert.match(up.out, /export BROWSER=mailroom-open[\s\S]*Laptop: not connected/);
  assert.deepEqual(names(join(c.home, '.local', 'bin')), ['mailroom', 'mailroom-open', 'xdg-open']);
  assert.equal(c.run('install/up', ['host']).code, 0);
  assert.equal(c.called(), '');
  assert.throws(() => c.command('.local/bin/xdg-open', ['https://example.org/']), { status: 4 });
  assert.match(c.command('.local/bin/mailroom', ['open', 'https://example.org/']), /request waits/);

  const heard = c.run('plugin/hooks/mail-room.sh', ['claude', 'SubagentStart']);
  const { hookSpecificOutput } = JSON.parse(heard.out);
  assert.equal(hookSpecificOutput.hookEventName, 'SubagentStart');
  assert.match(hookSpecificOutput.additionalContext, /^The person sits at another computer.*the skill mail-room\.$/);
  const forms = ['copilot', 'cursor', 'antigravity'].map((program) => c.command('.local/bin/mailroom', ['hook', program, 'SessionStart']));
  assert.match(forms.join(''), /^\{"additionalContext".*\n\{"additional_context".*\n\{"injectSteps".*\n$/);

  put(join(c.home, '.oma', 'mail-room', 'config', 'laptop.json'), '{}');
  assert.equal(c.run('plugin/hooks/mail-room.sh', ['claude', 'SessionStart']).out, '');

  assert.equal(c.run('install/off', []).code, 0);
  assert.deepEqual(names(join(c.home, '.local', 'bin')), []);
  assert.deepEqual(names(join(c.home, '.oma', 'mail-room')), ['config', 'data']);
});

test('the hook is silent without mailroom, when it fails and when it is slow', () => {
  const c = computer();
  const hook = (program: string) => c.run('plugin/hooks/mail-room.sh', [program, 'SessionStart'], { MAILROOM_HOOK_SECONDS: '0' });
  const silent = () => {
    assert.deepEqual(hook('claude'), { code: 0, out: '', err: '' });
    assert.deepEqual(hook('antigravity'), { code: 0, out: '{}\n', err: '' });
  };
  silent();
  c.standIn('mailroom', 'echo "{}"; exit 1');
  silent();
  c.standIn('mailroom', 'exec sleep 60');
  silent();
});

test('a laptop gets a service only with settings, on Linux and on a Mac, and what is not its own stays', () => {
  const linux = computer();
  const without = linux.run('install/up', ['laptop']);
  assert.equal(without.code, 1);
  assert.match(without.out, /Write .*laptop\.json like this[\s\S]*"hosts"/);
  assert.equal(text(join(linux.home, UNIT)), undefined);
  put(join(linux.home, '.oma', 'mail-room', 'config', 'laptop.json'), '{"hosts": [{"name": "Attic", "ssh": "attic"}]}');
  assert.match(linux.run('install/up', ['laptop']).err, /This is the laptop side[\s\S]*not running/);
  const unit = text(join(linux.home, UNIT))!;
  assert.match(unit, /^ExecStart="\/.*node[^"]*" "\/.*\/program\/src\/main\.ts" laptop$/m);
  assert.match(unit, /^KillMode=process$/m);
  assert.match(linux.called(), /enable mail-room\.service\n.*restart mail-room\.service\n/);
  assert.equal(names(join(linux.home, '.local', 'bin')).includes('xdg-open'), false);
  linux.run('install/off', []);
  assert.equal(text(join(linux.home, UNIT)), undefined);

  const mac = computer('Darwin');
  put(join(mac.home, '.oma', 'mail-room', 'config', 'laptop.json'), '{"hosts": [{"name": "Attic", "ssh": "attic"}]}');
  const hosts = [{ name: 'Attic', connected: false, problem: 'Connection refused', ports: [], busy: 0 }];
  // A service as it would report itself: this process stands for it, far enough ahead never to look stale.
  put(join(mac.home, '.oma', 'mail-room', 'data', 'laptop-status.json'), JSON.stringify({ pid: process.pid, at: 4102444800000, hosts }));
  const away = mac.run('install/up', ['laptop']);
  assert.equal(away.code, 0, away.err + away.out);
  assert.match(away.err, /Cannot reach Attic \(Connection refused\)/);
  const plist = join(mac.home, 'Library', 'LaunchAgents', 'dev.oma.mail-room.plist');
  assert.match(text(plist)!, /<string>\/[^<]*node[^<]*<\/string><string>\/[^<]*main\.ts<\/string><string>laptop<\/string>/);
  assert.match(mac.called(), /launchctl bootstrap gui\/\d+ /);

  const other = computer();
  const mine = put(join(other.home, 'tools', 'mailroom'), 'mine\n');
  const refused = other.run('install/up', ['host', join(other.home, 'tools')]);
  assert.equal(refused.code, 1);
  assert.match(refused.err, /did not make it\. Nothing was changed\./);
  assert.deepEqual([text(mine), names(join(other.home, '.oma'))], ['mine\n', []]);
});

test('a link is never its own: up leaves it or stops at it, and off leaves it', () => {
  const c = computer();
  const bin = join(c.home, '.local', 'bin');
  const theirs = join(bin, 'xdg-open');
  assert.equal(c.run('install/up', ['host']).code, 0);
  take(theirs);
  link('mailroom-open', theirs);
  const up = c.run('install/up', ['host']);
  assert.equal(up.code, 0, up.err + up.out);
  assert.equal(target(theirs), 'mailroom-open');
  assert.equal(c.run('install/off', []).code, 0);
  assert.deepEqual(names(bin), ['xdg-open']);

  for (const name of ['mailroom', 'mailroom-open']) {
    const other = computer();
    const mine = put(join(other.home, 'tools', 'real'), '# made by Mail Room\n');
    const linked = join(other.home, 'tools', name);
    link(mine, linked);
    const refused = other.run('install/up', ['host', join(other.home, 'tools')]);
    assert.equal(refused.code, 1, refused.out);
    assert.match(refused.err, /did not make it\. Nothing was changed\./);
    assert.deepEqual([target(linked), names(join(other.home, '.oma'))], [mine, []]);

    const later = computer();
    assert.equal(later.run('install/up', ['host']).code, 0);
    const replaced = join(later.home, '.local', 'bin', name);
    take(replaced);
    link(mine, replaced);
    assert.equal(later.run('install/off', []).code, 0);
    assert.equal(target(replaced), mine);
  }
});

test('Node in ~/.oma/bin is taken right after the PATH, by up and by the commands', () => {
  const c = computer();
  c.without('node');
  const used = join(c.home, 'used');
  put(join(c.home, '.oma', 'bin', 'node'), `#!/bin/sh\necho >>'${used}'\nexec '${process.execPath}' "$@"\n`, 0o755);
  const up = c.run('install/up', ['host']);
  assert.equal(up.code, 0, up.err + up.out);
  put(used, '');
  c.command('.local/bin/mailroom', ['status']);
  assert.notEqual(text(used), '');
});
