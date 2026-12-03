import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { installPlugin, uninstallPlugin } from '../scripts/install.mjs';

test('installPlugin copies required plugin files and uninstallPlugin removes them cleanly', async () => {
  const tempBase = await fs.mkdtemp(path.join(os.tmpdir(), 'baay-desk-install-'));
  try {
    const destDir = await installPlugin({ targetBaseDir: tempBase });
    const pluginJson = JSON.parse(await fs.readFile(path.join(destDir, 'plugin.json'), 'utf-8'));
    assert.equal(pluginJson.name, 'baay-desk');
    assert.equal(pluginJson.displayName, 'Baay_Desk');

    const distHtml = await fs.stat(path.join(destDir, 'dist', 'index.html'));
    assert.ok(distHtml.size > 1000);

    await uninstallPlugin({ targetBaseDir: tempBase });
    await assert.rejects(() => fs.stat(destDir));
  } finally {
    await fs.rm(tempBase, { recursive: true, force: true });
  }
});
