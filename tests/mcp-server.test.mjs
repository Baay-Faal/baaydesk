import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const SERVER_PATH = path.resolve(import.meta.dirname, '..', 'src', 'mcp-server.mjs');

function createRpcClient(dataDir, htmlPath) {
  const child = spawn(
    process.execPath,
    [SERVER_PATH, `--data-dir=${dataDir}`],
    {
      env: { ...process.env, BAAY_DESK_HTML: htmlPath },
      stdio: ['pipe', 'pipe', 'pipe'],
    }
  );

  let buffer = '';
  const pending = new Map();

  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf-8');
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        const { resolve } = pending.get(msg.id);
        pending.delete(msg.id);
        resolve(msg);
      }
    }
  });

  function request(id, method, params = {}) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${method}`)), 5000);
      pending.set(id, {
        resolve: (msg) => {
          clearTimeout(timer);
          resolve(msg);
        },
      });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  function notify(method, params = {}) {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`);
  }

  return { child, request, notify };
}

test('mcp-server serves MCP App resource, tools, and HTTP preview endpoint', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baay-desk-mcp-'));
  const htmlPath = path.join(dataDir, 'office.html');
  await fs.writeFile(htmlPath, '<!doctype html><html><body>Baay_Desk</body></html>', 'utf-8');
  await fs.writeFile(
    path.join(dataDir, 'state.json'),
    JSON.stringify({
      version: 1,
      updatedAt: Date.now(),
      agents: {
        c1: {
          id: 'c1',
          label: 'Agent 1',
          model: 'gemini-3-pro',
          project: 'demo',
          color: '#3B82F6',
          deskIndex: 0,
          activity: 'coffee',
          idleBreakVariant: 'coffee',
          updatedAt: Date.now(),
        },
      },
      events: [],
    }),
    'utf-8'
  );

  const client = createRpcClient(dataDir, htmlPath);
  try {
    const init = await client.request(1, 'initialize', {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'test-client', version: '1.0.0' },
    });
    assert.equal(init.result.serverInfo.name, 'baay-desk');
    assert.ok(init.result.capabilities.resources);
    assert.ok(init.result.capabilities.tools);

    client.notify('notifications/initialized');

    const tools = await client.request(2, 'tools/list');
    const names = tools.result.tools.map((t) => t.name);
    assert.ok(names.includes('open_baay_desk'));
    assert.ok(names.includes('get_desk_state'));
    assert.ok(names.includes('start_web_preview'));

    const openTool = tools.result.tools.find((t) => t.name === 'open_baay_desk');
    assert.equal(openTool._meta.ui.resourceUri, 'ui://baay-desk/office.html');
    const stateTool = tools.result.tools.find((t) => t.name === 'get_desk_state');
    assert.deepEqual(stateTool._meta.ui.visibility, ['app']);

    const resRead = await client.request(3, 'resources/read', { uri: 'ui://baay-desk/office.html' });
    assert.equal(resRead.result.contents[0].mimeType, 'text/html;profile=mcp-app');
    assert.match(resRead.result.contents[0].text, /Baay_Desk/);

    const stateRes = await client.request(4, 'tools/call', { name: 'get_desk_state', arguments: {} });
    assert.equal(stateRes.result.structuredContent.agents.length, 1);
    assert.equal(stateRes.result.structuredContent.agents[0].effectiveActivity, 'coffee');

    const previewRes = await client.request(5, 'tools/call', {
      name: 'start_web_preview',
      arguments: { port: 0 },
    });
    const url = previewRes.result.structuredContent.url;
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);

    const httpResp = await fetch(`${url}/api/state`);
    assert.equal(httpResp.status, 200);
    const json = await httpResp.json();
    assert.equal(json.agents[0].project, 'demo');

    const toggleOff = await client.request(6, 'tools/call', {
      name: 'set_desk_enabled',
      arguments: { enabled: false },
    });
    assert.equal(toggleOff.result.structuredContent.enabled, false);
    assert.equal(toggleOff.result.structuredContent.agents.length, 0);

    const httpToggle = await fetch(`${url}/api/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(httpToggle.status, 200);
    const toggledJson = await httpToggle.json();
    assert.equal(toggledJson.enabled, true);
    assert.equal(toggledJson.agents.length, 1);
  } finally {
    client.child.kill();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});
