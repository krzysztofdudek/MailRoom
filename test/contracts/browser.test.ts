import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { makePace } from '../../sim/pace.ts';
import { simulatedBrowser } from '../../sim/ports/browser.ts';
import type { Screen } from '../../sim/ports/browser.ts';
import { makeCalendar } from '../../sim/ports/clock.ts';
import { commandBrowser } from '../../src/adapters/browser/command.ts';
import { systemClock } from '../../src/adapters/clock/system.ts';
import type { Browser } from '../../src/ports/browser.ts';
import { put, text } from '../driver/disk.ts';
import { temporary } from '../driver/temporary.ts';

type Side = { browser: Browser; broken: Browser; opened: () => string[] };

function contract(side: string, make: () => Side) {
  test(`${side} browser: gets the address as it is, and says when none could be started`, async () => {
    const { browser, broken, opened } = make();
    const href = "https://example.org/a?b=1&c=$(x)'";
    assert.equal(await browser.open(href), true);
    assert.deepEqual(opened(), [href]);
    assert.equal(await broken.open(href), false);
  });
}

contract('simulated', () => {
  const calendar = makeCalendar(makePace(), 0);
  const program = calendar.start({ offset: 0, asleep: false });
  const screen: Screen = { tabs: [] };
  return {
    browser: simulatedBrowser(screen, program),
    broken: simulatedBrowser({ tabs: [], broken: true }, program),
    opened: () => screen.tabs,
  };
});
contract('real', () => {
  const all = temporary();
  const opened = join(all, 'opened');
  const opener = put(join(all, 'opener'), `#!/bin/sh\nprintf '%s\\n' "$1" >> '${opened}'\n`, 0o755);
  return {
    browser: commandBrowser(opener, systemClock()),
    broken: commandBrowser(join(all, 'none'), systemClock()),
    opened: () => text(opened)!.trimEnd().split('\n'),
  };
});
