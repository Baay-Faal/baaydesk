import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const MAX_DESKS = 6;
export const MAX_EVENTS = 50;
export const AGENT_TTL_MS = 30 * 60 * 1000;
export const SUBAGENT_TTL_MS = 5 * 60 * 1000;
export const IDLE_BREAK_THRESHOLD_MS = 15 * 1000;

const TOOL_ACTIVITY_MAP = {
  edit_file: 'typing',
  write_file: 'typing',
  replace_file_content: 'typing',
  multi_replace_file_content: 'typing',
  run_command: 'terminal',
  manage_task: 'terminal',
  read_file: 'reading',
  view_file: 'reading',
  search_web: 'reading',
  list_dir: 'reading',
  grep_search: 'reading',
  find_by_name: 'reading',
  invoke_subagent: 'delegating',
  send_message: 'delegating',
};

const BREAK_ACTIVITIES = ['coffee', 'newspaper'];

const AGENT_COLORS = [
  '#3B82F6', // blue
  '#10B981', // emerald
  '#F59E0B', // amber
  '#EC4899', // pink
  '#8B5CF6', // violet
  '#06B6D4', // cyan
];

/**
 * Create a fresh, empty Baay_Desk state object.
 */
export function createEmptyState() {
  return {
    version: 1,
    enabled: true,
    updatedAt: Date.now(),
    agents: {},
    events: [],
  };
}

/**
 * Resolve the state file path from PLUGIN_DATA or fallback directory.
 */
export function getStateFilePath(dataDir) {
  const baseDir = dataDir || process.env.PLUGIN_DATA || path.join(os.tmpdir(), 'baay-desk');
  return path.join(baseDir, 'state.json');
}

/**
 * Map an Antigravity tool name to a Baay_Desk character activity.
 */
export function mapToolToActivity(toolName) {
  if (!toolName || typeof toolName !== 'string') return 'typing';
  const normalized = toolName.trim().toLowerCase();
  if (TOOL_ACTIVITY_MAP[normalized]) {
    return TOOL_ACTIVITY_MAP[normalized];
  }
  if (normalized.startsWith('browser')) return 'reading';
  return 'typing';
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickBreakVariant(id, timestamp = 0) {
  const idx = (hashSeed(String(id)) + Math.floor(timestamp / 1000)) % BREAK_ACTIVITIES.length;
  return BREAK_ACTIVITIES[idx];
}

function extractProjectName(workspacePaths) {
  if (!Array.isArray(workspacePaths) || workspacePaths.length === 0) {
    return 'Scratch';
  }
  const first = String(workspacePaths[0]).replace(/[\\/]+$/, '');
  const base = path.basename(first);
  return base || 'Workspace';
}

function allocateDeskIndex(agents, preferredId) {
  const used = new Set(Object.values(agents).map((a) => a.deskIndex));
  for (let i = 0; i < MAX_DESKS; i++) {
    if (!used.has(i)) return i;
  }
  return hashSeed(String(preferredId)) % MAX_DESKS;
}

function sanitizeLabel(text, fallback) {
  if (!text || typeof text !== 'string') return fallback;
  const cleaned = text.replace(/[^\w\s-]/g, '').trim().slice(0, 28);
  return cleaned || fallback;
}

function formatShortModel(modelName) {
  if (!modelName || typeof modelName !== 'string' || modelName === 'auto') {
    return 'Gemini';
  }
  return modelName.slice(0, 24);
}

function appendEvent(events, entry) {
  const next = [entry, ...events];
  return next.slice(0, MAX_EVENTS);
}

/**
 * Remove expired main sessions and temporary subagents.
 */
export function pruneExpiredAgents(state, now = Date.now()) {
  const nextAgents = {};
  for (const [id, agent] of Object.entries(state.agents || {})) {
    const ttl = agent.isSubagent ? SUBAGENT_TTL_MS : AGENT_TTL_MS;
    if (now - (agent.updatedAt || 0) <= ttl) {
      nextAgents[id] = agent;
    }
  }
  return {
    ...state,
    agents: nextAgents,
  };
}

/**
 * Compute live effective activity, transitioning idle desk agents into a break.
 */
export function computeEffectiveActivity(agent, now = Date.now()) {
  if (!agent) return 'coffee';
  if (BREAK_ACTIVITIES.includes(agent.activity)) {
    return agent.activity;
  }
  if (now - (agent.updatedAt || 0) >= IDLE_BREAK_THRESHOLD_MS) {
    return agent.idleBreakVariant || 'coffee';
  }
  return agent.activity;
}

/**
 * Apply a sanitized Antigravity lifecycle hook payload to state.
 */
export function applyHookEvent(prevState, payload, now = Date.now()) {
  const base = prevState || createEmptyState();
  if (base.enabled === false) {
    return base;
  }
  const state = pruneExpiredAgents(base, now);
  const agents = { ...state.agents };
  let events = [...(state.events || [])];

  const convId = String(payload?.conversationId || 'default-session');
  const eventName = String(payload?.hookEventName || '');
  const existing = agents[convId];

  const baseAgent = existing || {
    id: convId,
    label: `Agent ${Object.keys(agents).length + 1}`,
    model: formatShortModel(payload?.modelName),
    project: extractProjectName(payload?.workspacePaths),
    color: AGENT_COLORS[hashSeed(convId) % AGENT_COLORS.length],
    deskIndex: allocateDeskIndex(agents, convId),
    activity: 'thinking',
    idleBreakVariant: pickBreakVariant(convId, now),
    lastTool: null,
    isSubagent: false,
    createdAt: now,
    updatedAt: now,
  };

  if (payload?.modelName && payload.modelName !== 'auto') {
    baseAgent.model = formatShortModel(payload.modelName);
  }
  if (Array.isArray(payload?.workspacePaths) && payload.workspacePaths.length > 0) {
    baseAgent.project = extractProjectName(payload.workspacePaths);
  }

  let eventSummary = null;

  switch (eventName) {
    case 'SessionStart': {
      baseAgent.activity = 'thinking';
      baseAgent.updatedAt = now;
      eventSummary = `${baseAgent.label} arrived (${baseAgent.project})`;
      break;
    }
    case 'PreInvocation': {
      baseAgent.activity = 'thinking';
      baseAgent.updatedAt = now;
      eventSummary = `${baseAgent.label} is thinking`;
      break;
    }
    case 'PostToolUse': {
      const toolName = String(payload?.toolCall?.name || 'tool');
      const activity = mapToolToActivity(toolName);
      baseAgent.activity = activity;
      baseAgent.lastTool = toolName.slice(0, 32);
      baseAgent.updatedAt = now;
      eventSummary = `${baseAgent.label}: ${baseAgent.lastTool}`;

      if (toolName === 'invoke_subagent') {
        const subRole = sanitizeLabel(payload?.toolCall?.args?.Role, 'Subagent');
        const subId = `${convId}::sub::${subRole.toLowerCase().replace(/\s+/g, '-')}`;
        const prevSub = agents[subId];
        agents[subId] = {
          id: subId,
          label: subRole,
          model: baseAgent.model,
          project: baseAgent.project,
          color: AGENT_COLORS[hashSeed(subId) % AGENT_COLORS.length],
          deskIndex: prevSub ? prevSub.deskIndex : allocateDeskIndex({ ...agents, [convId]: baseAgent }, subId),
          activity: 'typing',
          idleBreakVariant: pickBreakVariant(subId, now),
          lastTool: 'subagent',
          isSubagent: true,
          parentId: convId,
          createdAt: prevSub ? prevSub.createdAt : now,
          updatedAt: now,
        };
      }
      break;
    }
    case 'Stop': {
      const nextBreak = pickBreakVariant(convId, now);
      baseAgent.activity = nextBreak;
      baseAgent.idleBreakVariant = nextBreak;
      baseAgent.updatedAt = now;
      eventSummary = nextBreak === 'coffee'
        ? `${baseAgent.label} went for a coffee`
        : `${baseAgent.label} is reading the newspaper`;
      break;
    }
    default: {
      baseAgent.updatedAt = now;
      break;
    }
  }

  agents[convId] = baseAgent;
  if (eventSummary) {
    events = appendEvent(events, {
      id: `${now}-${hashSeed(convId + eventSummary).toString(16)}`,
      timestamp: now,
      agentId: convId,
      label: baseAgent.label,
      activity: baseAgent.activity,
      summary: eventSummary,
    });
  }

  return {
    version: 1,
    enabled: state.enabled !== false,
    updatedAt: now,
    agents,
    events,
  };
}

/**
 * Load state from disk, returning an empty state when missing or invalid.
 */
export async function loadState(filePath) {
  try {
    const raw = await fs.readFile(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.agents) {
      return createEmptyState();
    }
    return parsed;
  } catch {
    return createEmptyState();
  }
}

/**
 * Atomically write state.json without risking partial reads by the UI server.
 */
export async function saveStateAtomic(filePath, state) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = path.join(dir, `.state-${process.pid}-${crypto.randomUUID()}.tmp`);
  const serialized = JSON.stringify(state, null, 2);
  await fs.writeFile(tmpPath, serialized, 'utf-8');
  try {
    await fs.rename(tmpPath, filePath);
  } catch {
    // Fallback for transient Windows file locks when UI reads concurrently
    await fs.writeFile(filePath, serialized, 'utf-8');
    await fs.rm(tmpPath, { force: true }).catch(() => {});
  }
}

/**
 * Toggle Baay_Desk live hook tracking on or off.
 */
export function setTrackingEnabled(prevState, enabled, now = Date.now()) {
  const state = prevState || createEmptyState();
  const nextEnabled = Boolean(enabled);
  const summary = nextEnabled ? 'Baay_Desk resumed (ON)' : 'Baay_Desk paused (OFF)';
  const events = appendEvent(state.events || [], {
    id: `${now}-${hashSeed(summary).toString(16)}`,
    timestamp: now,
    agentId: 'system',
    label: 'Baay_Desk',
    activity: nextEnabled ? 'thinking' : 'coffee',
    summary,
  });
  return {
    ...state,
    version: 1,
    enabled: nextEnabled,
    updatedAt: now,
    events,
  };
}

/**
 * Build a read-only view model with effective break transitions applied.
 */
export function buildViewState(state, now = Date.now()) {
  const cleaned = pruneExpiredAgents(state || createEmptyState(), now);
  const enabled = cleaned.enabled !== false;
  const agents = enabled
    ? Object.values(cleaned.agents).map((agent) => ({
        ...agent,
        effectiveActivity: computeEffectiveActivity(agent, now),
      }))
    : [];
  return {
    version: cleaned.version,
    enabled,
    updatedAt: cleaned.updatedAt,
    serverNow: now,
    agents,
    events: cleaned.events || [],
  };
}
