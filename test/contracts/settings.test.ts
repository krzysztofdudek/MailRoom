import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { simulatedSettings } from '../../sim/ports/settings.ts';
import { jsonSettings } from '../../src/adapters/settings/file.ts';
import type { SettingsFile } from '../../src/ports/settings.ts';
import { put } from '../driver/disk.ts';
import { temporary } from '../driver/temporary.ts';

function contract(side: string, make: (content?: string) => SettingsFile) {
  test(`${side} settings: tells none, read and broken apart`, async () => {
    assert.deepEqual(await make().read(), { none: true });
    assert.deepEqual(await make('{"hosts": []}').read(), { raw: { hosts: [] } });
    assert.ok('broken' in (await make('{').read()));
  });
}

contract('simulated', (content) => simulatedSettings({ text: content }));
contract('real', (content) => {
  const path = join(temporary(), 'laptop.json');
  if (content !== undefined) put(path, content);
  return jsonSettings(path);
});
