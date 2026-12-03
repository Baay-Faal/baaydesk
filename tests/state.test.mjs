import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  applyHookEvent,
  buildViewState,
  computeEffectiveActivity,
  createEmptyState,
  loadState,
  mapToolToActivity,
  pruneExpiredAgents,
  saveStateAtomic,
  setTrackingEnabled,
} from '../scripts/state.mjs';

test('mapToolToActivity maps Antigravity tools to office activities', () => {
  assert.equal(mapToolToActivity('edit_file'), 'typing');
  assert.equal(mapToolToActivity('write_file'), 'typing');
  assert.equal(mapToolToActivity('run_command'), 'terminal');
  assert.equal(mapToolToActivity('manage_task'), 'terminal');
  assert.equal(mapToolToActivity('read_file'), 'reading');
  assert.equal(mapToolToActivity('search_web'), 'reading');
  assert.equal(mapToolToActivity('invoke_subagent'), 'delegating');
  assert.equal(mapToolToActivity('unknown_tool'), 'typing');
});

test('applyHookEvent handles full agent lifecycle and sanitizes sensitive fields', () => {
  const t0 = 1_700_000_000_000;
  let state = createEmptyState();

  // SessionStart spawns agent at entrance/desk
  state = applyHookEvent(state, {
    hookEventName: 'SessionStart',
    conversationId: 'conv-12345678-abcd',
    workspacePaths: ['C:/Users/dev/secret-project'],
    modelName: 'gemini-3-pro',
  }, t0);

  assert.equal(Object.keys(state.agents).length, 1);
  const agent1 = state.agents['conv-12345678-abcd'];
  assert.equal(agent1.project, 'secret-project');
  assert.equal(agent1.model, 'gemini-3-pro');
  assert.equal(agent1.activity, 'thinking');
  assert.equal(agent1.deskIndex, 0);

  // PreInvocation sets thinking without storing prompt content
  state = applyHookEvent(state, {
    hookEventName: 'PreInvocation',
    conversationId: 'conv-12345678-abcd',
    lastUserInput: 'TOP_SECRET_API_KEY=sk-12345',
    modelName: 'gemini-3-pro',
  }, t0 + 1000);

  assert.equal(state.agents['conv-12345678-abcd'].activity, 'thinking');
  assert.equal(JSON.stringify(state).includes('TOP_SECRET_API_KEY'), false);

  // PostToolUse edits file -> typing, strips raw command/args
  state = applyHookEvent(state, {
    hookEventName: 'PostToolUse',
    conversationId: 'conv-12345678-abcd',
    toolCall: {
      name: 'run_command',
      args: { CommandLine: 'curl -H "Authorization: Bearer secret"' },
    },
  }, t0 + 2500);

  assert.equal(state.agents['conv-12345678-abcd'].activity, 'terminal');
  assert.equal(state.agents['conv-12345678-abcd'].lastTool, 'run_command');
  assert.equal(JSON.stringify(state).includes('Bearer secret'), false);

  // Stop transitions agent to break activity (coffee or newspaper)
  state = applyHookEvent(state, {
    hookEventName: 'Stop',
    conversationId: 'conv-12345678-abcd',
    terminationReason: 'NO_TOOL_CALL',
    fullyIdle: true,
  }, t0 + 5000);

  const stopped = state.agents['conv-12345678-abcd'];
  assert.ok(['coffee', 'newspaper'].includes(stopped.activity));
});

test('applyHookEvent spawns temporary coworker when invoke_subagent runs', () => {
  const t0 = 1_700_000_000_000;
  let state = createEmptyState();

  state = applyHookEvent(state, {
    hookEventName: 'SessionStart',
    conversationId: 'main-conv-1',
    workspacePaths: ['/repo/my-app'],
    modelName: 'gemini-flash',
  }, t0);

  state = applyHookEvent(state, {
    hookEventName: 'PostToolUse',
    conversationId: 'main-conv-1',
    toolCall: {
      name: 'invoke_subagent',
      args: { Role: 'Frontend Specialist', TypeName: 'self' },
    },
  }, t0 + 1000);

  assert.equal(Object.keys(state.agents).length, 2);
  const coworker = Object.values(state.agents).find((a) => a.isSubagent);
  assert.ok(coworker);
  assert.equal(coworker.label, 'Frontend Specialist');
  assert.notEqual(coworker.deskIndex, state.agents['main-conv-1'].deskIndex);
});

test('computeEffectiveActivity moves idle active agents to break after threshold', () => {
  const t0 = 1_700_000_000_000;
  const agent = {
    id: 'conv-a',
    activity: 'typing',
    updatedAt: t0,
    idleBreakVariant: 'coffee',
  };
  assert.equal(computeEffectiveActivity(agent, t0 + 5000), 'typing');
  assert.equal(computeEffectiveActivity(agent, t0 + 20_000), 'coffee');
});

test('pruneExpiredAgents removes stale agents and caps event log at 50 entries', () => {
  const t0 = 1_700_000_000_000;
  let state = createEmptyState();
  for (let i = 0; i < 65; i++) {
    state = applyHookEvent(state, {
      hookEventName: 'PostToolUse',
      conversationId: `conv-${i % 3}`,
      toolCall: { name: 'edit_file' },
    }, t0 + i * 100);
  }
  assert.equal(state.events.length, 50);

  state.agents['conv-0'].updatedAt = t0 - 40 * 60 * 1000;
  const pruned = pruneExpiredAgents(state, t0 + 7000);
  assert.equal(pruned.agents['conv-0'], undefined);
  assert.ok(pruned.agents['conv-1']);
});

test('saveStateAtomic and loadState roundtrip cleanly', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'baay-desk-test-'));
  const filePath = path.join(dir, 'state.json');
  try {
    let state = createEmptyState();
    state = applyHookEvent(state, {
      hookEventName: 'SessionStart',
      conversationId: 'conv-roundtrip',
      workspacePaths: ['C:/projects/demo'],
      modelName: 'gemini',
    }, 1_700_000_000_000);

    await saveStateAtomic(filePath, state);
    const loaded = await loadState(filePath);
    assert.equal(loaded.agents['conv-roundtrip'].project, 'demo');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('setTrackingEnabled pauses and resumes hook tracking cleanly', () => {
  const t0 = 1_700_000_000_000;
  let state = createEmptyState();
  state = setTrackingEnabled(state, false, t0);
  assert.equal(state.enabled, false);
  assert.equal(buildViewState(state, t0 + 100).enabled, false);

  const afterHook = applyHookEvent(state, {
    hookEventName: 'SessionStart',
    conversationId: 'conv-ignored',
  }, t0 + 500);
  assert.equal(Object.keys(afterHook.agents).length, 0);

  state = setTrackingEnabled(state, true, t0 + 1000);
  assert.equal(state.enabled, true);
  const resumed = applyHookEvent(state, {
    hookEventName: 'SessionStart',
    conversationId: 'conv-active',
  }, t0 + 1200);
  assert.ok(resumed.agents['conv-active']);
});
