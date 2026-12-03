import {
  applyHookEvent,
  getStateFilePath,
  loadState,
  saveStateAtomic,
} from './state.mjs';

function buildHookResponse(eventName) {
  switch (eventName) {
    case 'SessionStart':
      return { injectSteps: [] };
    case 'PreInvocation':
      return { injectSteps: [], terminationBehavior: '' };
    default:
      return {};
  }
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf-8');
}

async function main() {
  let eventName = '';
  try {
    const raw = await readStdin();
    if (!raw.trim()) {
      process.stdout.write('{}\n');
      return;
    }
    const payload = JSON.parse(raw);
    eventName = String(payload?.hookEventName || '');
    const statePath = getStateFilePath();
    const prev = await loadState(statePath);
    if (prev.enabled === false) {
      process.stdout.write(`${JSON.stringify(buildHookResponse(eventName))}\n`);
      return;
    }
    const next = applyHookEvent(prev, payload);
    await saveStateAtomic(statePath, next);
    process.stdout.write(`${JSON.stringify(buildHookResponse(eventName))}\n`);
  } catch {
    // Always fail open so Baay_Desk never interrupts Antigravity or the IDE
    process.stdout.write(`${JSON.stringify(buildHookResponse(eventName))}\n`);
  }
}

main();
