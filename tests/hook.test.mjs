import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const HOOK_PATH = path.resolve(import.meta.dirname, '..', 'scripts', 'hook.mjs');

function runHook(payload, env = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.execPath,
      [HOOK_PATH],
      { env: { ...process.env, ...env }, timeout: 5000 },
      (err, stdout, stderr) => {
        if (err) return reject(Object.assign(err, { stdout, stderr }));
        resolve({ stdout, stderr });
      }
    );
    child.stdin.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
  });
}

test('hook.mjs handles SessionStart, PreInvocation, PostToolUse, and Stop without blocking', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baay-desk-hook-'));
  try {
    const startRes = await runHook(
      {
        hookEventName: 'SessionStart',
        conversationId: 'conv-hook-1',
        workspacePaths: ['C:/dev/app-web'],
        modelName: 'gemini-3-pro',
      },
      { PLUGIN_DATA: dataDir }
    );
    assert.deepEqual(JSON.parse(startRes.stdout), { injectSteps: [] });

    const preRes = await runHook(
      {
        hookEventName: 'PreInvocation',
        conversationId: 'conv-hook-1',
        lastUserInput: 'Build dashboard',
      },
      { PLUGIN_DATA: dataDir }
    );
    assert.deepEqual(JSON.parse(preRes.stdout), {
      injectSteps: [],
      terminationBehavior: '',
    });

    const postRes = await runHook(
      {
        hookEventName: 'PostToolUse',
        conversationId: 'conv-hook-1',
        toolCall: { name: 'edit_file', args: { Path: 'src/app.tsx' } },
      },
      { PLUGIN_DATA: dataDir }
    );
    assert.deepEqual(JSON.parse(postRes.stdout), {});

    const stopRes = await runHook(
      {
        hookEventName: 'Stop',
        conversationId: 'conv-hook-1',
        terminationReason: 'NO_TOOL_CALL',
        fullyIdle: true,
      },
      { PLUGIN_DATA: dataDir }
    );
    assert.deepEqual(JSON.parse(stopRes.stdout), {});

    const state = JSON.parse(await fs.readFile(path.join(dataDir, 'state.json'), 'utf-8'));
    assert.equal(state.agents['conv-hook-1'].project, 'app-web');
    assert.ok(['coffee', 'newspaper'].includes(state.agents['conv-hook-1'].activity));
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('hook.mjs fails open on malformed JSON stdin so IDE is never blocked', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baay-desk-hook-bad-'));
  try {
    const res = await runHook('{not-valid-json', { PLUGIN_DATA: dataDir });
    assert.deepEqual(JSON.parse(res.stdout), {});
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('hook.mjs skips tracking when state.enabled is false', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baay-desk-hook-off-'));
  try {
    await fs.writeFile(
      path.join(dataDir, 'state.json'),
      JSON.stringify({ version: 1, enabled: false, updatedAt: 100, agents: {}, events: [] }),
      'utf-8'
    );
    const res = await runHook(
      {
        hookEventName: 'SessionStart',
        conversationId: 'conv-paused',
        workspacePaths: ['C:/dev/app'],
      },
      { PLUGIN_DATA: dataDir }
    );
    assert.deepEqual(JSON.parse(res.stdout), { injectSteps: [] });
    const after = JSON.parse(await fs.readFile(path.join(dataDir, 'state.json'), 'utf-8'));
    assert.equal(Object.keys(after.agents).length, 0);
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});
